import { useEffect, useMemo, useState } from 'react';
import { Cpu, Layers, ShieldCheck, Sparkles } from 'lucide-react';
import type * as echarts from 'echarts';
import { getModelMetrics } from '../api/client';
import type { ModelMetricsResponse } from '../types/api';
import { getChartPalette, type ThemeMode } from '../theme';
import { EChart } from './EChart';

interface ModelLabProps {
  theme: ThemeMode;
}

function getFeatureFamily(name: string): { label: string; group: 'sub' | 'temporal' | 'power' | 'calendar' } {
  if (name.startsWith('Sub_metering')) return { label: 'Sub-circuit', group: 'sub' };
  if (
    name.includes('lag') ||
    name.includes('rolling') ||
    name.includes('consumption_change')
  ) {
    return { label: 'Temporal Dynamics', group: 'temporal' };
  }
  if (name === 'hour' || name === 'day_of_week' || name === 'is_weekend' || name === 'month') {
    return { label: 'Calendar Context', group: 'calendar' };
  }
  return { label: 'Electrical State', group: 'power' };
}

export function ModelLab({ theme }: ModelLabProps) {
  const [metrics, setMetrics] = useState<ModelMetricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const palette = useMemo(() => getChartPalette(theme), [theme]);

  useEffect(() => {
    let cancelled = false;
    getModelMetrics()
      .then((res) => {
        if (!cancelled) setMetrics(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const globalShapOption = useMemo<echarts.EChartsOption>(() => {
    const ranking = (metrics?.global_shap_ranking ?? []).slice(0, 12);
    const groupColor = {
      sub: palette.cyan,
      temporal: palette.blue,
      power: palette.amber,
      calendar: palette.emerald,
    };

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'none' },
        backgroundColor: palette.tooltipBg,
        borderColor: palette.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: palette.tooltipText, fontSize: 12 },
        formatter: (p: unknown) => {
          const arr = Array.isArray(p) ? p : [p];
          const first = arr[0] as { name?: string; value?: number; data?: { groupLabel?: string } };
          return `<div><b>${first?.name ?? ''}</b></div>
            <div style="font-size:11px;opacity:0.8">${first?.data?.groupLabel ?? ''}</div>
            <div style="margin-top:4px;font-family:JetBrains Mono,monospace">Mean |SHAP|: <b>${Number(first?.value ?? 0).toFixed(4)}</b></div>`;
        },
      },
      grid: { left: 158, right: 54, top: 8, bottom: 24 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.textMuted, fontSize: 11 },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: ranking.map((r) => r.feature.replace(/_/g, ' ')),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: palette.textPrimary, fontSize: 11.5 },
      },
      series: [
        {
          name: 'Mean |SHAP|',
          type: 'bar',
          barWidth: '54%',
          data: ranking.map((r) => {
            const fam = getFeatureFamily(r.feature);
            return {
              value: Number(r.mean_abs_shap_attribution.toFixed(4)),
              groupLabel: fam.label,
              itemStyle: {
                color: groupColor[fam.group],
                borderRadius: [0, 5, 5, 0],
              },
            };
          }),
          label: {
            show: true,
            position: 'right',
            color: palette.textSecondary,
            fontSize: 11,
            fontFamily: 'JetBrains Mono, monospace',
            formatter: (p: unknown) => Number((p as { value?: number }).value ?? 0).toFixed(3),
          },
        },
      ],
    };
  }, [metrics, palette]);

  if (loading || !metrics) {
    return (
      <div className="py-20 text-center font-mono text-xs uppercase tracking-wider text-ink-muted">
        Loading model diagnostics...
      </div>
    );
  }

  const allModels = [
    ...metrics.classical_comparison.map((c) => ({
      name: c.method,
      family: 'Classical',
      flagged: c.flagged_rows,
      pct: c.flagged_percent,
      color: c.method.toLowerCase().includes('stat') ? 'emerald' : 'amber',
    })),
    ...metrics.deep_learning_comparison.map((d) => ({
      name: d.model,
      family: 'Deep Learning',
      flagged: d.flagged_rows,
      pct: d.flagged_percent,
      color: d.model.toLowerCase().includes('auto') ? 'blue' : 'cyan',
    })),
  ];

  const maxFlagged = Math.max(1, ...allModels.map((m) => m.flagged));

  return (
    <div className="space-y-7">
      <div className="border-b border-border pb-5">
        <div className="inline-flex items-center gap-2 rounded-full border border-signal-blue/25 bg-signal-blue/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-signal-blue">
          <Cpu className="h-3 w-3" />
          Ensemble Diagnostics & TreeSHAP
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Models & Feature Importance
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Detection rates, test-partition error metrics, leakage-safe calibration thresholds, and global SHAP attributions.
        </p>
      </div>

      {/* 4 Model Architecture Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {allModels.map((m) => {
          const barClass = {
            cyan: 'bg-signal-cyan',
            blue: 'bg-signal-blue',
            amber: 'bg-signal-amber',
            emerald: 'bg-signal-emerald',
          }[m.color];
          const badgeClass = {
            cyan: 'border-signal-cyan/30 bg-signal-cyan/10 text-signal-cyan',
            blue: 'border-signal-blue/30 bg-signal-blue/10 text-signal-blue',
            amber: 'border-signal-amber/30 bg-signal-amber/10 text-signal-amber',
            emerald: 'border-signal-emerald/30 bg-signal-emerald/10 text-signal-emerald',
          }[m.color];

          return (
            <div
              key={m.name}
              className="rounded-2xl border border-border bg-panel p-5 shadow-card transition hover:border-borderStrong"
            >
              <div className="flex items-center justify-between">
                <span className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium ${badgeClass}`}>
                  {m.family}
                </span>
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  {m.pct.toFixed(2)}%
                </span>
              </div>
              <div className="mt-3 text-sm font-semibold text-ink">{m.name}</div>
              <div className="mt-3 flex items-baseline justify-between tabular-nums">
                <span className="font-mono text-2xl font-semibold text-ink">{m.flagged}</span>
                <span className="text-xs text-ink-muted">intervals flagged</span>
              </div>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                <div
                  className={`h-full rounded-full ${barClass}`}
                  style={{ width: `${Math.max(8, (m.flagged / maxFlagged) * 100)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Accuracy + Calibration Specs */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-panel p-6 shadow-card">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-signal-blue" />
            <h2 className="text-sm font-semibold text-ink">Deep Learning Forecast & Reconstruction</h2>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Test-set prediction and reconstruction error in kilowatts
          </p>
          <table className="mt-5 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <th className="pb-2.5">Model</th>
                <th className="pb-2.5 text-right">MAE (kW)</th>
                <th className="pb-2.5 text-right">RMSE (kW)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono text-xs tabular-nums">
              {metrics.evaluation_metrics.map((row) => (
                <tr key={row.model}>
                  <td className="py-3.5 font-sans text-sm font-medium text-ink">
                    {row.model}
                    <div className="font-sans text-[11px] font-normal text-ink-muted">
                      {row.metric_scope}
                    </div>
                  </td>
                  <td className="py-3.5 text-right font-semibold text-signal-cyan">
                    {row.MAE_kW.toFixed(4)}
                  </td>
                  <td className="py-3.5 text-right text-ink-secondary">
                    {row.RMSE_kW.toFixed(4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl border border-border bg-panel p-6 shadow-card">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-signal-emerald" />
            <h2 className="text-sm font-semibold text-ink">Leakage-Safe Calibration Thresholds</h2>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Calibrated strictly on the training partition before test evaluation
          </p>
          <div className="mt-5 divide-y divide-border text-xs tabular-nums">
            <div className="flex items-center justify-between py-3">
              <span className="text-ink-secondary">Sequence window</span>
              <span className="rounded-md bg-elevated px-2 py-0.5 font-mono font-medium text-ink">
                {String(metrics.metadata.window_minutes ?? 60)} min ({String(metrics.metadata.window_15min_steps ?? 4)} steps)
              </span>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-ink-secondary">Threshold quantile</span>
              <span className="rounded-md bg-elevated px-2 py-0.5 font-mono font-medium text-signal-emerald">
                {Number(metrics.metadata.threshold_quantile ?? 0.99) * 100}th percentile
              </span>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-ink-secondary">Statistical baseline cutoff</span>
              <span className="rounded-md bg-elevated px-2 py-0.5 font-mono font-medium text-signal-amber">
                {metrics.thresholds.statistical_baseline_kw != null
                  ? `${Number(metrics.thresholds.statistical_baseline_kw).toFixed(4)} kW`
                  : '3.2496 kW'}
              </span>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-ink-secondary">LSTM prediction cutoff (scaled)</span>
              <span className="rounded-md bg-elevated px-2 py-0.5 font-mono font-medium text-signal-cyan">
                {Number(
                  metrics.thresholds.lstm_prediction_scaled ??
                    metrics.thresholds.prediction_threshold_scaled ??
                    0
                ).toFixed(4)}
              </span>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-ink-secondary">LSTM autoencoder MSE cutoff</span>
              <span className="rounded-md bg-elevated px-2 py-0.5 font-mono font-medium text-signal-blue">
                {Number(metrics.thresholds.lstm_autoencoder_mse ?? 9.7448e-6).toExponential(3)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Global SHAP Feature Importance */}
      <div className="rounded-2xl border border-border bg-panel p-6 shadow-card">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-signal-cyan" />
              <h2 className="text-sm font-semibold text-ink">Global Feature Importance (TreeSHAP)</h2>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              Top 12 engineered features ranked by mean absolute attribution across flagged anomaly events
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-signal-cyan" /> Sub-circuit
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-signal-blue" /> Temporal
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-signal-amber" /> Electrical
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-signal-emerald" /> Calendar
            </span>
          </div>
        </div>
        <EChart option={globalShapOption} className="mt-4 h-[390px] w-full" />
      </div>
    </div>
  );
}
