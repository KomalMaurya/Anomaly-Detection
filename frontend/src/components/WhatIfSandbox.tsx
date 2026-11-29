import { useMemo, useState } from 'react';
import { Gauge, Play, Sliders, Zap } from 'lucide-react';
import type * as echarts from 'echarts';
import { runLivePrediction } from '../api/client';
import type {
  DataSourceMode,
  PredictObservationRequest,
  PredictObservationResponse,
} from '../types/api';
import { getChartPalette, type ThemeMode } from '../theme';
import { ConsensusBadge, ModelVoteChips } from './Badges';
import { EChart } from './EChart';

interface WhatIfSandboxProps {
  dataMode: DataSourceMode;
  theme: ThemeMode;
}

const SCENARIOS: Array<{ name: string; tag: string; payload: PredictObservationRequest }> = [
  {
    name: 'Heavy Surge',
    tag: '7.1 kW',
    payload: {
      timestamp: '2010-04-11 20:45:00',
      Global_active_power: 7.09,
      Global_reactive_power: 0.24,
      Voltage: 237.8,
      Global_intensity: 30.45,
      Sub_metering_1: 73.6,
      Sub_metering_2: 1.2,
      Sub_metering_3: 18.2,
      power_history_4: [1.85, 2.1, 3.4, 5.2],
    },
  },
  {
    name: 'Normal Evening',
    tag: '1.7 kW',
    payload: {
      timestamp: '2010-04-14 19:30:00',
      Global_active_power: 1.65,
      Global_reactive_power: 0.12,
      Voltage: 240.5,
      Global_intensity: 6.9,
      Sub_metering_1: 0.0,
      Sub_metering_2: 0.4,
      Sub_metering_3: 12.0,
      power_history_4: [1.5, 1.55, 1.6, 1.62],
    },
  },
  {
    name: 'Laundry Spike',
    tag: '5.4 kW',
    payload: {
      timestamp: '2010-03-08 15:30:00',
      Global_active_power: 5.4,
      Global_reactive_power: 0.18,
      Voltage: 239.2,
      Global_intensity: 22.4,
      Sub_metering_1: 0.0,
      Sub_metering_2: 63.5,
      Sub_metering_3: 18.0,
      power_history_4: [0.9, 1.2, 2.8, 4.1],
    },
  },
];

const SLIDER_CONTROLS: Array<{
  key: 'Global_active_power' | 'Global_intensity' | 'Voltage' | 'Sub_metering_1' | 'Sub_metering_2' | 'Sub_metering_3';
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}> = [
  { key: 'Global_active_power', label: 'Active Power', unit: 'kW', min: 0.1, max: 10.0, step: 0.05 },
  { key: 'Global_intensity', label: 'Current', unit: 'A', min: 0.5, max: 45.0, step: 0.1 },
  { key: 'Voltage', label: 'Line Voltage', unit: 'V', min: 220, max: 255, step: 0.2 },
  { key: 'Sub_metering_1', label: 'Kitchen (Sub 1)', unit: 'Wh', min: 0, max: 90, step: 0.5 },
  { key: 'Sub_metering_2', label: 'Laundry (Sub 2)', unit: 'Wh', min: 0, max: 90, step: 0.5 },
  { key: 'Sub_metering_3', label: 'HVAC / Water (Sub 3)', unit: 'Wh', min: 0, max: 40, step: 0.5 },
];

