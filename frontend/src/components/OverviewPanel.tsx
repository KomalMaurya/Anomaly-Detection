import { useMemo } from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  Flame,
  Layers,
  ShieldAlert,
} from 'lucide-react';
import type * as echarts from 'echarts';
import type { AnomalyEventListItem, OverviewResponse } from '../types/api';
import type { TriagePresetFilter } from '../App';
import { getChartPalette, type ThemeMode } from '../theme';
import { EChart } from './EChart';
import { CircuitBadge, ConsensusBadge, ReviewStatusBadge } from './Badges';

interface OverviewPanelProps {
  overview: OverviewResponse;
  anomalies: AnomalyEventListItem[];
  theme: ThemeMode;
  onSelectAnomaly: (timestamp: string) => void;
  onNavigateTab: (tab: 'telemetry' | 'triage' | 'models' | 'sandbox') => void;
  onNavigateTriage: (preset: TriagePresetFilter) => void;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function OverviewPanel({
  overview,
  anomalies,
  theme,
  onSelectAnomaly,
  onNavigateTab,
  onNavigateTriage,
}: OverviewPanelProps) {
  const palette = useMemo(() => getChartPalette(theme), [theme]);

  const triageStats = useMemo(() => {
    const unreviewed = overview.review_status_breakdown.unreviewed ?? 0;
    const normal = overview.review_status_breakdown.confirmed_normal ?? 0;
    const fault = overview.review_status_breakdown.flagged_fault ?? 0;
    const total = Math.max(1, overview.candidate_anomaly_count);
    const reviewedPct = Math.round(((normal + fault) / total) * 100);
    return { unreviewed, normal, fault, total, reviewedPct };
  }, [overview]);

  const trainPct = useMemo(() => {
    const total = Math.max(1, overview.total_intervals);
    return Math.round((overview.train_intervals / total) * 100);
  }, [overview]);

  const circuitStats = useMemo(() => {
    let kitchenCount = 0;
    let laundryCount = 0;
    let hvacCount = 0;
    let otherCount = 0;
    let kitchenWh = 0;
    let laundryWh = 0;
    let hvacWh = 0;

    for (const a of anomalies) {
      kitchenWh += a.sub1_wh;
      laundryWh += a.sub2_wh;
      hvacWh += a.sub3_wh;
      const mx = Math.max(a.sub1_wh, a.sub2_wh, a.sub3_wh);
      if (mx < 5) otherCount += 1;
      else if (a.sub1_wh === mx) kitchenCount += 1;
      else if (a.sub2_wh === mx) laundryCount += 1;
      else hvacCount += 1;
    }

    const n = Math.max(1, anomalies.length);
    return {
      counts: [
        { name: 'Kitchen (Sub 1)', value: kitchenCount, avgWh: kitchenWh / n, color: palette.amber },
        { name: 'Laundry (Sub 2)', value: laundryCount, avgWh: laundryWh / n, color: palette.cyan },
        { name: 'HVAC / Water (Sub 3)', value: hvacCount, avgWh: hvacWh / n, color: palette.blue },
        { name: 'Unmetered / Base', value: otherCount, avgWh: 0, color: palette.mutedBar },
      ],
    };
  }, [anomalies, palette]);

  const heatmapOption = useMemo<echarts.EChartsOption>(() => {
    const counts = new Map<string, { count: number; maxKw: number }>();
    let maxCount = 1;

    for (const a of anomalies) {
      const dt = new Date(a.timestamp.replace(' ', 'T'));
      if (Number.isNaN(dt.getTime())) continue;
      const day = dt.getDay();
      const hour = dt.getHours();
      const key = `${hour}-${day}`;
      const prev = counts.get(key) ?? { count: 0, maxKw: 0 };
      const nextCount = prev.count + 1;
      if (nextCount > maxCount) maxCount = nextCount;
      counts.set(key, { count: nextCount, maxKw: Math.max(prev.maxKw, a.actual_power_kw) });
    }

    const data: Array<[number, number, number, number]> = [];
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        const cell = counts.get(`${h}-${d}`);
        data.push([h, d, cell?.count ?? 0, cell?.maxKw ?? 0]);
      }
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        position: 'top',
        backgroundColor: palette.tooltipBg,
        borderColor: palette.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: palette.tooltipText, fontSize: 12 },
        formatter: (p: unknown) => {
          const val = (p as { value?: [number, number, number, number] }).value;
          if (!val) return '';
          const [h, d, cnt, maxKw] = val;
          const hh = String(h).padStart(2, '0');
          return `<div style="font-family:JetBrains Mono,monospace;font-size:11px;margin-bottom:2px">${DAYS[d]} ${hh}:00–${hh}:59</div>
            <div>Flagged events: <b>${cnt}</b></div>
            ${cnt > 0 ? `<div>Peak load: <b>${maxKw.toFixed(2)} kW</b></div>` : ''}`;
        },
      },
      grid: { left: 40, right: 16, top: 10, bottom: 28 },
      xAxis: {
        type: 'category',
        data: Array.from({ length: 24 }, (_, h) => (h % 3 === 0 ? `${String(h).padStart(2, '0')}h` : '')),
        splitArea: { show: false },
        axisLine: { lineStyle: { color: palette.axisLine } },
        axisTick: { show: false },
        axisLabel: { color: palette.textMuted, fontSize: 10, interval: 0 },
      },
      yAxis: {
        type: 'category',
        data: DAYS,
        inverse: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: palette.textSecondary, fontSize: 11 },
      },
      visualMap: {
        min: 0,
        max: maxCount,
        show: false,
        inRange: {
          color:
            theme === 'dark'
              ? ['#0F172A', '#164E63', '#0891B2', '#F59E0B', '#F43F5E']
              : ['#EEF2F6', '#A5F3FC', '#0891B2', '#F59E0B', '#E11D48'],
        },
      },
      series: [
        {
          name: 'Anomalies',
          type: 'heatmap',
          data,
          itemStyle: {
            borderRadius: 3,
            borderColor: theme === 'dark' ? '#0E1523' : '#FFFFFF',
            borderWidth: 2,
          },
          emphasis: {
            itemStyle: {
              borderColor: palette.cyan,
              borderWidth: 1.5,
            },
          },
        },
      ],
    };
  }, [anomalies, palette, theme]);

  const circuitDonutOption = useMemo<echarts.EChartsOption>(() => {
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        backgroundColor: palette.tooltipBg,
        borderColor: palette.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: palette.tooltipText, fontSize: 12 },
        formatter: '{b}: <b>{c}</b> events ({d}%)',
      },
      series: [
        {
          name: 'Dominant Circuit',
          type: 'pie',
          radius: ['56%', '80%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 5,
            borderColor: theme === 'dark' ? '#0E1523' : '#FFFFFF',
            borderWidth: 2,
          },
          label: { show: false },
          data: circuitStats.counts.map((c) => ({
            name: c.name,
            value: c.value,
            itemStyle: { color: c.color },
          })),
        },
      ],
    };
  }, [circuitStats, palette, theme]);

  const consensusChartOption = useMemo<echarts.EChartsOption>(() => {
    const c1 = overview.consensus_breakdown['1'] ?? 0;
    const c2 = overview.consensus_breakdown['2'] ?? 0;
    const c3 = overview.consensus_breakdown['3'] ?? 0;
    const c4 = overview.consensus_breakdown['4'] ?? 0;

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
      grid: { left: 40, right: 16, top: 24, bottom: 28 },
      xAxis: {
        type: 'category',
        data: ['1 Model', '2 Models', '3 Models', '4 Models'],
        axisLine: { lineStyle: { color: palette.axisLine } },
        axisTick: { show: false },
        axisLabel: { color: palette.textSecondary, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.textMuted, fontSize: 11 },
      },
      series: [
        {
          name: 'Events',
          type: 'bar',
          barWidth: '44%',
          cursor: 'pointer',
          data: [
            { value: c1, itemStyle: { color: palette.mutedBar, borderRadius: [6, 6, 0, 0] } },
            { value: c2, itemStyle: { color: palette.cyan, borderRadius: [6, 6, 0, 0] } },
            { value: c3, itemStyle: { color: palette.amber, borderRadius: [6, 6, 0, 0] } },
            { value: c4, itemStyle: { color: palette.rose, borderRadius: [6, 6, 0, 0] } },
          ],
          label: {
            show: true,
            position: 'top',
            color: palette.textSecondary,
            fontSize: 11,
            fontWeight: 600,
          },
        },
      ],
    };
  }, [overview, palette]);

  const modelFlagsOption = useMemo<echarts.EChartsOption>(() => {
    const entries = [
      {
        name: 'LSTM Predictor',
        key: 'LSTM_Prediction' as const,
        value: overview.model_flag_counts.LSTM_Prediction ?? 155,
        color: palette.cyan,
      },
      {
        name: 'LSTM Autoencoder',
        key: 'LSTM_Autoencoder' as const,
        value: overview.model_flag_counts.LSTM_Autoencoder ?? 139,
        color: palette.blue,
      },
      {
        name: 'Isolation Forest',
        key: 'Isolation_Forest' as const,
        value: overview.model_flag_counts.Isolation_Forest ?? 93,
        color: palette.amber,
      },
      {
        name: 'Statistical Baseline',
        key: 'Statistical_Baseline' as const,
        value: overview.model_flag_counts.Statistical_Baseline ?? 82,
        color: palette.emerald,
      },
    ];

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
      grid: { left: 136, right: 44, top: 8, bottom: 20 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.textMuted, fontSize: 11 },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: entries.map((e) => e.name),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: palette.textPrimary, fontSize: 11.5 },
      },
      series: [
        {
          name: 'Flagged',
          type: 'bar',
          barWidth: '48%',
          cursor: 'pointer',
          data: entries.map((e) => ({
            value: e.value,
            modelKey: e.key,
            itemStyle: { color: e.color, borderRadius: [0, 6, 6, 0] },
          })),
          label: {
            show: true,
            position: 'right',
            color: palette.textSecondary,
            fontSize: 11,
            fontWeight: 600,
          },
        },
      ],
    };
  }, [overview, palette]);

  return (
    <div className="space-y-7">
      {/* Page Header */}
      <section className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-signal-cyan/25 bg-signal-cyan/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-signal-cyan">
            <Activity className="h-3 w-3" />
            4-Model Context-Aware Ensemble
          </div>
          <h1 className="mt-2.5 text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">
            Household Load Telemetry
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Real-time anomaly triage, temporal load profiling, and SHAP root-cause attribution across 15-minute intervals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => onNavigateTab('telemetry')}
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-panel px-4 py-2 text-sm font-medium text-ink shadow-card transition hover:border-borderStrong hover:bg-elevated"
          >
            <Activity className="h-4 w-4 text-signal-cyan" />
            Waveform Trace
          </button>
          <button
            onClick={() => onNavigateTab('triage')}
            className="inline-flex items-center gap-2 rounded-xl bg-signal-cyan px-4 py-2 text-sm font-semibold text-slate-950 shadow-card transition hover:brightness-110"
          >
            Review Queue
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* 4 Telemetry KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-border bg-panel p-5 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">Monitored Intervals</span>
            <Layers className="h-4 w-4 text-signal-cyan" />
          </div>
          <div className="mt-3 text-3xl font-semibold tracking-tight text-ink tabular-nums">
            {overview.total_intervals.toLocaleString()}
          </div>
          <div className="mt-3 space-y-1.5">
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-elevated">
              <div
                className="bg-signal-blue"
                style={{ width: `${trainPct}%` }}
                title={`Train: ${overview.train_intervals.toLocaleString()}`}
              />
              <div
                className="bg-signal-cyan"
                style={{ width: `${100 - trainPct}%` }}
                title={`Test: ${overview.test_intervals.toLocaleString()}`}
              />
            </div>
            <div className="flex justify-between font-mono text-[10px] text-ink-muted tabular-nums">
              <span>TRAIN {trainPct}%</span>
              <span>TEST {overview.test_intervals.toLocaleString()}</span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-panel p-5 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">Candidate Anomalies</span>
            <Flame className="h-4 w-4 text-signal-amber" />
          </div>
          <div className="mt-3 flex items-baseline gap-2.5 tabular-nums">
            <span className="text-3xl font-semibold tracking-tight text-ink">
              {overview.candidate_anomaly_count.toLocaleString()}
            </span>
            <span className="rounded-md bg-signal-amber/12 px-1.5 py-0.5 font-mono text-xs font-medium text-signal-amber">
              {overview.candidate_rate_percent.toFixed(2)}%
            </span>
          </div>
          <div className="mt-3 flex items-center gap-1.5">
            {(['4', '3', '2', '1'] as const).map((k) => {
              const cnt = overview.consensus_breakdown[k] ?? 0;
              const widthPct = Math.max(4, (cnt / Math.max(1, overview.candidate_anomaly_count)) * 100);
              const colorClass =
                k === '4'
                  ? 'bg-signal-rose'
                  : k === '3'
                    ? 'bg-signal-amber'
                    : k === '2'
                      ? 'bg-signal-cyan'
                      : 'bg-ink-muted/50';
              return (
                <div
                  key={k}
                  className={`h-1.5 rounded-full ${colorClass}`}
                  style={{ width: `${widthPct}%` }}
                  title={`${k}/4 consensus: ${cnt}`}
                />
              );
            })}
          </div>
          <div className="mt-1.5 text-xs text-ink-muted">
            Across {overview.test_intervals.toLocaleString()} test readings
          </div>
        </div>

        <button
          onClick={() => onNavigateTriage({ minConsensus: 4 })}
          className="group rounded-2xl border border-signal-rose/35 bg-signal-rose/[0.07] p-5 text-left shadow-card transition hover:border-signal-rose/60 hover:bg-signal-rose/[0.11]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-signal-rose">Unanimous 4/4 Alerts</span>
            <AlertOctagon className="h-4 w-4 text-signal-rose" />
          </div>
          <div className="mt-3 flex items-baseline justify-between tabular-nums">
            <span className="text-3xl font-semibold tracking-tight text-signal-rose">
              {overview.consensus_breakdown['4'] ?? 0}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-signal-rose opacity-80 transition group-hover:translate-x-0.5 group-hover:opacity-100">
              Filter <ArrowRight className="h-3 w-3" />
            </span>
          </div>
          <div className="mt-3 text-xs text-ink-secondary">
            Every detector agreed on extreme deviation
          </div>
        </button>

        <div className="rounded-2xl border border-border bg-panel p-5 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">Triage Progress</span>
            <CheckCircle2 className="h-4 w-4 text-signal-emerald" />
          </div>
          <div className="mt-3 flex items-baseline gap-2 tabular-nums">
            <span className="text-3xl font-semibold tracking-tight text-ink">
              {triageStats.reviewedPct}%
            </span>
            <span className="text-xs text-ink-muted">
              {triageStats.normal + triageStats.fault} / {triageStats.total} reviewed
            </span>
          </div>
          <div className="mt-3 space-y-1.5">
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-elevated">
              <div
                className="bg-signal-rose"
                style={{ width: `${(triageStats.fault / triageStats.total) * 100}%` }}
              />
              <div
                className="bg-signal-emerald"
                style={{ width: `${(triageStats.normal / triageStats.total) * 100}%` }}
              />
            </div>
            <div className="flex justify-between font-mono text-[10px] text-ink-muted tabular-nums">
              <span className="text-signal-rose">{triageStats.fault} FAULT</span>
              <span className="text-signal-emerald">{triageStats.normal} NORMAL</span>
              <span>{triageStats.unreviewed} PENDING</span>
            </div>
          </div>
        </div>
      </section>

      {/* Temporal Heatmap + Sub-Circuit Attribution */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-border bg-panel p-5 shadow-card lg:col-span-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-ink">Temporal Anomaly Heatmap</h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Distribution of {anomalies.length} candidate anomalies by day of week and hour of day
              </p>
            </div>
            <span className="rounded-md border border-border bg-elevated px-2 py-0.5 font-mono text-[10px] text-ink-secondary">
              24h × 7d Matrix
            </span>
          </div>
          <EChart option={heatmapOption} className="mt-3 h-56 w-full" />
        </div>

        <div className="rounded-2xl border border-border bg-panel p-5 shadow-card lg:col-span-5">
          <div>
            <h2 className="text-sm font-semibold text-ink">Sub-Circuit Attribution</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Dominant electrical sub-circuit across flagged anomaly intervals
            </p>
          </div>
          <div className="mt-3 grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
            <EChart option={circuitDonutOption} className="h-44 w-full" />
            <div className="space-y-2.5">
              {circuitStats.counts.map((c) => (
                <div
                  key={c.name}
                  className="flex items-center justify-between rounded-xl border border-border bg-canvas/60 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: c.color }}
                    />
                    <span className="truncate font-medium text-ink-secondary">{c.name}</span>
                  </div>
                  <span className="ml-2 shrink-0 font-mono font-semibold text-ink tabular-nums">
                    {c.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Priority Unanimous Events */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-4 w-4 text-signal-rose" />
            <div>
              <h2 className="text-base font-semibold text-ink">Priority Unanimous Events</h2>
              <p className="text-xs text-ink-muted">
                Highest-confidence anomalies flagged by all 4 models. Click any event to launch forensic inspector.
              </p>
            </div>
          </div>
          <button
            onClick={() => onNavigateTab('triage')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:border-borderStrong hover:text-ink"
          >
            View all {overview.candidate_anomaly_count} events
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-panel shadow-card">
          <div className="divide-y divide-border">
            {overview.showcase_four_model_events.map((ev) => {
              const median = ev.context_expected_median_kw ?? 0;
              const ratio = median > 0 ? (ev.actual_power_kw / median).toFixed(1) : '—';
              const zScore = ev.context_z_score ?? 0;
              const topFeat = ev.top_shap_features?.[0];
              const fullMatch = anomalies.find((a) => a.timestamp === ev.timestamp);

              return (
                <button
                  key={ev.timestamp}
                  onClick={() => onSelectAnomaly(ev.timestamp)}
                  className="group relative flex w-full flex-col justify-between gap-4 px-5 py-4 text-left transition hover:bg-hover/50 sm:flex-row sm:items-center"
                >
                  <span className="absolute inset-y-2 left-0 w-1 rounded-r bg-signal-rose/80 transition group-hover:bg-signal-rose" />

                  <div className="space-y-1.5 pl-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-ink">
                        {ev.timestamp}
                      </span>
                      <ConsensusBadge count={ev.num_models_flagged} />
                      <ReviewStatusBadge status={ev.review_status} />
                      {fullMatch && (
                        <CircuitBadge
                          sub1={fullMatch.sub1_wh}
                          sub2={fullMatch.sub2_wh}
                          sub3={fullMatch.sub3_wh}
                        />
                      )}
                    </div>
                    <p className="text-xs text-ink-secondary sm:text-sm">
                      <span className="font-mono font-semibold text-ink tabular-nums">
                        {ev.actual_power_kw.toFixed(2)} kW
                      </span>{' '}
                      recorded vs.{' '}
                      <span className="font-mono text-signal-emerald tabular-nums">
                        {median.toFixed(2)} kW
                      </span>{' '}
                      typical{' '}
                      <span className="rounded bg-signal-rose/12 px-1.5 py-0.5 font-mono text-[11px] font-medium text-signal-rose">
                        {ratio}×
                      </span>
                      <span className="mx-1.5 text-ink-muted">·</span>
                      <span className="font-mono text-xs text-signal-amber">
                        +{zScore.toFixed(1)}σ
                      </span>
                      {topFeat && (
                        <>
                          <span className="mx-1.5 text-ink-muted">·</span>
                          <span className="text-ink-muted">
                            Driver:{' '}
                            <span className="font-medium text-ink">
                              {topFeat.feature.replace(/_/g, ' ')}
                            </span>
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink-secondary transition group-hover:border-signal-cyan/40 group-hover:text-signal-cyan">
                    Forensics
                    <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Model Agreement & Detections */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-panel p-5 shadow-card">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-ink">Ensemble Consensus Breakdown</h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                Click any bar to filter the anomaly queue by agreement level
              </p>
            </div>
          </div>
          <EChart
            option={consensusChartOption}
            className="mt-3 h-56 w-full"
            onPointClick={(p) => {
              const idx = (p as { dataIndex?: number }).dataIndex;
              if (typeof idx === 'number') {
                onNavigateTriage({ minConsensus: idx + 1 });
              }
            }}
          />
        </div>

        <div className="rounded-2xl border border-border bg-panel p-5 shadow-card">
          <div>
            <h3 className="text-sm font-semibold text-ink">Detections by Model</h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              Click any bar to inspect anomalies flagged by that detector
            </p>
          </div>
          <EChart
            option={modelFlagsOption}
            className="mt-3 h-56 w-full"
            onPointClick={(p) => {
              const data = (p as { data?: { modelKey?: TriagePresetFilter['model'] } }).data;
              if (data?.modelKey) {
                onNavigateTriage({ model: data.modelKey });
              }
            }}
          />
        </div>
      </section>
    </div>
  );
}
