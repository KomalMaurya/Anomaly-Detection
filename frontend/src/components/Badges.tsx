import type { ReviewStatusType } from '../types/api';
import { getDominantCircuit } from '../theme';

export function ConsensusBadge({ count }: { count: number }) {
  if (count >= 4) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-signal-rose/35 bg-signal-rose/12 px-2.5 py-0.5 text-xs font-medium text-signal-rose">
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-signal-rose opacity-75" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-signal-rose" />
        </span>
        4 / 4 unanimous
      </span>
    );
  }
  if (count === 3) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-signal-amber/35 bg-signal-amber/12 px-2.5 py-0.5 text-xs font-medium text-signal-amber">
        <span className="h-1.5 w-1.5 rounded-full bg-signal-amber" />
        3 / 4 models
      </span>
    );
  }
  if (count === 2) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-signal-cyan/30 bg-signal-cyan/10 px-2.5 py-0.5 text-xs font-medium text-signal-cyan">
        <span className="h-1.5 w-1.5 rounded-full bg-signal-cyan" />
        2 / 4 models
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-2.5 py-0.5 text-xs text-ink-secondary">
      <span className="h-1.5 w-1.5 rounded-full bg-ink-muted" />
      1 / 4 isolated
    </span>
  );
}

export function ReviewStatusBadge({ status }: { status: ReviewStatusType | string }) {
  if (status === 'flagged_fault') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-signal-rose/35 bg-signal-rose/12 px-2.5 py-0.5 text-xs font-medium text-signal-rose">
        <span className="h-1.5 w-1.5 rounded-full bg-signal-rose" />
        Flagged fault
      </span>
    );
  }
  if (status === 'confirmed_normal') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-signal-emerald/35 bg-signal-emerald/12 px-2.5 py-0.5 text-xs font-medium text-signal-emerald">
        <span className="h-1.5 w-1.5 rounded-full bg-signal-emerald" />
        Normal
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated/80 px-2.5 py-0.5 text-xs text-ink-muted">
      <span className="h-1.5 w-1.5 rounded-full bg-ink-muted/60" />
      Unreviewed
    </span>
  );
}

const MODEL_SHORT: Array<{ key: string; short: string; label: string }> = [
  { key: 'Statistical_Baseline', short: 'ST', label: 'Statistical Baseline' },
  { key: 'Isolation_Forest', short: 'IF', label: 'Isolation Forest' },
  { key: 'LSTM_Prediction', short: 'LP', label: 'LSTM Predictor' },
  { key: 'LSTM_Autoencoder', short: 'LA', label: 'LSTM Autoencoder' },
];

export function ModelVoteChips({ flags }: { flags: Record<string, boolean> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {MODEL_SHORT.map(({ key, label }) => {
        const active = Boolean(flags[key]);
        return (
          <span
            key={key}
            className={
              active
                ? 'inline-flex items-center gap-1.5 rounded-md border border-signal-amber/35 bg-signal-amber/12 px-2 py-0.5 text-[11px] font-medium text-signal-amber'
                : 'inline-flex items-center gap-1.5 rounded-md border border-border bg-elevated/50 px-2 py-0.5 text-[11px] text-ink-muted'
            }
          >
            <span
              className={
                active
                  ? 'h-1.5 w-1.5 rounded-full bg-signal-amber'
                  : 'h-1.5 w-1.5 rounded-full bg-ink-muted/40'
              }
            />
            {label}
          </span>
        );
      })}
    </div>
  );
}

export function ModelVoteMatrix({ flags }: { flags: Record<string, boolean> }) {
  return (
    <div className="inline-flex items-center gap-1" title="Detector votes: ST · IF · LP · LA">
      {MODEL_SHORT.map(({ key, short, label }) => {
        const active = Boolean(flags[key]);
        return (
          <span
            key={key}
            title={`${label}: ${active ? 'Flagged' : 'Normal'}`}
            className={
              active
                ? 'inline-flex h-5 w-6 items-center justify-center rounded border border-signal-amber/40 bg-signal-amber/15 font-mono text-[10px] font-semibold text-signal-amber'
                : 'inline-flex h-5 w-6 items-center justify-center rounded border border-border bg-elevated/60 font-mono text-[10px] text-ink-muted/70'
            }
          >
            {short}
          </span>
        );
      })}
    </div>
  );
}

export function CircuitBadge({
  sub1,
  sub2,
  sub3,
}: {
  sub1: number;
  sub2: number;
  sub3: number;
}) {
  const dom = getDominantCircuit(sub1, sub2, sub3);
  const toneClasses = {
    amber: 'border-signal-amber/30 bg-signal-amber/10 text-signal-amber',
    cyan: 'border-signal-cyan/30 bg-signal-cyan/10 text-signal-cyan',
    blue: 'border-signal-blue/30 bg-signal-blue/10 text-signal-blue',
    muted: 'border-border bg-elevated/70 text-ink-muted',
  }[dom.tone];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${toneClasses}`}
    >
      {dom.label}
    </span>
  );
}
