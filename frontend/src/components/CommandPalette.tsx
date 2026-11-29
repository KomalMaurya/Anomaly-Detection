import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Cpu,
  LayoutDashboard,
  Moon,
  Search,
  Sliders,
  Sun,
  X,
} from 'lucide-react';
import type { AnomalyEventListItem } from '../types/api';
import type { ThemeMode } from '../theme';
import { ConsensusBadge } from './Badges';

type TabId = 'overview' | 'telemetry' | 'triage' | 'models' | 'sandbox';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  anomalies: AnomalyEventListItem[];
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigateTab: (tab: TabId) => void;
  onSelectAnomaly: (timestamp: string) => void;
}

const NAV_COMMANDS: Array<{ id: TabId; label: string; hint: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview Telemetry', hint: 'KPIs, heatmap & priority alerts', icon: LayoutDashboard },
  { id: 'telemetry', label: 'Power Waveform', hint: 'Signal oscilloscope & baselines', icon: Activity },
  { id: 'triage', label: 'Flagged Anomalies', hint: 'Filter, sort & audit 333 events', icon: AlertTriangle },
  { id: 'models', label: 'Models & XAI', hint: 'Metrics, thresholds & TreeSHAP', icon: Cpu },
  { id: 'sandbox', label: 'What-If Simulator', hint: 'Live inference sandbox', icon: Sliders },
];

export function CommandPalette({
  open,
  onClose,
  anomalies,
  theme,
  onToggleTheme,
  onNavigateTab,
  onSelectAnomaly,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const matchingEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...anomalies].sort((a, b) => b.num_models_flagged - a.num_models_flagged);
    if (!q) return sorted.slice(0, 5);
    return sorted
      .filter(
        (a) =>
          a.timestamp.toLowerCase().includes(q) ||
          a.human_readable_diagnostic.toLowerCase().includes(q) ||
          a.consensus_level.toLowerCase().includes(q) ||
          a.top_shap_features.some((f) => f.feature.toLowerCase().includes(q))
      )
      .slice(0, 7);
  }, [anomalies, query]);

  const matchingNav = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NAV_COMMANDS;
    return NAV_COMMANDS.filter(
      (n) => n.label.toLowerCase().includes(q) || n.hint.toLowerCase().includes(q)
    );
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-20 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-borderStrong bg-panel shadow-elevated"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-3.5">
          <Search className="h-4 w-4 text-signal-cyan" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to workspace, timestamp (e.g. 2010-04-11), or SHAP driver..."
            className="w-full bg-transparent text-sm text-ink placeholder-ink-muted focus:outline-none"
          />
          <button
            onClick={onClose}
            className="rounded-md p-1 text-ink-muted hover:bg-elevated hover:text-ink"
            aria-label="Close command palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-2">
          {matchingNav.length > 0 && (
            <div className="mb-2">
              <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Workspaces
              </div>
              {matchingNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onNavigateTab(item.id);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition hover:bg-elevated"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-canvas text-signal-cyan">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div>
                        <div className="text-sm font-medium text-ink">{item.label}</div>
                        <div className="text-xs text-ink-muted">{item.hint}</div>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-ink-muted" />
                  </button>
                );
              })}
            </div>
          )}

          <div>
            <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              {query.trim() ? 'Matching Anomaly Events' : 'Top Consensus Events'}
            </div>
            {matchingEvents.length === 0 ? (
              <div className="px-3 py-4 text-xs text-ink-muted">No matching anomaly events.</div>
            ) : (
              matchingEvents.map((ev) => (
                <button
                  key={ev.timestamp}
                  onClick={() => {
                    onSelectAnomaly(ev.timestamp);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-elevated"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-medium text-ink">
                        {ev.timestamp}
                      </span>
                      <ConsensusBadge count={ev.num_models_flagged} />
                    </div>
                    <div className="mt-0.5 truncate text-xs text-ink-muted">
                      {ev.actual_power_kw.toFixed(2)} kW · {ev.top_shap_features?.[0]?.feature.replace(/_/g, ' ') ?? 'Anomaly'}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-medium text-signal-cyan tabular-nums">
                    {ev.actual_power_kw.toFixed(2)} kW
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="mt-2 border-t border-border pt-2">
            <button
              onClick={() => {
                onToggleTheme();
                onClose();
              }}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition hover:bg-elevated"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-canvas text-signal-amber">
                  {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                </span>
                <div>
                  <div className="text-sm font-medium text-ink">
                    Switch to {theme === 'dark' ? 'Daylight' : 'Control Room Dark'} Theme
                  </div>
                  <div className="text-xs text-ink-muted">Toggle console surface contrast</div>
                </div>
              </div>
              <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                Theme
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