export function WhatIfSandbox({ dataMode, theme }: WhatIfSandboxProps) {
  const [form, setForm] = useState<PredictObservationRequest>(SCENARIOS[0].payload);
  const [historyText, setHistoryText] = useState('1.85, 2.10, 3.40, 5.20');
  const [result, setResult] = useState<PredictObservationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const palette = useMemo(() => getChartPalette(theme), [theme]);

  const loadScenario = (idx: number) => {
    const s = SCENARIOS[idx];
    setForm(s.payload);
    setHistoryText((s.payload.power_history_4 ?? [1.5, 1.5, 1.5, 1.5]).join(', '));
    setError(null);
  };

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      const parsedHist = historyText
        .split(',')
        .map((v) => v.trim())
        .filter((v) => v.length > 0)
        .map((v) => Number(v))
        .filter((v) => Number.isFinite(v));

      const req: PredictObservationRequest = {
        ...form,
        power_history_4: parsedHist.length === 4 ? parsedHist : undefined,
      };
      const res = await runLivePrediction(req);
      setResult(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not reach the backend API. Start FastAPI on localhost:8000 to run live inference.'
      );
    } finally {
      setRunning(false);
    }
  };

  const gaugeOption = useMemo<echarts.EChartsOption>(() => {
    const kw = form.Global_active_power;
    return {
      backgroundColor: 'transparent',
      series: [
        {
          type: 'gauge',
          min: 0,
          max: 10,
          startAngle: 205,
          endAngle: -25,
          splitNumber: 5,
          radius: '92%',
          center: ['50%', '58%'],
          axisLine: {
            lineStyle: {
              width: 10,
              color: [
                [0.325, palette.emerald],
                [0.6, palette.amber],
                [1, palette.rose],
              ],
            },
          },
          pointer: {
            itemStyle: { color: palette.cyan },
            width: 4,
            length: '62%',
          },
          axisTick: { distance: -10, length: 5, lineStyle: { color: 'auto', width: 1 } },
          splitLine: { distance: -10, length: 10, lineStyle: { color: 'auto', width: 1.5 } },
          axisLabel: { color: palette.textMuted, distance: 14, fontSize: 10 },
          detail: {
            valueAnimation: true,
            formatter: '{value} kW',
            color: palette.textPrimary,
            fontSize: 18,
            fontWeight: 600,
            fontFamily: 'JetBrains Mono, monospace',
            offsetCenter: [0, '36%'],
          },
          data: [{ value: Number(kw.toFixed(2)) }],
        },
      ],
    };
  }, [form.Global_active_power, palette]);

  const shapOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!result) return null;
    const list = (result.full_shap_waterfall?.length
      ? result.full_shap_waterfall
      : result.top_shap_features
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
      grid: { left: 148, right: 40, top: 8, bottom: 20 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.textMuted, fontSize: 10 },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: list.map((f) => f.feature.replace(/_/g, ' ')),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: palette.textPrimary, fontSize: 11 },
      },
      series: [
        {
          type: 'bar',
          barWidth: '52%',
          data: list.map((f) => {
            const v = Number(f.attribution ?? 0);
            return {
              value: Number(v.toFixed(3)),
              itemStyle: {
                color: v >= 0 ? palette.amber : palette.emerald,
                borderRadius: v >= 0 ? [0, 5, 5, 0] : [5, 0, 0, 5],
              },
            };
          }),
        },
      ],
    };
  }, [result, palette]);

  const totalSubWh = Math.max(
    1,
    form.Sub_metering_1 + form.Sub_metering_2 + form.Sub_metering_3
  );

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-5">
        <div className="inline-flex items-center gap-2 rounded-full border border-signal-cyan/25 bg-signal-cyan/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-signal-cyan">
          <Sliders className="h-3 w-3" />
          Interactive Inference Sandbox
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          What-If Telemetry Simulator
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Tune smart-meter parameters with live sliders, monitor pre-flight electrical load, and run 4-model inference.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Controls */}
        <div className="space-y-5 rounded-2xl border border-border bg-panel p-6 shadow-card lg:col-span-5">
          <div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Quick Scenarios
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {SCENARIOS.map((s, idx) => (
                <button
                  key={s.name}
                  onClick={() => loadScenario(idx)}
                  className="rounded-xl border border-border bg-canvas px-2.5 py-2 text-left transition hover:border-signal-cyan/40 hover:bg-elevated"
                >
                  <div className="text-xs font-medium text-ink">{s.name}</div>
                  <div className="font-mono text-[10px] text-signal-cyan">{s.tag}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <label className="block">
              <span className="text-xs text-ink-secondary">Timestamp</span>
              <input
                type="text"
                value={form.timestamp}
                onChange={(e) => setForm({ ...form, timestamp: e.target.value })}
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-signal-cyan focus:outline-none"
              />
            </label>

            {SLIDER_CONTROLS.map((ctrl) => (
              <div key={ctrl.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-ink-secondary">{ctrl.label}</span>
                  <div className="flex items-center gap-1 font-mono">
                    <input
                      type="number"
                      step={ctrl.step}
                      value={form[ctrl.key]}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setForm({ ...form, [ctrl.key]: Number.isFinite(val) ? val : 0 });
                      }}
                      className="w-16 rounded-md border border-border bg-canvas px-1.5 py-0.5 text-right text-xs text-ink tabular-nums focus:border-signal-cyan focus:outline-none"
                    />
                    <span className="w-5 text-[10px] text-ink-muted">{ctrl.unit}</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={ctrl.min}
                  max={ctrl.max}
                  step={ctrl.step}
                  value={form[ctrl.key]}
                  onChange={(e) => setForm({ ...form, [ctrl.key]: parseFloat(e.target.value) })}
                  className="h-1.5 w-full cursor-pointer accent-cyan-400"
                />
              </div>
            ))}

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-ink-secondary">Reactive (kW)</span>
                <input
                  type="number"
                  step="0.02"
                  value={form.Global_reactive_power}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setForm({ ...form, Global_reactive_power: Number.isFinite(val) ? val : 0 });
                  }}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-xs text-ink tabular-nums focus:border-signal-cyan focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs text-ink-secondary">4-Step History (kW)</span>
                <input
                  type="text"
                  value={historyText}
                  onChange={(e) => setHistoryText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-signal-cyan focus:outline-none"
                />
              </label>
            </div>
          </div>

          <button
            disabled={running}
            onClick={handleRun}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-signal-cyan px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-card transition hover:brightness-110 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {running ? 'Running 4-Model Ensemble...' : 'Run Live Inference'}
          </button>

          {dataMode === 'snapshot' && (
            <p className="rounded-xl border border-signal-amber/35 bg-signal-amber/10 p-3 text-xs text-signal-amber">
              Running in Snapshot mode. Start the FastAPI server on{' '}
              <code className="font-mono font-semibold">localhost:8000</code> to execute live model inference.
            </p>
          )}
        </div>

        {/* Right Telemetry Preview + Inference Result */}
        <div className="space-y-5 lg:col-span-7">
          {/* Pre-flight Electrical Load Telemetry */}
          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-border bg-panel p-5 shadow-card sm:grid-cols-2">
            <div>
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-signal-cyan" />
                <h2 className="text-sm font-semibold text-ink">Simulated Load Gauge</h2>
              </div>
              <p className="mt-0.5 text-xs text-ink-muted">
                Green &lt; 3.25 kW cutoff · Amber 3.25–6 kW · Rose &gt; 6 kW
              </p>
              <EChart option={gaugeOption} className="mt-1 h-44 w-full" />
            </div>

            <div className="flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-signal-amber" />
                  <h2 className="text-sm font-semibold text-ink">Sub-Circuit Load Split</h2>
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Live proportional distribution across metered circuits
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-elevated">
                  <div
                    className="bg-signal-amber transition-all"
                    style={{ width: `${(form.Sub_metering_1 / totalSubWh) * 100}%` }}
                  />
                  <div
                    className="bg-signal-cyan transition-all"
                    style={{ width: `${(form.Sub_metering_2 / totalSubWh) * 100}%` }}
                  />
                  <div
                    className="bg-signal-blue transition-all"
                    style={{ width: `${(form.Sub_metering_3 / totalSubWh) * 100}%` }}
                  />
                </div>

                <div className="space-y-1.5 font-mono text-xs tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-sans text-ink-secondary">
                      <span className="h-2 w-2 rounded-full bg-signal-amber" /> Kitchen (Sub 1)
                    </span>
                    <span className="text-ink">{form.Sub_metering_1.toFixed(1)} Wh</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-sans text-ink-secondary">
                      <span className="h-2 w-2 rounded-full bg-signal-cyan" /> Laundry (Sub 2)
                    </span>
                    <span className="text-ink">{form.Sub_metering_2.toFixed(1)} Wh</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-sans text-ink-secondary">
                      <span className="h-2 w-2 rounded-full bg-signal-blue" /> HVAC / Water (Sub 3)
                    </span>
                    <span className="text-ink">{form.Sub_metering_3.toFixed(1)} Wh</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-canvas/70 px-3 py-2 font-mono text-[11px] text-ink-secondary tabular-nums">
                Apparent Power ≈ {((form.Voltage * form.Global_intensity) / 1000).toFixed(2)} kVA
              </div>
            </div>
          </div>

          {/* Live Inference Result Card */}
          <div className="rounded-2xl border border-border bg-panel p-6 shadow-card">
            <h2 className="text-sm font-semibold text-ink">Inference Output</h2>

            {error && (
              <div className="mt-4 rounded-xl border border-signal-rose/35 bg-signal-rose/10 p-4 text-xs text-signal-rose">
                {error}
              </div>
            )}

            {!result && !error && (
              <div className="mt-4 flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-borderStrong bg-canvas/50 px-6 text-center">
                <p className="text-sm font-medium text-ink">Ready for live model scoring</p>
                <p className="mt-1 max-w-sm text-xs text-ink-muted">
                  Adjust the sliders or choose a preset on the left, then click Run Live Inference to evaluate all 4 detectors and TreeSHAP attributions.
                </p>
              </div>
            )}

            {result && (
              <div className="mt-4 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas p-4">
                  <div>
                    <div className="font-mono text-xs text-ink-muted">{result.timestamp}</div>
                    <div className="mt-0.5 text-sm font-semibold text-ink">
                      {result.consensus_level}
                    </div>
                  </div>
                  <ConsensusBadge count={result.num_models_flagged} />
                </div>

                <ModelVoteChips flags={result.model_flags} />

                <p className="rounded-xl border-l-2 border-signal-cyan bg-canvas/80 p-4 text-sm leading-relaxed text-ink-secondary">
                  {result.human_readable_diagnostic}
                </p>

                {shapOption && (
                  <div>
                    <div className="text-xs font-medium text-ink-muted">
                      Feature Attributions (Amber = risk · Emerald = normal)
                    </div>
                    <EChart option={shapOption} className="mt-2 h-52 w-full" />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
