/**
 * RadialTree.jsx
 * Interactive D3.js radial tree visualization for EPOS agent trees.
 *
 * Features:
 *  - Radial (polar) layout with root at center
 *  - Zoom & pan via d3.zoom
 *  - Hover tooltips showing agent details
 *  - Click-to-select with path-to-root highlighting
 *  - Smooth animated transitions on data change
 *  - Color mapping:
 *      Complex Cost: white → lavender/purple (based on cost value)
 *      Local Cost:   yellow → orange → red/crimson (based on cost value)
 *  - Root node: green glow ring (fill follows cost color scale like all nodes)
 *  - All nodes are uniform size (no depth-based sizing)
 */
import { useRef, useEffect, useState, useCallback, useMemo } from 'react'
import * as d3 from 'd3'
import { computeRadialLayout, nodeRadius } from '../utils/treeLayout.js'
import styles from './RadialTree.module.css'

/* ── Color Scales ────────────────────────────────────────────────── */

/** Complex cost: white (0) → lavender → medium purple */
const complexColorScale = d3.scaleSequential()
  .interpolator(d3.interpolateRgbBasis([
    '#f5f5f5',    // white  (low)
    '#e0d4f5',    // light lavender
    '#b8a4e8',    // medium lavender
    '#8b6dc5',    // purple
    '#6a3dab',    // deep purple (high)
  ]))

/** Local cost: light yellow (0) → orange → red/crimson */
const localColorScale = d3.scaleSequential()
  .interpolator(d3.interpolateRgbBasis([
    '#fef9c3',    // pale yellow  (low)
    '#fde68a',    // yellow
    '#fdba74',    // orange
    '#f87171',    // red
    '#b91c1c',    // crimson (high)
  ]))

/**
 * Returns '#000' for light backgrounds, '#fff' for dark backgrounds.
 * Uses relative luminance (WCAG formula) to decide contrast.
 */
function getLabelColor(bgColor) {
  const c = d3.color(bgColor)
  if (!c) return '#fff'
  // Relative luminance
  const r = c.r / 255, g = c.g / 255, b = c.b / 255
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return lum > 0.45 ? '#000' : '#fff'
}

/**
 * @param {Object}   props
 * @param {Object}   props.experiment  - full experiment object
 * @param {number}   props.iteration   - current iteration index
 * @param {string}   props.colorMode   - 'complex' | 'local'
 * @param {number|null}   props.selectedNodeId - currently selected node ID
 * @param {Function} props.onNodeSelect - callback(agentData | null)
 */
