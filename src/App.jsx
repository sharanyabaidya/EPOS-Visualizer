/**
 * App.jsx
 * Root component for the EPOS Web Visualizer.
 *
 * Manages global state:
 *   - Selected experiment parameters (agents, plans, α, β)
 *   - Current iteration indices (iterationA, iterationB)
 *   - Split screen toggle (isSplit)
 *   - Color mode (complex cost / local cost)
 *   - Iteration display mode (all / key changes only)
 *
 * Layout (top-to-bottom):
 *   ┌────────────────────────────────────────────────────────────────────────┐
 *   │  ControlPanel (header)                                                 │
 *   ├───────────────────────┬───────────────────────┬────────────────────────┤
 *   │  TreeViewer A         │  TreeViewer B (opt)   │  Info sidebar          │
 *   │  (PNG tree)           │  (PNG tree)           │  ┌──────────────────┐  │
 *   │                       │                       │  │ Exp info &       │  │
 *   │                       │                       │  │ Diff Table       │  │
 *   │                       │                       │  └──────────────────┘  │
 *   ├───────────────────────┴───────────────────────┴────────────────────────┤
 *   │  IterationControls A (slider + play/pause)                             │
 *   │  IterationControls B (opt)                                             │
 *   ├────────────────────────────────────────────────────────────────────────┤
 *   │  GlobalCostChart (D3 line chart with A and B markers)                  │
 *   └────────────────────────────────────────────────────────────────────────┘
 */
import { useState, useEffect, useCallback, useMemo } from "react";
import ControlPanel from "./components/ControlPanel.jsx";
import TreeViewer from "./components/TreeViewer.jsx";
import IterationControls from "./components/IterationControls.jsx";
import MetricConvergenceChart from "./components/MetricConvergenceChart.jsx";
import GlobalResponseChart from "./components/GlobalResponseChart.jsx";
import LocalCostChart from "./components/LocalCostChart.jsx";
import { useExperiment, useDropdownOptions } from "./hooks/useExperiment.js";
import styles from "./App.module.css";

/** Metric definitions for the convergence chart selector (left panel) */
const METRIC_CONFIGS = {
  globalCost: {
    label: "Global Cost",
    title: "Global Cost Convergence",
    yLabel: "Global Cost",
    color: "#7c5dfa",
    extract: (agents) =>
      agents.reduce((max, a) => Math.max(max, a.complexCost), 0),
  },
  unfairness: {
    label: "Unfairness",
    title: "Unfairness Convergence",
    yLabel: "Unfairness (\u03c3)",
    color: "#f87171",
    extract: (agents) => {
      const costs = agents.map((a) => a.localCost);
      const mean = costs.reduce((s, c) => s + c, 0) / costs.length;
      const variance =
        costs.reduce((s, c) => s + (c - mean) ** 2, 0) / costs.length;
      return Math.sqrt(variance);
    },
  },
  localCost: {
    label: "Local Cost",
    title: "Local Cost Convergence",
    yLabel: "Avg Local Cost",
    color: "#4fd1c5",
    extract: (agents) =>
      agents.reduce((s, a) => s + a.localCost, 0) / agents.length,
  },
};

/** Fixed config for the Complex Cost right panel */
const COMPLEX_COST_CONFIG = {
  title: "Complex Cost Convergence",
  yLabel: "Avg Complex Cost",
  color: "#fbbf24",
  extract: (agents) =>
    agents.reduce((s, a) => s + a.complexCost, 0) / agents.length,
};

