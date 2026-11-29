import { useEffect, useMemo, useState } from 'react';
import { Activity, Eye, EyeOff, SlidersHorizontal, Zap } from 'lucide-react';
import type * as echarts from 'echarts';
import { getTelemetry } from '../api/client';
import type { AnomalyEventListItem, TelemetryPoint } from '../types/api';
import { getChartPalette, type ThemeMode } from '../theme';
import { EChart } from './EChart';
import { ConsensusBadge } from './Badges';

interface TelemetryExplorerProps {
  anomalies: AnomalyEventListItem[];
  theme: ThemeMode;
  onSelectAnomaly: (timestamp: string) => void;
}

const PRESETS = [
  {
    id: 'showcase',
    label: 'Apr 9–14 (15m)',
    start: '2010-04-09 00:00:00',
    end: '2010-04-14 23:45:00',
    bucket: 15,
  },
  {
    id: 'full',
    label: 'Full Test',
    start: undefined,
    end: undefined,
    bucket: 360,
  },
  {
    id: 'feb',
    label: 'Feb 2010',
    start: '2010-02-05 00:00:00',
    end: '2010-02-28 23:45:00',
    bucket: 360,
  },
  {
    id: 'mar',
    label: 'Mar 2010',
    start: '2010-03-01 00:00:00',
    end: '2010-03-31 23:45:00',
    bucket: 360,
  },
];

