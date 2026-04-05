import { useEffect, useRef } from 'react'
import * as d3 from 'd3'
import styles from './GlobalCostChart.module.css'

export default function GlobalResponseChart({ experiment, activeIterations }) {
  const chartRef = useRef()

  useEffect(() => {
    const globalResponses = experiment?.globalResponses;
    if (!globalResponses || globalResponses.length === 0) return;
    if (!chartRef.current) return;

    const container = d3.select(chartRef.current)
    container.selectAll('*').remove()

    // Setup dimensions
    const margin = { top: 20, right: 20, bottom: 40, left: 50 };
    const width = container.node().getBoundingClientRect().width - margin.left - margin.right;
    const height = 200 - margin.top - margin.bottom;

    const svg = container
      .append('svg')
      .attr('width', width + margin.left + margin.right)
      .attr('height', height + margin.top + margin.bottom)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Setup scales
    const xExtent = d3.extent(globalResponses, d => d.x);
    const yExtent = d3.extent(globalResponses, d => d.y);

    const xPad = (xExtent[1] - xExtent[0]) * 0.1 || 0.1;
    const yPad = (yExtent[1] - yExtent[0]) * 0.1 || 0.1;

    const xScale = d3.scaleLinear()
      .domain([xExtent[0] - xPad, xExtent[1] + xPad])
      .range([0, width]);

    const yScale = d3.scaleLinear()
      .domain([yExtent[0] - yPad, yExtent[1] + yPad])
      .range([height, 0]);

    // Draw axes
    svg.append('g')
      .attr('transform', `translate(0,${height})`)
      .call(d3.axisBottom(xScale).ticks(5))
      .attr('color', 'var(--text-muted)')
      .selectAll('text')
      .style('font-family', 'inherit');

    svg.append('g')
      .call(d3.axisLeft(yScale).ticks(5))
      .attr('color', 'var(--text-muted)')
      .selectAll('text')
      .style('font-family', 'inherit');
      
    // Style grid lines
    svg.selectAll('.tick line')
      .attr('stroke', 'var(--border-glass)')
      .attr('stroke-dasharray', '2,2');
    svg.selectAll('.domain').remove();

    // Line generator for trajectory
    const line = d3.line()
      .x(d => xScale(d.x))
      .y(d => yScale(d.y))
      .curve(d3.curveCatmullRom.alpha(0.5));

    // Draw the trajectory line
    svg.append('path')
      .datum(globalResponses)
      .attr('fill', 'none')
      .attr('stroke', 'var(--accent)')
      .attr('stroke-width', 2)
      .attr('stroke-opacity', 0.5)
      .attr('d', line);

    // Draw all points softly
    svg.append('g')
      .selectAll('circle')
      .data(globalResponses)
      .enter()
      .append('circle')
      .attr('cx', d => xScale(d.x))
      .attr('cy', d => yScale(d.y))
      .attr('r', 3)
      .attr('fill', 'var(--accent)')
      .attr('opacity', 0.3);

    // Draw active iteration markers
    const markerColors = ['var(--accent)', 'var(--accent-light)'];
    
    activeIterations.forEach((iterIndex, i) => {
      const activeData = globalResponses.find(d => d.iter === iterIndex);
      if (activeData) {
        const color = markerColors[i % markerColors.length];

        // Draw crosshair lines for the active point
        svg.append('line')
          .attr('x1', xScale(activeData.x))
          .attr('y1', 0)
          .attr('x2', xScale(activeData.x))
          .attr('y2', height)
          .attr('stroke', color)
          .attr('stroke-dasharray', '4,4')
          .attr('stroke-width', 1)
          .attr('opacity', 0.5);

        svg.append('line')
          .attr('x1', 0)
          .attr('y1', yScale(activeData.y))
          .attr('x2', width)
          .attr('y2', yScale(activeData.y))
          .attr('stroke', color)
          .attr('stroke-dasharray', '4,4')
          .attr('stroke-width', 1)
          .attr('opacity', 0.5);

        // Core dot
        svg.append('circle')
          .attr('cx', xScale(activeData.x))
          .attr('cy', yScale(activeData.y))
          .attr('r', 6)
          .attr('fill', color)
          .attr('stroke', '#fff')
          .attr('stroke-width', 2);

        // Outer pulsing ring
        const ring = svg.append('circle')
          .attr('cx', xScale(activeData.x))
          .attr('cy', yScale(activeData.y))
          .attr('r', 6)
          .attr('fill', 'none')
          .attr('stroke', color)
          .attr('stroke-width', 2);
          
        function pulse() {
          ring
            .attr('r', 6)
            .attr('stroke-opacity', 1)
            .transition()
            .duration(1500)
            .attr('r', 15)
            .attr('stroke-opacity', 0)
            .on('end', pulse);
        }
        pulse();
      }
    });

  }, [experiment, activeIterations])

  return (
    <div className={styles.chartContainer}>
      <div className={styles.chartHeader}>
        Global Response Vector (PCA Projection)
      </div>
      <div className={styles.chartSvgWrapper} ref={chartRef} />
    </div>
  )
}
