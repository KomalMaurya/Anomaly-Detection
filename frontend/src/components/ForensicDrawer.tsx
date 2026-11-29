import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ShieldAlert,
  X,
} from 'lucide-react';
import type * as echarts from 'echarts';
import { getAnomalyDetail, updateAnomalyReview } from '../api/client';
import type { AnomalyForensicDetailResponse, ReviewStatusType } from '../types/api';
import { getChartPalette, type ThemeMode } from '../theme';
import { ConsensusBadge, ReviewStatusBadge } from './Badges';
import { EChart } from './EChart';

interface ForensicDrawerProps {
  timestamp: string | null;
  orderedTimestamps?: string[];
  theme: ThemeMode;
  onNavigateAnomaly?: (timestamp: string) => void;
  onClose: () => void;
  onReviewSaved: () => void;
}

export function ForensicDrawer({
  timestamp,
  orderedTimestamps = [],
  theme,
  onNavigateAnomaly,
  onClose,
  onReviewSaved,
}: ForensicDrawerProps) {
  const [detail, setDetail] = useState<AnomalyForensicDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<ReviewStatusType>('unreviewed');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [copied, setCopied] = useState(false);

  const palette = useMemo(() => getChartPalette(theme), [theme]);

  useEffect(() => {
    if (!timestamp) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [timestamp, onClose]);

  useEffect(() => {
    if (!timestamp) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setSavedToast(false);
    getAnomalyDetail(timestamp)
      .then((res) => {
        if (!cancelled) {
          setDetail(res);
          setStatus(res.review_status);
          setNotes(res.review_notes ?? '');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [timestamp]);

  const shapOption = useMemo<echarts.EChartsOption>(() => {
    const items = (detail?.full_shap_waterfall?.length
      ? detail.full_shap_waterfall
      : detail?.top_shap_features ?? []
    ).slice(0, 6);

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'none' },
        backgroundColor: palette.tooltipBg,
        borderColor: palette.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: palette.tooltipText, fontSize: 12 },
      },
      grid: { left: 148, right: 48, top: 8, bottom: 20 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.textMuted, fontSize: 10 },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: items.map((f) => f.feature.replace(/_/g, ' ')),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: palette.textPrimary, fontSize: 11 },
      },
      series: [
        {
          name: 'Attribution',
          type: 'bar',
          barWidth: '52%',
          data: items.map((f) => {
            const val = Number(f.attribution ?? 0);
            return {
              value: Number(val.toFixed(3)),
              itemStyle: {
                color: val >= 0 ? palette.amber : palette.emerald,
                borderRadius: val >= 0 ? [0, 5, 5, 0] : [5, 0, 0, 5],
              },
            };
          }),
          label: {
            show: true,
            position: 'right',
            color: palette.textSecondary,
            fontSize: 11,
            fontFamily: 'JetBrains Mono, monospace',
            formatter: (p: unknown) => {
              const v = Number((p as { value?: number }).value ?? 0);
              return `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
            },
          },
        },
      ],
    };
  }, [detail, palette]);

  const miniWaveOption = useMemo<echarts.EChartsOption | null>(() => {
    const win = detail?.surrounding_window_6h ?? [];
    if (win.length === 0) return null;
    const targetPt = win.find((w) => w.is_target);
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: palette.tooltipBg,
        borderColor: palette.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: palette.tooltipText, fontSize: 11 },
      },
      grid: { left: 38, right: 16, top: 24, bottom: 24 },
      xAxis: {
        type: 'category',
        data: win.map((w) => w.timestamp.slice(11, 16)),
        axisLine: { lineStyle: { color: palette.axisLine } },
        axisLabel: { color: palette.textMuted, fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.textMuted, fontSize: 10 },
      },
      series: [
        {
          name: 'Actual kW',
          type: 'line',
          showSymbol: false,
          smooth: 0.15,
          lineStyle: { color: palette.cyan, width: 2 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: palette.cyanSoft },
                { offset: 1, color: 'rgba(34, 211, 238, 0.00)' },
              ],
            },
          },
          data: win.map((w) => w.actual_power_kw),
          markPoint: targetPt
            ? {
                symbolSize: 36,
                itemStyle: { color: palette.rose },
                label: { color: '#FFFFFF', fontSize: 10, fontWeight: 600 },
                data: [
                  {
                    name: 'Event',
                    coord: [targetPt.timestamp.slice(11, 16), targetPt.actual_power_kw ?? 0],
                    value: `${Number(targetPt.actual_power_kw ?? 0).toFixed(1)}`,
                  },
                ],
              }
            : undefined,
        },
        {
          name: 'Expected kW',
          type: 'line',
          showSymbol: false,
          lineStyle: { color: palette.emerald, width: 1.4, type: 'dotted' },
          data: win.map((w) => w.stat_expected_kw),
        },
      ],
    };
  }, [detail, palette]);

  if (!timestamp) return null;

  const currentIdx = orderedTimestamps.indexOf(timestamp);
  const prevTs = currentIdx > 0 ? orderedTimestamps[currentIdx - 1] : null;
  const nextTs =
    currentIdx >= 0 && currentIdx < orderedTimestamps.length - 1
      ? orderedTimestamps[currentIdx + 1]
      : null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await updateAnomalyReview(timestamp, {
        review_status: status,
        review_notes: notes.trim() || null,
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              review_status: updated.review_status,
              review_notes: updated.review_notes,
              reviewed_at: updated.reviewed_at,
            }
          : prev
      );
      setSavedToast(true);
      onReviewSaved();
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(timestamp).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const ctx = detail?.context_evaluation ?? {};
  const median = Number(ctx.historical_expected_median_kw ?? 0);
  const ratio = detail && median > 0 ? (detail.actual_power_kw / median).toFixed(1) : '—';

  const sub1 = Number(detail?.submetering_breakdown.sub1_kitchen_wh ?? 0);
  const sub2 = Number(detail?.submetering_breakdown.sub2_laundry_wh ?? 0);
  const sub3 = Number(detail?.submetering_breakdown.sub3_hvac_water_wh ?? 0);
  const subTotal = Math.max(1, sub1 + sub2 + sub3);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="relative flex h-full w-full max-w-2xl flex-col border-l border-borderStrong bg-canvas shadow-drawer"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-border bg-panel px-6 py-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-signal-rose" />
              <h2 className="font-mono text-base font-semibold text-ink">{timestamp}</h2>
              <button
                onClick={handleCopy}
                title="Copy timestamp"
                className="rounded-md border border-border bg-canvas p-1 text-ink-muted transition hover:text-ink"
              >
                {copied ? <Check className="h-3 w-3 text-signal-emerald" /> : <Copy className="h-3 w-3" />}
              </button>
              {detail && <ConsensusBadge count={detail.num_models_flagged} />}
              {detail && <ReviewStatusBadge status={detail.review_status} />}
            </div>
            <p className="text-xs text-ink-secondary">
              {detail?.consensus_level ?? 'Loading forensic context...'}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {onNavigateAnomaly && orderedTimestamps.length > 0 && (
              <div className="mr-1 inline-flex items-center rounded-lg border border-border bg-canvas">
                <button
                  disabled={!prevTs}
                  onClick={() => prevTs && onNavigateAnomaly(prevTs)}
                  title="Previous event"
                  className="p-1.5 text-ink-muted transition hover:text-ink disabled:opacity-30"
                >
                  <ChevronUp className="h-4 w-4" />
                </button>
                <div className="h-4 w-px bg-border" />
                <button
                  disabled={!nextTs}
                  onClick={() => nextTs && onNavigateAnomaly(nextTs)}
                  title="Next event"
                  className="p-1.5 text-ink-muted transition hover:text-ink disabled:opacity-30"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>
            )}

            <button
              onClick={onClose}
              className="rounded-lg border border-border bg-canvas p-1.5 text-ink-muted transition hover:border-borderStrong hover:text-ink"
              aria-label="Close inspector"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {loading || !detail ? (
            <div className="flex flex-col items-center justify-center py-24">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-border border-t-signal-cyan" />
              <div className="mt-3 font-mono text-xs uppercase tracking-wider text-ink-muted">
                Loading event analysis...
              </div>
            </div>
          ) : (
            <>
              {/* Plain-English Diagnostic */}
              <div className="rounded-2xl border border-border border-l-2 border-l-signal-cyan bg-panel p-5 shadow-card">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-signal-cyan">
                  Automated Forensic Summary
                </div>
                <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                  {detail.human_readable_diagnostic}
                </p>
              </div>

              {/* 4 Context Metrics */}
              <div className="grid grid-cols-2 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-panel shadow-card sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                <div className="p-4">
                  <div className="text-[11px] text-ink-muted">Actual Load</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-signal-cyan tabular-nums">
                    {detail.actual_power_kw.toFixed(2)} kW
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-ink-muted">Typical Median</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-signal-emerald tabular-nums">
                    {median.toFixed(2)} kW
                  </div>
                  <div className="font-mono text-[10px] text-ink-muted">{ratio}× normal</div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-ink-muted">Percentile / Z</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-signal-amber tabular-nums">
                    {Number(ctx.contextual_percentile ?? 0).toFixed(1)}%
                  </div>
                  <div className="font-mono text-[10px] text-ink-muted">
                    z = {Number(ctx.contextual_z_score ?? 0).toFixed(2)}σ
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-ink-muted">Cohort Size</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums">
                    {Number(ctx.context_cohort_size ?? 0).toLocaleString()}
                  </div>
                  <div className="font-mono text-[10px] text-ink-muted">historical peers</div>
                </div>
              </div>

              {/* Top Feature Drivers */}
              <div className="rounded-2xl border border-border bg-panel p-5 shadow-card">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-ink">Top Feature Drivers (SHAP)</h3>
                  <span className="text-[11px] text-ink-muted">
                    Amber = risk push · Emerald = normal
                  </span>
                </div>
                <EChart option={shapOption} className="mt-3 h-48 w-full" />
              </div>

              {/* Surrounding 12 Hours */}
              {miniWaveOption && (
                <div className="rounded-2xl border border-border bg-panel p-5 shadow-card">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink">Surrounding 12-Hour Waveform</h3>
                    <span className="font-mono text-[10px] text-ink-muted">15m cadence</span>
                  </div>
                  <EChart option={miniWaveOption} className="mt-3 h-44 w-full" />
                </div>
              )}

              {/* Detectors & Sub-Circuits */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-border bg-panel p-4 shadow-card">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    Detector Votes & Scores
                  </h3>
                  <div className="mt-3 space-y-2.5 text-xs">
                    {[
                      {
                        label: 'Statistical Baseline',
                        flagKey: 'Statistical_Baseline',
                        scoreKey: 'Statistical_Baseline_Score',
                      },
                      {
                        label: 'Isolation Forest',
                        flagKey: 'Isolation_Forest',
                        scoreKey: 'Isolation_Forest_Score',
                      },
                      {
                        label: 'LSTM Predictor',
                        flagKey: 'LSTM_Prediction',
                        scoreKey: 'LSTM_Prediction_Score',
                      },
                      {
                        label: 'LSTM Autoencoder',
                        flagKey: 'LSTM_Autoencoder',
                        scoreKey: 'LSTM_Autoencoder_Score',
                      },
                    ].map((m) => {
                      const flagged = Boolean(detail.model_flags[m.flagKey]);
                      const rawScore = detail.model_scores?.[m.scoreKey];
                      return (
                        <div key={m.flagKey} className="flex items-center justify-between gap-2">
                          <span className="text-ink-secondary">{m.label}</span>
                          <div className="flex items-center gap-2 font-mono tabular-nums">
                            {rawScore != null && (
                              <span className="text-[11px] text-ink-muted">
                                {Number(rawScore).toFixed(2)}
                              </span>
                            )}
                            <span
                              className={
                                flagged
                                  ? 'rounded bg-signal-rose/12 px-1.5 py-0.5 text-[11px] font-semibold text-signal-rose'
                                  : 'rounded bg-signal-emerald/12 px-1.5 py-0.5 text-[11px] text-signal-emerald'
                              }
                            >
                              {flagged ? 'Flagged' : 'Normal'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl border border-border bg-panel p-4 shadow-card">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    Sub-Metering Breakdown
                  </h3>
                  <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-elevated">
                    <div
                      className="bg-signal-amber"
                      style={{ width: `${(sub1 / subTotal) * 100}%` }}
                    />
                    <div
                      className="bg-signal-cyan"
                      style={{ width: `${(sub2 / subTotal) * 100}%` }}
                    />
                    <div
                      className="bg-signal-blue"
                      style={{ width: `${(sub3 / subTotal) * 100}%` }}
                    />
                  </div>
                  <div className="mt-3 space-y-2 text-xs tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-ink-secondary">
                        <span className="h-2 w-2 rounded-full bg-signal-amber" /> Kitchen
                      </span>
                      <span className="font-mono font-medium text-ink">{sub1.toFixed(1)} Wh</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-ink-secondary">
                        <span className="h-2 w-2 rounded-full bg-signal-cyan" /> Laundry
                      </span>
                      <span className="font-mono font-medium text-ink">{sub2.toFixed(1)} Wh</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-ink-secondary">
                        <span className="h-2 w-2 rounded-full bg-signal-blue" /> Water / HVAC
                      </span>
                      <span className="font-mono font-medium text-ink">{sub3.toFixed(1)} Wh</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Operator Review */}
              <div className="rounded-2xl border border-border bg-panel p-5 shadow-card">
                <h3 className="text-sm font-semibold text-ink">Operator Review & Notes</h3>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(
                    [
                      { value: 'unreviewed', label: 'Unreviewed' },
                      { value: 'confirmed_normal', label: 'Normal activity' },
                      { value: 'flagged_fault', label: 'Flagged fault' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setStatus(opt.value)}
                      className={
                        status === opt.value
                          ? 'rounded-xl border border-signal-cyan/50 bg-signal-cyan/15 px-3 py-1.5 text-xs font-semibold text-signal-cyan'
                          : 'rounded-xl border border-border bg-canvas px-3 py-1.5 text-xs text-ink-secondary transition hover:border-borderStrong hover:text-ink'
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="Optional forensic note (e.g., oven + dryer running simultaneously)..."
                  className="mt-3 w-full rounded-xl border border-border bg-canvas p-3 text-sm text-ink placeholder-ink-muted focus:border-signal-cyan focus:outline-none"
                />

                <div className="mt-3 flex items-center justify-between">
                  <div className="text-xs text-signal-emerald">
                    {savedToast && (
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Check className="h-3.5 w-3.5" /> Review saved
                      </span>
                    )}
                  </div>
                  <button
                    disabled={saving}
                    onClick={handleSave}
                    className="rounded-xl bg-signal-cyan px-4 py-2 text-xs font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save Review'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