export default function App() {
  const [experiments, setExperiments] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Selected experiment parameters
  const [selection, setSelection] = useState({
    numAgents: 10,
    numPlans: 5,
    alpha: 0.0,
    beta: 0.0,
    treeType: "binary", // 'binary' | 'ternary'
    simulation: 1,
  });

  const [iterationA, setIterationA] = useState(0);
  const [iterationB, setIterationB] = useState(0);
  const [isSplit, setIsSplit] = useState(false);

  const [colorMode, setColorMode] = useState("complex"); // 'complex' | 'local'
  const [iterMode, setIterMode] = useState("all"); // 'all' | 'key'
  const [convergenceMetric, setConvergenceMetric] = useState("globalCost");

  // Load experiments.json on mount
  useEffect(() => {
    fetch("/data/experiments.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        setExperiments(data.experiments);
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load experiments.json:", err);
        setError(err.message);
        setLoading(false);
      });
  }, []);

  const experiment = useExperiment(experiments, selection);
  const options = useDropdownOptions(experiments, selection.treeType);

  // Compute convergence metric data for the selected metric
  const activeMetricConfig = METRIC_CONFIGS[convergenceMetric];
  const metricData = useMemo(() => {
    if (!experiment?.iterations) return [];
    return experiment.iterations.slice(0, 10).map((it) => ({
      iter: it.iteration,
      value: activeMetricConfig.extract(it.agents),
    }));
  }, [experiment, activeMetricConfig]);

  // Fixed Complex Cost data for the right panel
  const complexCostData = useMemo(() => {
    if (!experiment?.iterations) return [];
    return experiment.iterations.slice(0, 10).map((it) => ({
      iter: it.iteration,
      value: COMPLEX_COST_CONFIG.extract(it.agents),
    }));
  }, [experiment]);

  // When dropdowns change, if no matching experiment exists, find the closest valid one
  useEffect(() => {
    if (!experiment && experiments?.length) {
      const isTernarySelected = selection.treeType === "ternary";
      const treeFiltered = experiments.filter((e) => {
        const isTernaryExp = e.id.includes("_ternary");
        return isTernarySelected ? isTernaryExp : !isTernaryExp;
      });

      if (!treeFiltered.length) return;

      const subset = treeFiltered.filter(
        (e) =>
          e.config.numAgents === selection.numAgents &&
          e.config.numPlans === selection.numPlans,
      );

      let fallback = subset[0] || treeFiltered[0];

      const matchAlpha = subset.find(
        (e) => Math.abs(e.config.alpha - selection.alpha) < 0.001,
      );
      const matchBeta = subset.find(
        (e) => Math.abs(e.config.beta - selection.beta) < 0.001,
      );

      if (matchAlpha) fallback = matchAlpha;
      else if (matchBeta) fallback = matchBeta;

      setSelection((prev) => ({
        ...prev,
        numAgents: fallback.config.numAgents,
        numPlans: fallback.config.numPlans,
        alpha: fallback.config.alpha,
        beta: fallback.config.beta,
      }));
    }
  }, [experiment, experiments, selection]);

  // When experiment changes, reset iteration
  useEffect(() => {
    setIterationA(0);
    setIterationB(0);
  }, [experiment?.id]);

  // Sync B to A when disabling split
  useEffect(() => {
    if (!isSplit) {
      setIterationB(iterationA);
    }
  }, [isSplit]);

  const handleIterChangeA = useCallback((valOrFn) => {
    setIterationA((prev) =>
      typeof valOrFn === "function" ? valOrFn(prev) : valOrFn,
    );
  }, []);
  const handleIterChangeB = useCallback((valOrFn) => {
    setIterationB((prev) =>
      typeof valOrFn === "function" ? valOrFn(prev) : valOrFn,
    );
  }, []);

  if (loading) return <LoadingScreen />;
  if (error) return <ErrorScreen message={error} />;

  // Derive global cost + experiment summary for sidebar
  const iterDataA = experiment?.iterations?.[iterationA];
  const globalCostA = iterDataA
    ? iterDataA.agents
        .reduce((max, a) => Math.max(max, a.complexCost), 0)
        .toFixed(4)
    : "—";

  const iterDataB = experiment?.iterations?.[iterationB];
  const globalCostB = iterDataB
    ? iterDataB.agents
        .reduce((max, a) => Math.max(max, a.complexCost), 0)
        .toFixed(4)
    : "—";

  return (
    <div className={styles.app}>
      <ControlPanel
        selection={selection}
        onSelection={setSelection}
        colorMode={colorMode}
        onColorMode={setColorMode}
        iterMode={iterMode}
        onIterMode={setIterMode}
        isSplit={isSplit}
        onSplitToggle={setIsSplit}
        options={options}
        experiment={experiment}
      />

      <main className={styles.main}>
        {/* Tree visualization */}
        <div
          className={`${styles.treeArea} ${isSplit ? styles.treeAreaSplit : ""}`}
        >
          <div className={styles.treeHalf}>
            {isSplit && (
              <div className={`${styles.treeBadge} ${styles.badgeA}`}>
                Panel A
              </div>
            )}
            <TreeViewer
              experiment={experiment}
              iteration={iterationA}
              colorMode={colorMode}
            />
          </div>

          {isSplit && (
            <>
              <div className={styles.treeDivider} />
              <div className={styles.treeHalf}>
                <div className={`${styles.treeBadge} ${styles.badgeB}`}>
                  Panel B
                </div>
                <TreeViewer
                  experiment={experiment}
                  iteration={iterationB}
                  colorMode={colorMode}
                />
              </div>
            </>
          )}
        </div>

        {/* Info sidebar */}
        <aside
          className={`glass ${styles.sidebar} ${isSplit ? styles.sidebarWide : ""}`}
        >
          <SidebarInfo
            experiment={experiment}
            iterationA={iterationA}
            iterationB={iterationB}
            globalCostA={globalCostA}
            globalCostB={globalCostB}
            colorMode={colorMode}
            isSplit={isSplit}
            onIterationA={handleIterChangeA}
            onIterationB={handleIterChangeB}
            iterMode={iterMode}
          />
        </aside>
      </main>

      {/* Bottom: convergence analytics + charts */}
      <footer
        className={`${styles.footer} ${isSplit ? styles.footerSplit : ""}`}
      >
        <div className={styles.convergenceSection}>
          {/* Left panel: dropdown + dynamic metric graph */}
          <div className={styles.convergenceLeft}>
            <div className={styles.convergenceDropdown}>
              <select
                value={convergenceMetric}
                onChange={(e) => setConvergenceMetric(e.target.value)}
                id="select-metric"
              >
                {Object.entries(METRIC_CONFIGS).map(([key, cfg]) => (
                  <option key={key} value={key}>
                    {cfg.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.convergenceChart}>
              <MetricConvergenceChart
                data={metricData}
                title={activeMetricConfig.title}
                showTitle={false}
                yLabel={activeMetricConfig.yLabel}
                color={activeMetricConfig.color}
                activeIterations={
                  isSplit ? [iterationA, iterationB] : [iterationA]
                }
                onIteration={handleIterChangeA}
                keyIterations={experiment?.keyIterations ?? []}
              />
            </div>
          </div>

          {/* Right panel: fixed Complex Cost graph */}
          <div className={styles.convergenceRight}>
            <MetricConvergenceChart
              data={complexCostData}
              title={COMPLEX_COST_CONFIG.title}
              yLabel={COMPLEX_COST_CONFIG.yLabel}
              color={COMPLEX_COST_CONFIG.color}
              activeIterations={
                isSplit ? [iterationA, iterationB] : [iterationA]
              }
              onIteration={handleIterChangeA}
              keyIterations={experiment?.keyIterations ?? []}
            />
          </div>
        </div>

        <div className={styles.chartArea}>
          <div className={styles.vectorChartContainer}>
            <GlobalResponseChart
              experiment={experiment}
              activeIterations={
                isSplit ? [iterationA, iterationB] : [iterationA]
              }
            />
          </div>
          <div className={styles.localCostChartContainer}>
            <LocalCostChart
              experiment={experiment}
              activeIterations={
                isSplit ? [iterationA, iterationB] : [iterationA]
              }
            />
          </div>
        </div>
      </footer>
    </div>
  );
}

/** Sidebar summary card + Agent Plans Table */
function SidebarInfo({
  experiment,
  iterationA,
  iterationB,
  globalCostA,
  globalCostB,
  colorMode,
  isSplit,
  onIterationA,
  onIterationB,
  iterMode,
}) {
  if (!experiment)
    return <div className={styles.sidebarEmpty}>No experiment selected</div>;
  const { config, iterations } = experiment;
  const gamma = (1 - config.alpha - config.beta).toFixed(2);

  const iterDataA = iterations[iterationA] ?? iterations[0];
  const agentsA = iterDataA?.agents || [];

  const iterDataB = isSplit ? (iterations[iterationB] ?? iterations[0]) : null;
  const agentsB = iterDataB?.agents || [];

  const costLabel = colorMode === "complex" ? "Complex" : "Local";

  return (
    <div className={styles.sidebarContent}>
      <div className={styles.sidebarTitle}>Experiment</div>

      <div className={styles.infoGrid}>
        <InfoRow label="Agents" value={config.numAgents} />
        <InfoRow label="Plans" value={config.numPlans} />
        <InfoRow label="Iterations" value={config.numIterations} />
        <InfoRow label="Dataset" value={config.dataset ?? "—"} small />
        <InfoRow label="Algorithm" value="EPOS" />
      </div>

      <div className={styles.sidebarIterSection}>
        <div className={styles.sidebarDivider} />
        <div className={styles.sidebarTitle}>
          {isSplit ? "Panel A" : "Panel"}
        </div>
        <IterationControls
          experiment={experiment}
          iteration={iterationA}
          onIteration={onIterationA}
          iterMode={iterMode}
        />
        {isSplit && (
          <>
            <div className={styles.sidebarTitle} style={{ marginTop: 4 }}>
              Panel B
            </div>
            <IterationControls
              experiment={experiment}
              iteration={iterationB}
              onIteration={onIterationB}
              iterMode={iterMode}
            />
          </>
        )}
      </div>

      <div className={styles.sidebarDivider} />
      <div className={styles.sidebarTitle}>
        {isSplit ? "Current States" : "Current State"}
      </div>

      <div className={styles.infoGrid}>
        <InfoRow
          label={isSplit ? "Iter A" : "Iteration"}
          value={iterationA}
          labelAccent={isSplit ? "purple" : null}
        />
        <InfoRow
          label={isSplit ? "Cost A" : "Global Cost"}
          value={globalCostA}
          accent
        />
        {isSplit && (
          <>
            <InfoRow label="Iter B" value={iterationB} labelAccent="teal" />
            <InfoRow label="Cost B" value={globalCostB} accent="teal" />
          </>
        )}
      </div>

      {/* Agent Plans Table */}
      <div
        className={`${styles.agentTableContainer} ${isSplit ? styles.tableContainerSplit : ""}`}
      >
        <div
          className={`${styles.agentTableHeader} ${isSplit ? styles.tableHeaderSplit : ""}`}
        >
          <span>Agent</span>
          <span className={isSplit ? styles.headerA : ""}>
            {isSplit ? "Plan A" : "Plan"}
          </span>
          {isSplit && <span className={styles.headerB}>Plan B</span>}
          <span
            className={isSplit ? styles.headerA : ""}
            style={{ textAlign: "right" }}
          >
            {isSplit ? "Cost A" : costLabel}
          </span>
          {isSplit && (
            <span className={styles.headerB} style={{ textAlign: "right" }}>
              Cost B
            </span>
          )}
        </div>
        <div className={styles.agentTableBody}>
          {agentsA.map((a, i) => {
            const b = isSplit ? agentsB[i] : null;
            const changed = isSplit && b && a.plan !== b.plan;
            const costA = (
              colorMode === "complex" ? a.complexCost : a.localCost
            ).toFixed(4);
            const costB = b
              ? (colorMode === "complex" ? b.complexCost : b.localCost).toFixed(
                  4,
                )
              : null;

            return (
              <div
                key={a.id}
                className={`${styles.agentTableRow} ${isSplit ? styles.tableRowSplit : ""} ${changed ? styles.rowChanged : ""}`}
              >
                <span className={styles.agentId}>{a.id}</span>
                <span
                  className={`${styles.agentPlan} ${isSplit ? styles.planA : ""}`}
                  title={`Plan ${a.plan}`}
                >
                  {isSplit ? a.plan : `Plan ${a.plan}`}
                </span>
                {isSplit && (
                  <span
                    className={`${styles.agentPlan} ${styles.planB}`}
                    title={`Plan ${b.plan}`}
                  >
                    {b.plan}
                  </span>
                )}
                <span
                  className={`${styles.agentCost} ${isSplit ? styles.costA : ""}`}
                >
                  {costA}
                </span>
                {isSplit && (
                  <span className={`${styles.agentCost} ${styles.costB}`}>
                    {costB}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value, accent, labelAccent, small }) {
  let valClass = styles.infoValue;
  if (accent === true || accent === "purple")
    valClass += ` ${styles.infoAccent}`;
  if (accent === "teal") valClass += ` ${styles.infoAccentTeal}`;
  if (small) valClass += ` ${styles.infoSmall}`;

  let labClass = styles.infoLabel;
  if (labelAccent === "teal") labClass += ` ${styles.infoAccentTeal}`;
  else if (labelAccent === "purple") labClass += ` ${styles.infoAccent}`;

  return (
    <>
      <span className={labClass}>{label}</span>
      <span className={valClass}>{value}</span>
    </>
  );
}

function WeightBar({ label, value, color }) {
  return (
    <div className={styles.weightRow}>
      <span className={styles.weightLabel}>{label}</span>
      <div className={styles.weightTrack}>
        <div
          className={styles.weightFill}
          style={{ width: `${value * 100}%`, background: color }}
        />
      </div>
      <span className={styles.weightVal}>{value.toFixed(1)}</span>
    </div>
  );
}

function LoadingScreen() {
  return (
    <div className={styles.fullScreen}>
      <div className={styles.loadingSpinner} />
      <p>Loading experiment data…</p>
    </div>
  );
}

function ErrorScreen({ message }) {
  return (
    <div className={styles.fullScreen}>
      <div className={styles.errorIcon}>⚠</div>
      <p>Failed to load data: {message}</p>
      <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>
        Make sure the dev server is running from the EPOS_Web_Visualizer
        directory.
      </p>
    </div>
  );
}