export function TelemetryExplorer({
  anomalies,
  theme,
  onSelectAnomaly,
}: TelemetryExplorerProps) {
  const [presetId, setPresetId] = useState<string>('showcase');
  const [minConsensus, setMinConsensus] = useState<number>(2);
  const [points, setPoints] = useState<TelemetryPoint[]>([]);
  const [bucketMinutes, setBucketMinutes] = useState<number>(15);
  const [loading, setLoading] = useState<boolean>(true);

  const [showActual, setShowActual] = useState(true);
  const [showBaseline, setShowBaseline] = useState(true);
  const [showLstm, setShowLstm] = useState(true);
  const [showThreshold, setShowThreshold] = useState(true);
  const [showPins, setShowPins] = useState(true);

  const palette = useMemo(() => getChartPalette(theme), [theme]);
  const activePreset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getTelemetry({
      start: activePreset.start,
      end: activePreset.end,
      partition: 'test',
      bucket_minutes: activePreset.bucket,
    })
      .then((res) => {
        if (!cancelled) {
          setPoints(res.points);
          setBucketMinutes(res.bucket_minutes);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activePreset.start, activePreset.end, activePreset.bucket]);

  const visibleAnomalies = useMemo(() => {
    if (points.length === 0) return [];
    const firstTs = activePreset.start ?? points[0].timestamp;
    const rawLast = points[points.length - 1].timestamp;
    const lastTs =
      activePreset.end ??
      (bucketMinutes > 15
        ? new Date(new Date(rawLast.replace(' ', 'T') + 'Z').getTime() + bucketMinutes * 60_000)
            .toISOString()
            .slice(0, 19)
            .replace('T', ' ')
        : rawLast);
    return anomalies.filter(
      (a) =>
        a.num_models_flagged >= minConsensus &&
        a.timestamp >= firstTs &&
        a.timestamp <= lastTs
    );
  }, [anomalies, points, minConsensus, activePreset.start, activePreset.end, bucketMinutes]);

  const windowSummary = useMemo(() => {
    let peak = 0;
    let peakTs = '';
    let sum = 0;
    let validCount = 0;
    let maeSum = 0;
    let maeCount = 0;

    for (const p of points) {
      if (p.actual_kw != null) {
        sum += p.actual_kw;
        validCount += 1;
        if (p.actual_kw > peak) {
          peak = p.actual_kw;
          peakTs = p.timestamp;
        }
        if (p.lstm_predicted_kw != null) {
          maeSum += Math.abs(p.actual_kw - p.lstm_predicted_kw);
          maeCount += 1;
        }
      }
    }

    return {
      peak,
      peakTs,
      mean: validCount > 0 ? sum / validCount : 0,
      mae: maeCount > 0 ? maeSum / maeCount : 0,
      unanimousCount: visibleAnomalies.filter((a) => a.num_models_flagged === 4).length,
    };
  }, [points, visibleAnomalies]);

  const chartOption = useMemo<echarts.EChartsOption>(() => {
    const actualSeries = points.map((p) => [p.timestamp, p.actual_kw]);
    const lstmSeries = points.map((p) => [p.timestamp, p.lstm_predicted_kw]);
    const baselineSeries = points.map((p) => [p.timestamp, p.stat_expected_kw]);

    const anomalyPins = visibleAnomalies.map((a) => ({
      name: a.timestamp,
      value: [a.timestamp, a.actual_power_kw, a.num_models_flagged, a.consensus_level],
      symbolSize: a.num_models_flagged === 4 ? 13 : a.num_models_flagged === 3 ? 10 : 8,
      itemStyle: {
        color:
          a.num_models_flagged === 4
            ? palette.rose
            : a.num_models_flagged === 3
              ? palette.amber
              : a.num_models_flagged === 2
                ? palette.cyan
                : palette.emerald,
        borderColor: palette.pointBorder,
        borderWidth: 2,
      },
    }));

    const series: echarts.SeriesOption[] = [];

    if (showActual) {
      series.push({
        name: 'Actual Power',
        type: 'line',
        showSymbol: false,
        smooth: 0.15,
        lineStyle: { color: palette.cyan, width: 1.9 },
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
        markLine: showThreshold
          ? {
              silent: true,
              symbol: 'none',
              lineStyle: { color: palette.amber, type: 'dashed', width: 1.2 },
              label: {
                formatter: 'Stat Cutoff 3.25 kW',
                color: palette.amber,
                fontSize: 10,
                position: 'insideEndTop',
              },
              data: [{ yAxis: 3.25 }],
            }
          : undefined,
        data: actualSeries,
      });
    }

    if (showBaseline) {
      series.push({
        name: 'Expected Baseline',
        type: 'line',
        showSymbol: false,
        lineStyle: { color: palette.emerald, width: 1.5, type: 'dotted' },
        data: baselineSeries,
      });
    }

    if (showLstm) {
      series.push({
        name: 'LSTM Predicted',
        type: 'line',
        showSymbol: false,
        lineStyle: { color: palette.blue, width: 1.35, type: 'dashed' },
        data: lstmSeries,
      });
    }

    if (showPins) {
      series.push({
        name: 'Flagged Events',
        type: 'scatter',
        z: 10,
        cursor: 'pointer',
        data: anomalyPins,
      });
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: palette.tooltipBg,
        borderColor: palette.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: palette.tooltipText, fontSize: 12 },
      },
      legend: {
        top: 0,
        right: 8,
        textStyle: { color: palette.textSecondary, fontSize: 11.5 },
        itemGap: 16,
      },
      grid: { left: 48, right: 20, top: 42, bottom: 72 },
      dataZoom: [
        { type: 'inside', throttle: 50 },
        {
          type: 'slider',
          height: 24,
          bottom: 12,
          borderColor: palette.axisLine,
          backgroundColor: palette.sliderBg,
          fillerColor: palette.sliderFiller,
          handleStyle: { color: palette.sliderHandle, borderColor: palette.sliderHandle },
          textStyle: { color: palette.textMuted, fontSize: 10 },
        },
      ],
      xAxis: {
        type: 'time',
        axisLine: { lineStyle: { color: palette.axisLine } },
        axisLabel: { color: palette.textMuted, fontSize: 11 },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value',
        name: 'kW',
        nameTextStyle: { color: palette.textMuted, fontSize: 11 },
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.textMuted, fontSize: 11 },
      },
      series,
    };
  }, [
    points,
    visibleAnomalies,
    palette,
    showActual,
    showBaseline,
    showLstm,
    showThreshold,
    showPins,
  ]);

  const handlePointClick = (params: unknown) => {
    const p = params as { seriesName?: string; name?: string };
    if (p?.seriesName === 'Flagged Events' && p.name) {
      onSelectAnomaly(p.name);
    }
  };

  const layerToggles = [
    { label: 'Actual Load', active: showActual, toggle: () => setShowActual((v) => !v), dot: 'bg-signal-cyan' },
    { label: 'Expected Baseline', active: showBaseline, toggle: () => setShowBaseline((v) => !v), dot: 'bg-signal-emerald' },
    { label: 'LSTM Forecast', active: showLstm, toggle: () => setShowLstm((v) => !v), dot: 'bg-signal-blue' },
    { label: '3.25 kW Cutoff', active: showThreshold, toggle: () => setShowThreshold((v) => !v), dot: 'bg-signal-amber' },
    { label: 'Alert Pins', active: showPins, toggle: () => setShowPins((v) => !v), dot: 'bg-signal-rose' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-signal-cyan/25 bg-signal-cyan/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-signal-cyan">
            <Activity className="h-3 w-3" />
            Signal Oscilloscope
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
            Power Waveform Explorer
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Compare actual household demand against historical baselines & LSTM predictions. Click any marker to inspect.
          </p>
        </div>

        <div className="font-mono text-xs text-ink-muted tabular-nums">
          {loading
            ? 'STREAMING...'
            : `${points.length.toLocaleString()} SAMPLES · ${bucketMinutes}m CADENCE`}
        </div>
      </div>

      {/* Live Window Stats */}
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-panel p-4 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Window Peak Load</div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-signal-cyan tabular-nums">
            {windowSummary.peak.toFixed(2)} kW
          </div>
          <div className="mt-0.5 truncate font-mono text-[10px] text-ink-muted">
            {windowSummary.peakTs || '—'}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-panel p-4 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Mean Demand</div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-ink tabular-nums">
            {windowSummary.mean.toFixed(2)} kW
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted">Active window average</div>
        </div>
        <div className="rounded-xl border border-border bg-panel p-4 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Forecast MAE</div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-signal-blue tabular-nums">
            {windowSummary.mae.toFixed(3)} kW
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted">LSTM error in window</div>
        </div>
        <div className="rounded-xl border border-border bg-panel p-4 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Visible Alerts</div>
          <div className="mt-1.5 flex items-baseline gap-2 font-mono text-xl font-semibold text-signal-amber tabular-nums">
            {visibleAnomalies.length}
            {windowSummary.unanimousCount > 0 && (
              <span className="text-xs font-medium text-signal-rose">
                ({windowSummary.unanimousCount} unanimous)
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted">Consensus ≥ {minConsensus}/4</div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-panel p-3.5 shadow-card">
        <div className="inline-flex flex-wrap rounded-xl border border-border bg-canvas p-1">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPresetId(p.id)}
              className={
                presetId === p.id
                  ? 'rounded-lg bg-elevated px-3.5 py-1.5 text-xs font-semibold text-signal-cyan shadow-card'
                  : 'rounded-lg px-3.5 py-1.5 text-xs text-ink-muted transition hover:text-ink'
              }
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Min Agreement
          </span>
          <div className="inline-flex rounded-xl border border-border bg-canvas p-1">
            {[1, 2, 3, 4].map((lvl) => (
              <button
                key={lvl}
                onClick={() => setMinConsensus(lvl)}
                className={
                  minConsensus === lvl
                    ? 'rounded-lg bg-signal-amber/15 px-2.5 py-1 font-mono text-xs font-semibold text-signal-amber'
                    : 'rounded-lg px-2.5 py-1 font-mono text-xs text-ink-muted transition hover:text-ink'
                }
              >
                {lvl}+
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Chart Card */}
      <div className="overflow-hidden rounded-2xl border border-border bg-panel shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-elevated/40 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {layerToggles.map((l) => (
              <button
                key={l.label}
                onClick={l.toggle}
                className={
                  l.active
                    ? 'inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panel px-2.5 py-1 text-xs font-medium text-ink transition'
                    : 'inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas/50 px-2.5 py-1 text-xs text-ink-muted opacity-65 transition hover:opacity-100'
                }
              >
                <span className={`h-2 w-2 rounded-full ${l.dot}`} />
                {l.label}
                {l.active ? (
                  <Eye className="h-3 w-3 text-ink-muted" />
                ) : (
                  <EyeOff className="h-3 w-3 text-ink-muted" />
                )}
              </button>
            ))}
          </div>
          <span className="font-mono text-[11px] text-ink-muted">
            Scroll / drag slider to zoom
          </span>
        </div>

        <div className="bg-grid-pattern p-5">
          <EChart
            option={chartOption}
            className="h-[440px] w-full"
            onPointClick={handlePointClick}
          />
        </div>
      </div>

      {/* Visible Anomalies Quick-Jump Strip */}
      {visibleAnomalies.length > 0 && (
        <div className="rounded-2xl border border-border bg-panel p-5 shadow-card">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-signal-amber" />
              <h2 className="text-sm font-semibold text-ink">
                Flagged Events in Active Window ({visibleAnomalies.length})
              </h2>
            </div>
            <span className="text-xs text-ink-muted">Click any event to inspect</span>
          </div>
          <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleAnomalies.slice(0, 9).map((ev) => (
              <button
                key={ev.timestamp}
                onClick={() => onSelectAnomaly(ev.timestamp)}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3.5 py-2.5 text-left transition hover:border-signal-cyan/40 hover:bg-elevated"
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-medium text-ink">{ev.timestamp}</div>
                  <div className="mt-1 flex items-center gap-2">
                    <ConsensusBadge count={ev.num_models_flagged} />
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="text-xs font-semibold text-signal-cyan">
                    {ev.actual_power_kw.toFixed(2)} kW
                  </div>
                  <div className="text-[10px] text-ink-muted">
                    z={Number(ev.context_z_score ?? 0).toFixed(1)}σ
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
