import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Command,
  Cpu,
  LayoutDashboard,
  Moon,
  RefreshCw,
  Search,
  Sliders,
  Sun,
  Zap,
} from 'lucide-react';
import { getAnomalies, getHealth, getOverview, subscribeDataMode } from './api/client';
import type {
  AnomalyEventListItem,
  DataSourceMode,
  HealthResponse,
  OverviewResponse,
} from './types/api';
import type { ThemeMode } from './theme';
import { OverviewPanel } from './components/OverviewPanel';
import { TelemetryExplorer } from './components/TelemetryExplorer';
import { AnomalyTriageTable } from './components/AnomalyTriageTable';
import { ModelLab } from './components/ModelLab';
import { WhatIfSandbox } from './components/WhatIfSandbox';
import { ForensicDrawer } from './components/ForensicDrawer';
import { CommandPalette } from './components/CommandPalette';

export type TabId = 'overview' | 'telemetry' | 'triage' | 'models' | 'sandbox';

export interface TriagePresetFilter {
  minConsensus?: number;
  model?: '' | 'Statistical_Baseline' | 'Isolation_Forest' | 'LSTM_Prediction' | 'LSTM_Autoencoder';
  reviewStatus?: '' | 'unreviewed' | 'confirmed_normal' | 'flagged_fault';
}

