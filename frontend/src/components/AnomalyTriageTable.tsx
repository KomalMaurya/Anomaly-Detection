import { useEffect, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Search,
  X,
} from 'lucide-react';
import { getAnomalies } from '../api/client';
import type {
  AnomalyEventListItem,
  ModelFilterType,
  ReviewStatusType,
  SortByType,
  SortOrderType,
} from '../types/api';
import type { TriagePresetFilter } from '../App';
import {
  CircuitBadge,
  ConsensusBadge,
  ModelVoteMatrix,
  ReviewStatusBadge,
} from './Badges';

interface AnomalyTriageTableProps {
  refreshKey: number;
  presetFilter?: TriagePresetFilter | null;
  onClearPreset?: () => void;
  onSelectAnomaly: (timestamp: string) => void;
}

export function AnomalyTriageTable({
  refreshKey,
  presetFilter,
  onClearPreset,
  onSelectAnomaly,
}: AnomalyTriageTableProps) {
  const [items, setItems] = useState<AnomalyEventListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [minConsensus, setMinConsensus] = useState<number>(1);
  const [modelFilter, setModelFilter] = useState<ModelFilterType | ''>('');
  const [reviewFilter, setReviewFilter] = useState<ReviewStatusType | ''>('');
  const [sortBy, setSortBy] = useState<SortByType>('num_models_flagged');
  const [order, setOrder] = useState<SortOrderType>('desc');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!presetFilter) return;
    setMinConsensus(presetFilter.minConsensus ?? 1);
    setModelFilter(presetFilter.model ?? '');
    setReviewFilter(presetFilter.reviewStatus ?? '');
    setPage(1);
    onClearPreset?.();
  }, [presetFilter, onClearPreset]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getAnomalies({
      page,
      page_size: 14,
      min_consensus: minConsensus,
      model: modelFilter,
      review_status: reviewFilter,
      sort_by: sortBy,
      order,
    })
      .then((res) => {
        if (!cancelled) {
          setItems(res.items);
          setTotal(res.total);
          setTotalPages(res.total_pages);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, minConsensus, modelFilter, reviewFilter, sortBy, order, refreshKey]);

  const filteredItems = searchQuery.trim()
    ? items.filter(
        (i) =>
          i.timestamp.includes(searchQuery.trim()) ||
          i.human_readable_diagnostic.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
          i.top_shap_features.some((f) =>
            f.feature.toLowerCase().includes(searchQuery.trim().toLowerCase())
          )
      )
    : items;

  const toggleSort = (col: SortByType) => {
    if (sortBy === col) {
      setOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setOrder('desc');
    }
    setPage(1);
  };

  const resetFilters = () => {
    setMinConsensus(1);
    setModelFilter('');
    setReviewFilter('');
    setSearchQuery('');
    setPage(1);
  };

  const hasActiveFilters =
    minConsensus > 1 || modelFilter !== '' || reviewFilter !== '' || searchQuery.trim() !== '';

  const exportCsv = () => {
    const header = [
      'timestamp',
      'num_models_flagged',
      'actual_power_kw',
      'expected_median_kw',
      'context_z_score',
      'sub1_kitchen_wh',
      'sub2_laundry_wh',
      'sub3_hvac_wh',
      'top_shap_feature',
      'review_status',
    ];
    const rows = filteredItems.map((r) => [
      r.timestamp,
      r.num_models_flagged,
      r.actual_power_kw,
      r.context_expected_median_kw ?? '',
      r.context_z_score ?? '',
      r.sub1_wh,
      r.sub2_wh,
      r.sub3_wh,
      r.top_shap_features?.[0]?.feature ?? '',
      r.review_status,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gridpulse-anomalies-p${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const quickChips: Array<{
    label: string;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      label: 'All Events',
      active: !hasActiveFilters,
      onClick: resetFilters,
    },
    {
      label: '4/4 Unanimous',
      active: minConsensus === 4 && reviewFilter === '',
      onClick: () => {
        setMinConsensus(4);
        setReviewFilter('');
        setPage(1);
      },
    },
    {
      label: '3+ Models',
      active: minConsensus === 3 && reviewFilter === '',
      onClick: () => {
        setMinConsensus(3);
        setReviewFilter('');
        setPage(1);
      },
    },
    {
      label: 'Unreviewed',
      active: reviewFilter === 'unreviewed' && minConsensus === 1,
      onClick: () => {
        setReviewFilter('unreviewed');
        setMinConsensus(1);
        setPage(1);
      },
    },
    {
      label: 'Flagged Faults',
      active: reviewFilter === 'flagged_fault' && minConsensus === 1,
      onClick: () => {
        setReviewFilter('flagged_fault');
        setMinConsensus(1);
        setPage(1);
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-signal-amber/25 bg-signal-amber/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-signal-amber">
            <Filter className="h-3 w-3" />
            Incident Triage Queue
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
            Flagged Anomalies
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Audit candidate events by consensus matrix, contextual Z-score, sub-circuit dominance, and review status.
          </p>
        </div>

        <button
          onClick={exportCsv}
          disabled={filteredItems.length === 0}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-border bg-panel px-3.5 py-2 text-xs font-medium text-ink-secondary shadow-card transition hover:border-borderStrong hover:text-ink disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5 text-signal-cyan" />
          Export Page CSV
        </button>
      </div>

      {/* Quick Filter Chips */}
      <div className="flex flex-wrap items-center gap-2">
        {quickChips.map((chip) => (
          <button
            key={chip.label}
            onClick={chip.onClick}
            className={
              chip.active
                ? 'rounded-lg border border-signal-cyan/40 bg-signal-cyan/12 px-3 py-1.5 text-xs font-semibold text-signal-cyan'
                : 'rounded-lg border border-border bg-panel px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:border-borderStrong hover:text-ink'
            }
          >
            {chip.label}
          </button>
        ))}

        {hasActiveFilters && (
          <button
            onClick={resetFilters}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-ink-muted transition hover:text-ink"
          >
            <X className="h-3.5 w-3.5" /> Reset
          </button>
        )}
      </div>

      {/* Detailed Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={minConsensus}
          onChange={(e) => {
            setMinConsensus(Number(e.target.value));
            setPage(1);
          }}
          className="rounded-xl border border-border bg-panel px-3 py-2 text-xs font-medium text-ink shadow-card focus:border-signal-cyan focus:outline-none"
        >
          <option value={1}>All consensus levels</option>
          <option value={2}>2+ models</option>
          <option value={3}>3+ models</option>
          <option value={4}>4 / 4 unanimous</option>
        </select>

        <select
          value={modelFilter}
          onChange={(e) => {
            setModelFilter(e.target.value as ModelFilterType | '');
            setPage(1);
          }}
          className="rounded-xl border border-border bg-panel px-3 py-2 text-xs font-medium text-ink shadow-card focus:border-signal-cyan focus:outline-none"
        >
          <option value="">Any detector</option>
          <option value="Statistical_Baseline">Statistical Baseline</option>
          <option value="Isolation_Forest">Isolation Forest</option>
          <option value="LSTM_Prediction">LSTM Predictor</option>
          <option value="LSTM_Autoencoder">LSTM Autoencoder</option>
        </select>

        <select
          value={reviewFilter}
          onChange={(e) => {
            setReviewFilter(e.target.value as ReviewStatusType | '');
            setPage(1);
          }}
          className="rounded-xl border border-border bg-panel px-3 py-2 text-xs font-medium text-ink shadow-card focus:border-signal-cyan focus:outline-none"
        >
          <option value="">Any review status</option>
          <option value="unreviewed">Unreviewed</option>
          <option value="confirmed_normal">Normal</option>
          <option value="flagged_fault">Flagged fault</option>
        </select>

        <div className="relative ml-auto min-w-[230px] flex-1 sm:flex-initial">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter date, note, or SHAP..."
            className="w-full rounded-xl border border-border bg-panel py-2 pl-9 pr-3 text-xs text-ink placeholder-ink-muted shadow-card focus:border-signal-cyan focus:outline-none"
          />
        </div>
      </div>

      {/* Rich Operations Data Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-panel shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-elevated/60 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <th className="px-5 py-3.5">
                  <button
                    onClick={() => toggleSort('timestamp')}
                    className="inline-flex items-center gap-1.5 hover:text-ink"
                  >
                    Timestamp <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3.5">
                  <button
                    onClick={() => toggleSort('num_models_flagged')}
                    className="inline-flex items-center gap-1.5 hover:text-ink"
                  >
                    Consensus <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="hidden px-4 py-3.5 md:table-cell">Detectors</th>
                <th className="px-4 py-3.5">
                  <button
                    onClick={() => toggleSort('actual_power_kw')}
                    className="inline-flex items-center gap-1.5 hover:text-ink"
                  >
                    Load / Typical <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="hidden px-4 py-3.5 lg:table-cell">
                  <button
                    onClick={() => toggleSort('context_z_score')}
                    className="inline-flex items-center gap-1.5 hover:text-ink"
                  >
                    Z-Score <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="hidden px-4 py-3.5 sm:table-cell">Circuit & Driver</th>
                <th className="px-5 py-3.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-5 py-14 text-center text-sm text-ink-muted">
                    Loading anomalies...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-14 text-center text-sm text-ink-muted">
                    No events match the current filters.
                  </td>
                </tr>
              ) : (
                filteredItems.map((row) => {
                  const med = row.context_expected_median_kw ?? 0;
                  const z = Number(row.context_z_score ?? 0);
                  const zPct = Math.min(100, Math.max(8, (Math.abs(z) / 5) * 100));
                  const top = row.top_shap_features?.[0];
                  return (
                    <tr
                      key={row.timestamp}
                      onClick={() => onSelectAnomaly(row.timestamp)}
                      className="group cursor-pointer transition hover:bg-hover/50"
                    >
                      <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs font-medium text-ink group-hover:text-signal-cyan">
                        {row.timestamp}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <ConsensusBadge count={row.num_models_flagged} />
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3.5 md:table-cell">
                        <ModelVoteMatrix flags={row.model_flags} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs tabular-nums">
                        <span className="font-semibold text-ink">
                          {row.actual_power_kw.toFixed(2)} kW
                        </span>
                        <span className="ml-1.5 text-ink-muted">vs {med.toFixed(2)}</span>
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3.5 lg:table-cell">
                        <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-elevated">
                            <div
                              className={
                                z >= 3
                                  ? 'h-full rounded-full bg-signal-rose'
                                  : z >= 2
                                    ? 'h-full rounded-full bg-signal-amber'
                                    : 'h-full rounded-full bg-signal-cyan'
                              }
                              style={{ width: `${zPct}%` }}
                            />
                          </div>
                          <span className="text-ink-secondary">{z.toFixed(1)}σ</span>
                        </div>
                      </td>
                      <td className="hidden px-4 py-3.5 sm:table-cell">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <CircuitBadge sub1={row.sub1_wh} sub2={row.sub2_wh} sub3={row.sub3_wh} />
                          {top && (
                            <span className="text-[11px] text-ink-muted">
                              {top.feature.replace(/_/g, ' ')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-right">
                        <ReviewStatusBadge status={row.review_status} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-border bg-elevated/40 px-5 py-3.5 text-xs text-ink-secondary">
          <span className="font-mono tabular-nums">
            Showing {filteredItems.length} of {total.toLocaleString()} events
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1 text-ink transition hover:border-borderStrong disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <span className="px-2 font-mono tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1 text-ink transition hover:border-borderStrong disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
