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
 *  - Color mapping matching the original PNG scheme:
 *      Complex Cost: white → lavender/purple
 *      Local Cost:   yellow → orange → red/crimson
 *  - Root node: green glow ring with purple fill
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
      .attr('stroke', 'rgba(255,255,255,0.15)')
      .attr('stroke-width', 1.5)

    // Update
    linkSelection.merge(linkEnter)
      .transition()
      .duration(800)
      .ease(d3.easeCubicInOut)
      .attr('x1', d => d.source.x)
      .attr('y1', d => d.source.y)
      .attr('x2', d => d.target.x)
      .attr('y2', d => d.target.y)

    linkSelection.exit()
      .transition()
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

    // Outer ring circle
    nodeEnter.append('circle')
      .attr('class', 'node-outer')
      .attr('r', d => nodeRadius(d.depth, d.maxDepth, numAgents) + 3)
      .attr('fill', 'none')
      .attr('stroke', '#fff')
      .attr('stroke-width', 1.5)
      .attr('opacity', 0.6)

    // Inner fill circle
    nodeEnter.append('circle')
      .attr('class', 'node-inner')
      .attr('r', d => nodeRadius(d.depth, d.maxDepth, numAgents))

    // Root glow ring (only for root)
    nodeEnter.filter(d => d.isRoot)
      .append('circle')
      .attr('class', 'node-root-glow')
      .attr('r', d => nodeRadius(d.depth, d.maxDepth, numAgents) + 8)
      .attr('fill', 'none')
      .attr('stroke', '#4ade80')
      .attr('stroke-width', 3)
      .attr('opacity', 0.8)

    // Agent ID label on each node
    nodeEnter.append('text')
      .attr('class', 'node-label')
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'central')
      .attr('fill', '#fff')
      .attr('font-weight', 600)
      .attr('font-family', 'Inter, sans-serif')
      .attr('font-size', d => {
        const r = nodeRadius(d.depth, d.maxDepth, numAgents)
        return Math.max(r * 0.85, 8) + 'px'
      })
      .attr('pointer-events', 'none')
      .style('text-shadow', '0 1px 3px rgba(0,0,0,0.6)')
      .text(d => d.id)

    // Invisible hit area for easier hover/click on small nodes
    nodeEnter.append('circle')
      .attr('class', 'node-hitarea')
      .attr('r', d => Math.max(nodeRadius(d.depth, d.maxDepth, numAgents) + 8, 16))
      .attr('fill', 'transparent')
      .attr('stroke', 'none')
      .style('cursor', 'pointer')

    // ── Merge (enter + update) ──
    const allNodes = nodeSelection.merge(nodeEnter)

    // Animate positions
    allNodes.transition()
      .duration(800)
      .ease(d3.easeCubicInOut)
      .attr('transform', d => `translate(${d.x},${d.y})`)
      .attr('opacity', 1)

    // Update inner circle colors
    allNodes.select('.node-inner')
      .transition()
      .duration(600)
      .attr('fill', d => d.isRoot ? '#7c5dfa' : getNodeColor(d.id))
      .attr('stroke', d => d.isRoot ? '#4ade80' : 'rgba(255,255,255,0.4)')
      .attr('stroke-width', d => d.isRoot ? 2 : 1)

    // Exit
    nodeSelection.exit()
      .transition()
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

        // Scale up the inner circle
        d3.select(nodeGroup).select('.node-inner')
          .transition()
          .duration(200)
          .attr('r', nodeRadius(d.depth, d.maxDepth, numAgents) * 1.3)

        d3.select(nodeGroup).select('.node-outer')
          .transition()
          .duration(200)
          .attr('r', (nodeRadius(d.depth, d.maxDepth, numAgents) + 3) * 1.3)
          .attr('stroke', '#a388ff')
          .attr('opacity', 1)
      })
      .on('mouseleave', function(event, d) {
        setTooltip(null)
        const nodeGroup = this.parentNode
        d3.select(nodeGroup).select('.node-inner')
          .transition()
          .duration(200)
          .attr('r', nodeRadius(d.depth, d.maxDepth, numAgents))

        d3.select(nodeGroup).select('.node-outer')
          .transition()
          .duration(200)
          .attr('r', nodeRadius(d.depth, d.maxDepth, numAgents) + 3)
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
      .transition()
      .duration(400)
      .attr('stroke', d => {
        if (selectedPath.has(d.source.id) && selectedPath.has(d.target.id)) {
          return '#a388ff'
        }
        return 'rgba(255,255,255,0.15)'
      })
      .attr('stroke-width', d => {
        if (selectedPath.has(d.source.id) && selectedPath.has(d.target.id)) {
          return 3
        }
        return 1.5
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
      .transition()
      .duration(400)
      .attr('opacity', d => {
        if (selectedPath.size > 0) {
          return selectedPath.has(d.id) ? 1 : 0.25
        }
        return 1
      })

    // Add selection ring
    g.selectAll('.node-select-ring').remove()
    if (selectedNodeId !== null && selectedNodeId !== undefined) {
      const selectedGroup = g.selectAll('.tree-node')
        .filter(d => d.id === selectedNodeId)

      selectedGroup.append('circle')
        .attr('class', 'node-select-ring')
        .attr('r', d => nodeRadius(d.depth, d.maxDepth, numAgents) + 12)
        .attr('fill', 'none')
        .attr('stroke', '#a388ff')
        .attr('stroke-width', 2)
        .attr('stroke-dasharray', '4 2')
        .attr('opacity', 0)
        .transition()
        .duration(400)
        .attr('opacity', 0.85)
        .attr('r', d => nodeRadius(d.depth, d.maxDepth, numAgents) + 7)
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