const TABS: Array<{ id: TabId; label: string; desc: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', desc: 'System health & patterns', icon: LayoutDashboard },
  { id: 'telemetry', label: 'Waveform', desc: 'Signal & baseline trace', icon: Activity },
  { id: 'triage', label: 'Anomalies', desc: 'Event triage & audit', icon: AlertTriangle },
  { id: 'models', label: 'Models & XAI', desc: 'Detectors & SHAP', icon: Cpu },
  { id: 'sandbox', label: 'Simulator', desc: 'Live what-if inference', icon: Sliders },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('gridpulse_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [dataMode, setDataMode] = useState<DataSourceMode>('live');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [allAnomalies, setAllAnomalies] = useState<AnomalyEventListItem[]>([]);
  const [selectedTimestamp, setSelectedTimestamp] = useState<string | null>(null);
  const [triagePreset, setTriagePreset] = useState<TriagePresetFilter | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => subscribeDataMode(setDataMode), []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('gridpulse_theme', theme);
    } catch {
      // ignore storage failures
    }
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const [h, ov, page1] = await Promise.all([
        getHealth(),
        getOverview(),
        getAnomalies({ page: 1, page_size: 200, sort_by: 'timestamp', order: 'asc' }),
      ]);
      let items = page1.items;
      if (page1.total_pages > 1) {
        const rest = await Promise.all(
          Array.from({ length: page1.total_pages - 1 }, (_, i) =>
            getAnomalies({ page: i + 2, page_size: 200, sort_by: 'timestamp', order: 'asc' })
          )
        );
        items = [...items, ...rest.flatMap((r) => r.items)];
      }
      setHealth(h);
      setOverview(ov);
      setAllAnomalies(items);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap, refreshKey]);

  const handleReviewSaved = () => {
    setRefreshKey((k) => k + 1);
  };

  const navigateWithTriagePreset = (preset?: TriagePresetFilter) => {
    if (preset) {
      setTriagePreset({ ...preset });
    }
    setActiveTab('triage');
  };

  const liveStats = useMemo(() => {
    const peakKw = allAnomalies.reduce((m, a) => Math.max(m, a.actual_power_kw), 0);
    const unreviewed = overview?.review_status_breakdown.unreviewed ?? 0;
    const total = overview?.candidate_anomaly_count ?? allAnomalies.length;
    const reviewed = Math.max(0, total - unreviewed);
    const unanimous = overview?.consensus_breakdown['4'] ?? 0;
    return { peakKw, unreviewed, reviewed, total, unanimous };
  }, [allAnomalies, overview]);

  const currentTabMeta = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  const orderedAnomalyTimestamps = useMemo(
    () =>
      [...allAnomalies]
        .sort((a, b) => b.num_models_flagged - a.num_models_flagged || b.actual_power_kw - a.actual_power_kw)
        .map((a) => a.timestamp),
    [allAnomalies]
  );

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      {/* Desktop Left Navigation Rail */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-border bg-panel lg:flex">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <button
            onClick={() => setActiveTab('overview')}
            className="flex items-center gap-3 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-signal-cyan/35 bg-signal-cyan/12 text-signal-cyan">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-ink">GridPulse</div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                15m Grid Monitor
              </div>
            </div>
          </button>
        </div>

        {/* Quick Command Search Button */}
        <div className="px-4 pt-4">
          <button
            onClick={() => setCommandOpen(true)}
            className="flex w-full items-center justify-between rounded-xl border border-border bg-canvas/80 px-3 py-2 text-xs text-ink-muted transition hover:border-borderStrong hover:text-ink"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-signal-cyan" />
              Search events...
            </span>
            <kbd className="inline-flex items-center gap-0.5 rounded border border-border bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
              <Command className="h-2.5 w-2.5" />K
            </kbd>
          </button>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 space-y-1 px-3 py-4">
          <div className="px-2 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Telemetry Views
          </div>
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={
                  active
                    ? 'group relative flex w-full items-center justify-between rounded-xl border border-signal-cyan/25 bg-signal-cyan/10 px-3 py-2.5 text-left transition'
                    : 'group flex w-full items-center justify-between rounded-xl border border-transparent px-3 py-2.5 text-left transition hover:bg-elevated/70'
                }
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={
                      active
                        ? 'h-4 w-4 text-signal-cyan'
                        : 'h-4 w-4 text-ink-muted transition group-hover:text-ink-secondary'
                    }
                  />
                  <div>
                    <div
                      className={
                        active
                          ? 'text-sm font-semibold text-ink'
                          : 'text-sm font-medium text-ink-secondary group-hover:text-ink'
                      }
                    >
                      {tab.label}
                    </div>
                    <div className="text-[11px] text-ink-muted">{tab.desc}</div>
                  </div>
                </div>

                {tab.id === 'triage' && liveStats.total > 0 && (
                  <span className="rounded-md border border-border bg-canvas px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink-secondary tabular-nums">
                    {liveStats.total}
                  </span>
                )}
                {tab.id === 'overview' && liveStats.unanimous > 0 && (
                  <span className="rounded-md border border-signal-rose/35 bg-signal-rose/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-signal-rose tabular-nums">
                    {liveStats.unanimous}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Ensemble Status Panel */}
        <div className="border-t border-border p-4">
          <div className="rounded-xl border border-border bg-canvas/70 p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Ensemble Status
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium text-signal-emerald">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-signal-emerald opacity-75" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-signal-emerald" />
                </span>
                4 Active
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-border pt-2.5 text-[11px] tabular-nums">
              <div>
                <div className="text-ink-muted">Peak Spike</div>
                <div className="font-mono font-semibold text-signal-amber">
                  {liveStats.peakKw > 0 ? `${liveStats.peakKw.toFixed(2)} kW` : '—'}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Triaged</div>
                <div className="font-mono font-semibold text-ink">
                  {liveStats.reviewed}/{liveStats.total}
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Command Header */}
        <header className="sticky top-0 z-30 border-b border-border bg-panel/90 backdrop-blur-md">
          <div className="flex items-center justify-between gap-4 px-5 py-3 lg:px-8">
            <div className="flex items-center gap-3">
              {/* Mobile Brand */}
              <button
                onClick={() => setActiveTab('overview')}
                className="flex items-center gap-2 lg:hidden"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-signal-cyan/35 bg-signal-cyan/12 text-signal-cyan">
                  <Zap className="h-3.5 w-3.5" />
                </span>
                <span className="text-sm font-semibold text-ink">GridPulse</span>
              </button>

              <div className="hidden items-center gap-2.5 lg:flex">
                <span className="font-mono text-xs uppercase tracking-wider text-ink-muted">
                  Console
                </span>
                <span className="text-ink-muted">/</span>
                <span className="text-sm font-semibold text-ink">{currentTabMeta.label}</span>
              </div>
            </div>

            {/* Live Signal Ribbon */}
            <div className="hidden items-center gap-5 xl:flex">
              <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                <span className="text-ink-muted">CADENCE</span>
                <span className="rounded bg-elevated px-1.5 py-0.5 text-ink-secondary">15 MIN</span>
              </div>
              <div className="h-3.5 w-px bg-border" />
              <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                <span className="text-ink-muted">UNANIMOUS 4/4</span>
                <span className="rounded bg-signal-rose/12 px-1.5 py-0.5 font-semibold text-signal-rose">
                  {liveStats.unanimous} ALERTS
                </span>
              </div>
              <div className="h-3.5 w-px bg-border" />
              <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                <span className="text-ink-muted">TEST WINDOW</span>
                <span className="text-ink-secondary">
                  {(overview?.test_intervals ?? 27337).toLocaleString()} PTS
                </span>
              </div>
            </div>

            {/* Controls */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCommandOpen(true)}
                title="Search events (⌘K)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink-secondary transition hover:border-borderStrong hover:text-ink lg:hidden"
              >
                <Search className="h-3.5 w-3.5" />
              </button>

              <button
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                title={`Switch to ${theme === 'dark' ? 'daylight' : 'dark'} mode`}
                aria-label="Toggle theme"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition hover:border-borderStrong hover:text-ink"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-signal-amber" />
                    <span className="hidden sm:inline">Daylight</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-signal-cyan" />
                    <span className="hidden sm:inline">Control Dark</span>
                  </>
                )}
              </button>

              {dataMode === 'live' ? (
                <span
                  title={`Connected to ${health?.database_dialect ?? 'FastAPI'}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-signal-emerald/35 bg-signal-emerald/12 px-2.5 py-1 text-xs font-medium text-signal-emerald"
                >
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-signal-emerald opacity-75" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-signal-emerald" />
                  </span>
                  Live API
                </span>
              ) : (
                <span
                  title="Using local dataset snapshot"
                  className="inline-flex items-center gap-1.5 rounded-full border border-signal-amber/35 bg-signal-amber/12 px-2.5 py-1 text-xs font-medium text-signal-amber"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-signal-amber" />
                  Snapshot
                </span>
              )}

              <button
                onClick={() => setRefreshKey((k) => k + 1)}
                title="Refresh telemetry"
                aria-label="Refresh telemetry"
                className="rounded-lg border border-border bg-canvas p-1.5 text-ink-secondary transition hover:border-borderStrong hover:text-ink"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-signal-cyan' : ''}`} />
              </button>
            </div>
          </div>

          {/* Mobile Tab Bar */}
          <div className="flex gap-1 overflow-x-auto border-t border-border px-4 py-2 lg:hidden">
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={
                    active
                      ? 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-signal-cyan/30 bg-signal-cyan/12 px-3 py-1.5 text-xs font-medium text-signal-cyan'
                      : 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs text-ink-muted hover:text-ink'
                  }
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Workspace Content */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-5 py-7 lg:px-8 lg:py-8">
          {loading && !overview ? (
            <div className="flex flex-col items-center justify-center py-28 text-center">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-signal-cyan" />
              <div className="mt-4 font-mono text-xs uppercase tracking-wider text-ink-muted">
                Initializing Telemetry Stream...
              </div>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && overview && (
                <OverviewPanel
                  overview={overview}
                  anomalies={allAnomalies}
                  theme={theme}
                  onSelectAnomaly={setSelectedTimestamp}
                  onNavigateTab={(t) => setActiveTab(t)}
                  onNavigateTriage={navigateWithTriagePreset}
                />
              )}
              {activeTab === 'telemetry' && (
                <TelemetryExplorer
                  anomalies={allAnomalies}
                  theme={theme}
                  onSelectAnomaly={setSelectedTimestamp}
                />
              )}
              {activeTab === 'triage' && (
                <AnomalyTriageTable
                  refreshKey={refreshKey}
                  presetFilter={triagePreset}
                  onClearPreset={() => setTriagePreset(null)}
                  onSelectAnomaly={setSelectedTimestamp}
                />
              )}
              {activeTab === 'models' && <ModelLab theme={theme} />}
              {activeTab === 'sandbox' && <WhatIfSandbox dataMode={dataMode} theme={theme} />}
            </>
          )}
        </main>
      </div>

      {/* Forensic Event Inspector Drawer */}
      <ForensicDrawer
        timestamp={selectedTimestamp}
        orderedTimestamps={orderedAnomalyTimestamps}
        theme={theme}
        onNavigateAnomaly={setSelectedTimestamp}
        onClose={() => setSelectedTimestamp(null)}
        onReviewSaved={handleReviewSaved}
      />

      {/* Command Palette */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        anomalies={allAnomalies}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onNavigateTab={setActiveTab}
        onSelectAnomaly={setSelectedTimestamp}
      />
    </div>
  );
}