export default function RadialTree({
  experiment,
  iteration,
  colorMode,
  selectedNodeId,
  onNodeSelect,
}) {
  const svgRef = useRef(null)
  const gRef = useRef(null)      // the inner <g> that gets zoomed
  const zoomRef = useRef(null)   // persisted d3.zoom behavior
  const tooltipRef = useRef(null)
  const [tooltip, setTooltip] = useState(null)
  const containerRef = useRef(null)
  const centeredRef = useRef(false) // track whether we've done initial centering
  const prevStructureRef = useRef(null) // track previous numAgents+numChildren to detect structure changes

  const { config, iterations } = experiment
  const numAgents = config.numAgents
  const numChildren = config.numChildren || 2
  const iterData = iterations[iteration] ?? iterations[0]
  const agents = iterData?.agents || []

  // Build agent lookup map: agentId → agent data
  const agentMap = useMemo(() => {
    const m = new Map()
    agents.forEach(a => m.set(a.id, a))
    return m
  }, [agents])

  // Compute layout
  const layout = useMemo(
    () => computeRadialLayout(numAgents, numChildren),
    [numAgents, numChildren]
  )

  // Node lookup for parent-path tracing
  const nodeMap = useMemo(() => {
    const m = new Map()
    layout.nodes.forEach(n => m.set(n.id, n))
    return m
  }, [layout])

  // Compute the path from a node to the root
  const pathToRoot = useCallback((nodeId) => {
    const path = []
    let current = nodeId
    while (current !== null) {
      path.push(current)
      const node = nodeMap.get(current)
      current = node ? node.parent : null
    }
    return path
  }, [nodeMap])

  // Set of node IDs in the selected path
  const selectedPath = useMemo(() => {
    if (selectedNodeId === null || selectedNodeId === undefined) return new Set()
    return new Set(pathToRoot(selectedNodeId))
  }, [selectedNodeId, pathToRoot])

  // Color scale domain based on current iteration data
  const colorScale = useMemo(() => {
    const scale = colorMode === 'complex' ? complexColorScale.copy() : localColorScale.copy()
    const values = agents.map(a => colorMode === 'complex' ? a.complexCost : a.localCost)
    if (values.length === 0) return scale.domain([0, 1])
    const minVal = Math.min(...values)
    const maxVal = Math.max(...values)
    return scale.domain([minVal, maxVal === minVal ? minVal + 1 : maxVal])
  }, [agents, colorMode])

  // Get fill color for a node
  const getNodeColor = useCallback((agentId) => {
    const agent = agentMap.get(agentId)
    if (!agent) return '#4a5280'
    const val = colorMode === 'complex' ? agent.complexCost : agent.localCost
    return colorScale(val)
  }, [agentMap, colorMode, colorScale])

  // ── Zoom & Pan Setup + Auto-center ────────────────────────────
  useEffect(() => {
    if (!svgRef.current || !containerRef.current) return

    const svg = d3.select(svgRef.current)
    const g = d3.select(gRef.current)

    const zoom = d3.zoom()
      .scaleExtent([0.3, 5])
      .on('zoom', (event) => {
        g.attr('transform', event.transform)
      })

    svg.call(zoom)
    zoomRef.current = zoom

    // Center the tree on initial load
    const centerTree = () => {
      const rect = containerRef.current.getBoundingClientRect()
      const cx = rect.width / 2
      const cy = rect.height / 2
      const initialTransform = d3.zoomIdentity.translate(cx, cy)
      svg.call(zoom.transform, initialTransform)
    }

    // Center immediately
    centerTree()
    centeredRef.current = true

    // Reset zoom on double-click → re-center
    svg.on('dblclick.zoom', () => {
      const rect = containerRef.current.getBoundingClientRect()
      const cx = rect.width / 2
      const cy = rect.height / 2
      svg.transition()
        .duration(600)
        .call(zoom.transform, d3.zoomIdentity.translate(cx, cy))
    })

    // Re-center on resize
    const resizeObserver = new ResizeObserver(() => {
      if (!centeredRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const cx = rect.width / 2
      const cy = rect.height / 2
      // Only re-center if user hasn't panned
      const currentTransform = d3.zoomTransform(svgRef.current)
      if (currentTransform.k === 1) {
        svg.call(zoom.transform, d3.zoomIdentity.translate(cx, cy))
      }
    })
    resizeObserver.observe(containerRef.current)

    return () => {
      svg.on('.zoom', null)
      resizeObserver.disconnect()
    }
  }, [])

  // Re-center when experiment/tree structure changes
  useEffect(() => {
    if (!svgRef.current || !containerRef.current || !zoomRef.current) return
    const svg = d3.select(svgRef.current)
    const rect = containerRef.current.getBoundingClientRect()
    const cx = rect.width / 2
    const cy = rect.height / 2
    svg.transition()
      .duration(600)
      .call(zoomRef.current.transform, d3.zoomIdentity.translate(cx, cy))
  }, [numAgents, numChildren])

  // ── Render / Update the D3 tree ────────────────────────────────
  useEffect(() => {
    if (!gRef.current || !layout || agents.length === 0) return

    const g = d3.select(gRef.current)
    const r = nodeRadius(0, 0, numAgents) // uniform radius for all nodes

    // Detect tree structure change — if numAgents or numChildren changed,
    // clear everything and re-render fresh to avoid stale DOM elements
    const structureKey = `${numAgents}-${numChildren}`
    if (prevStructureRef.current && prevStructureRef.current !== structureKey) {
      g.selectAll('*').remove()
    }
    prevStructureRef.current = structureKey

    // ── Links ──
    const linkSelection = g.selectAll('.tree-link')
      .data(layout.links, d => `${d.source.id}-${d.target.id}`)

    // Enter
    const linkEnter = linkSelection.enter()
      .append('line')
      .attr('class', 'tree-link')
      .attr('x1', d => d.source.x)
      .attr('y1', d => d.source.y)
      .attr('x2', d => d.source.x)
      .attr('y2', d => d.source.y)
      .attr('stroke', 'rgba(255,255,255,0.45)')
      .attr('stroke-width', 2)

    // Update
    linkSelection.merge(linkEnter)
      .transition('layout')
      .duration(800)
      .ease(d3.easeCubicInOut)
      .attr('x1', d => d.source.x)
      .attr('y1', d => d.source.y)
      .attr('x2', d => d.target.x)
      .attr('y2', d => d.target.y)

    linkSelection.exit()
      .transition('layout')
      .duration(400)
      .attr('opacity', 0)
      .remove()

    // ── Node Groups ──
    const nodeSelection = g.selectAll('.tree-node')
      .data(layout.nodes, d => d.id)

    // Enter
    const nodeEnter = nodeSelection.enter()
      .append('g')
      .attr('class', 'tree-node')
      .attr('transform', d => `translate(${d.x},${d.y})`)
      .attr('opacity', 0)

    // Outer ring circle (uniform radius)
    nodeEnter.append('circle')
      .attr('class', 'node-outer')
      .attr('r', r + 3)
      .attr('fill', 'none')
      .attr('stroke', '#fff')
      .attr('stroke-width', 1.5)
      .attr('opacity', 0.6)

    // Inner fill circle (uniform radius)
    nodeEnter.append('circle')
      .attr('class', 'node-inner')
      .attr('r', r)

    // Root glow ring (only for root on enter)
    nodeEnter.filter(d => d.isRoot)
      .append('circle')
      .attr('class', 'node-root-glow')
      .attr('r', r + 8)
      .attr('fill', 'none')
      .attr('stroke', '#4ade80')
      .attr('stroke-width', 3)
      .attr('opacity', 0.8)

    // Agent ID label on each node (uniform font size)
    nodeEnter.append('text')
      .attr('class', 'node-label')
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'central')
      .attr('fill', d => getLabelColor(getNodeColor(d.id)))
      .attr('font-weight', 600)
      .attr('font-family', 'Inter, sans-serif')
      .attr('font-size', Math.max(r * 0.85, 8) + 'px')
      .attr('pointer-events', 'none')
      .text(d => d.id)

    // Invisible hit area for easier hover/click
    nodeEnter.append('circle')
      .attr('class', 'node-hitarea')
      .attr('r', Math.max(r + 8, 16))
      .attr('fill', 'transparent')
      .attr('stroke', 'none')
      .style('cursor', 'pointer')

    // ── Merge (enter + update) ──
    const allNodes = nodeSelection.merge(nodeEnter)

    // Animate positions
    allNodes.transition('layout')
      .duration(800)
      .ease(d3.easeCubicInOut)
      .attr('transform', d => `translate(${d.x},${d.y})`)
      .attr('opacity', 1)

    // Update inner circle colors — root uses cost-based color like all nodes
    // (root is visually distinguished by the green glow ring, not fill color)
    allNodes.select('.node-inner')
      .transition('color')
      .duration(600)
      .attr('fill', d => getNodeColor(d.id))
      .attr('stroke', 'rgba(255,255,255,0.4)')
      .attr('stroke-width', 1)

    // Update label color for contrast against the node fill
    allNodes.select('.node-label')
      .transition('color')
      .duration(600)
      .attr('fill', d => getLabelColor(getNodeColor(d.id)))

    // Ensure root glow ring is correct on update:
    // Remove stale glow rings from non-root nodes
    allNodes.filter(d => !d.isRoot).select('.node-root-glow').remove()
    // Add glow ring to root if missing (after structure change)
    allNodes.filter(d => d.isRoot).each(function() {
      if (d3.select(this).select('.node-root-glow').empty()) {
        d3.select(this).insert('circle', '.node-hitarea')
          .attr('class', 'node-root-glow')
          .attr('r', r + 8)
          .attr('fill', 'none')
          .attr('stroke', '#4ade80')
          .attr('stroke-width', 3)
          .attr('opacity', 0.8)
      }
    })

    // Exit
    nodeSelection.exit()
      .transition('layout')
      .duration(400)
      .attr('opacity', 0)
      .remove()

    // ── Hover events ──
    allNodes.select('.node-hitarea')
      .on('mouseenter', function(event, d) {
        const agent = agentMap.get(d.id)
        const svgRect = svgRef.current.getBoundingClientRect()
        // Get the node's screen position
        const nodeGroup = this.parentNode
        const ctm = nodeGroup.getScreenCTM()
        const tipX = ctm.e - svgRect.left + 20
        const tipY = ctm.f - svgRect.top - 10

        setTooltip({
          x: tipX,
          y: tipY,
          agentId: d.id,
          plan: agent?.plan,
          localCost: agent?.localCost,
          complexCost: agent?.complexCost,
          depth: d.depth,
          isRoot: d.isRoot,
          isLeaf: d.isLeaf,
        })

        // Scale up the inner circle (uniform radius)
        d3.select(nodeGroup).select('.node-inner')
          .transition()
          .duration(200)
          .attr('r', r * 1.3)

        d3.select(nodeGroup).select('.node-outer')
          .transition()
          .duration(200)
          .attr('r', (r + 3) * 1.3)
          .attr('stroke', '#a388ff')
          .attr('opacity', 1)
      })
      .on('mouseleave', function(event, d) {
        setTooltip(null)
        const nodeGroup = this.parentNode
        d3.select(nodeGroup).select('.node-inner')
          .transition()
          .duration(200)
          .attr('r', r)

        d3.select(nodeGroup).select('.node-outer')
          .transition()
          .duration(200)
          .attr('r', r + 3)
          .attr('stroke', '#fff')
          .attr('opacity', 0.6)
      })
      .on('click', function(event, d) {
        event.stopPropagation()
        const agent = agentMap.get(d.id)
        if (selectedNodeId === d.id) {
          onNodeSelect(null)
        } else {
          onNodeSelect({
            ...d,
            plan: agent?.plan,
            localCost: agent?.localCost,
            complexCost: agent?.complexCost,
          })
        }
      })

  }, [layout, agents, colorMode, numAgents, getNodeColor, agentMap, selectedNodeId, onNodeSelect])

  // ── Highlight selected path ────────────────────────────────────
  useEffect(() => {
    if (!gRef.current) return
    const g = d3.select(gRef.current)

    // Update link highlighting
    g.selectAll('.tree-link')
      .transition('highlight')
      .duration(400)
      .attr('stroke', d => {
        if (selectedPath.has(d.source.id) && selectedPath.has(d.target.id)) {
          return '#a388ff'
        }
        return 'rgba(255,255,255,0.45)'
      })
      .attr('stroke-width', d => {
        if (selectedPath.has(d.source.id) && selectedPath.has(d.target.id)) {
          return 3
        }
        return 2
      })
      .attr('opacity', d => {
        if (selectedPath.size > 0) {
          if (selectedPath.has(d.source.id) && selectedPath.has(d.target.id)) {
            return 1
          }
          return 0.3
        }
        return 1
      })

    // Dim non-path nodes when a path is selected
    g.selectAll('.tree-node')
      .transition('highlight')
      .duration(400)
      .attr('opacity', d => {
        if (selectedPath.size > 0) {
          return selectedPath.has(d.id) ? 1 : 0.25
        }
        return 1
      })

    // Add selection ring (uniform radius)
    const selR = nodeRadius(0, 0, numAgents)
    g.selectAll('.node-select-ring').remove()
    if (selectedNodeId !== null && selectedNodeId !== undefined) {
      const selectedGroup = g.selectAll('.tree-node')
        .filter(d => d.id === selectedNodeId)

      selectedGroup.append('circle')
        .attr('class', 'node-select-ring')
        .attr('r', selR + 12)
        .attr('fill', 'none')
        .attr('stroke', '#a388ff')
        .attr('stroke-width', 2)
        .attr('stroke-dasharray', '4 2')
        .attr('opacity', 0)
        .transition()
        .duration(400)
        .attr('opacity', 0.85)
        .attr('r', selR + 7)
    }
  }, [selectedPath, selectedNodeId, numAgents])

  // Click background to deselect
  const handleSvgClick = useCallback(() => {
    if (selectedNodeId !== null && selectedNodeId !== undefined) {
      onNodeSelect(null)
    }
  }, [selectedNodeId, onNodeSelect])

  return (
    <div className={styles.container} ref={containerRef}>
      <svg
        ref={svgRef}
        className={styles.svg}
        onClick={handleSvgClick}
      >
        <defs>
          <filter id="glow">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g ref={gRef} />
      </svg>

      {/* Tooltip */}
      {tooltip && (
        <div
          ref={tooltipRef}
          className={styles.tooltip}
          style={{
            left: tooltip.x,
            top: tooltip.y,
          }}
        >
          <div className={styles.tooltipHeader}>
            Agent {tooltip.agentId}
            {tooltip.isRoot && <span className={styles.tooltipBadge}>Root</span>}
            {tooltip.isLeaf && <span className={styles.tooltipBadgeLeaf}>Leaf</span>}
          </div>
          <div className={styles.tooltipGrid}>
            <span className={styles.tooltipLabel}>Plan</span>
            <span className={styles.tooltipValue}>{tooltip.plan ?? '—'}</span>
            <span className={styles.tooltipLabel}>Local Cost</span>
            <span className={styles.tooltipValue}>
              {tooltip.localCost != null ? tooltip.localCost.toFixed(4) : '—'}
            </span>
            <span className={styles.tooltipLabel}>Complex Cost</span>
            <span className={styles.tooltipValue}>
              {tooltip.complexCost != null ? tooltip.complexCost.toFixed(4) : '—'}
            </span>
            <span className={styles.tooltipLabel}>Depth</span>
            <span className={styles.tooltipValue}>{tooltip.depth}</span>
          </div>
        </div>
      )}
    </div>
  )
}
