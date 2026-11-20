'use client';

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronDown, FileWarning, FlaskConical, LoaderCircle, ShieldCheck } from 'lucide-react';
import { Player } from '../types';
import { loadTacticalStorageV2, saveTacticalStorageState } from '../engine/v2/persistence';
import { createTacticFingerprint, readPlayerLabCache, writePlayerLabCache } from '../engine/v2/playerLabCache';
import {
  evaluatePlayerLab,
  PLAYER_LAB_MODEL_VERSION,
  PlayerLabResult,
  PlayerLabRow,
  PlayerLabSortKey,
  RADAR_AXES,
  RadarAxis,
  sortPlayerLabRows,
} from '../engine/v2/playerLabEvaluation';
import { playerLabCandidateKey, visiblePlayerLabRows } from '../engine/v2/playerLabPresentation';
import { StorageStateV2 } from '../engine/v2/types';

type Direction = 'asc' | 'desc';
type LoadState = 'loading' | 'ready' | 'error';

function candidateKey(row: PlayerLabRow | undefined): string {
  return playerLabCandidateKey(row);
}

const AXIS_LABELS: Record<RadarAxis, string> = {
  defensiveSecurity: 'Defensive security',
  ballProgression: 'Ball progression',
  chanceCreation: 'Chance creation',
  penetrationScoring: 'Penetration / scoring',
  widthDelivery: 'Width / delivery',
  physicalCoverage: 'Physical coverage',
};

function evaluationPlayers(state: StorageStateV2): Player[] {
  return state.players.map((player) => ({
    ...player,
    age: player.age ?? 0,
    positions: player.positions.map((position) => ({
      position: position.position,
      familiarity:
        position.familiarity === 'Competent' || position.familiarity === 'Unknown'
          ? 'Awkward'
          : position.familiarity,
    })),
    attributes: Object.fromEntries(
      Object.entries(player.attributes).flatMap(([key, value]) =>
        typeof value === 'number' ? [[key, value] as const] : []
      )
    ),
  }));
}

function isPlayerLabResult(value: unknown): value is PlayerLabResult {
  return Boolean(
    value &&
      typeof value === 'object' &&
      Array.isArray((value as PlayerLabResult).natural) &&
      Array.isArray((value as PlayerLabResult).experimental)
  );
}

export function TacticSquadMatrix() {
  const [status, setStatus] = useState<LoadState>('loading');
  const [message, setMessage] = useState('');
  const [state, setState] = useState<StorageStateV2 | null>(null);
  const [result, setResult] = useState<PlayerLabResult | null>(null);
  const [selectedKey, setSelectedKey] = useState('');
  const [showExperimental, setShowExperimental] = useState(false);
  const [sortKey, setSortKey] = useState<PlayerLabSortKey>('formationFit');
  const [direction, setDirection] = useState<Direction>('desc');

  // The builder never calls this evaluator. It runs only after this route has hydrated in a browser.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const loaded = loadTacticalStorageV2();
        setState(loaded.state);
        setMessage(loaded.message ?? loaded.warnings[0] ?? '');
        if (!loaded.state.players.length || !loaded.state.slots.length) {
          setStatus('error');
          return;
        }
        const fingerprint = createTacticFingerprint(
          loaded.state.currentFormationId,
          loaded.state.slots,
          loaded.state.teamInstructions
        );
        const cached = readPlayerLabCache(loaded.state, fingerprint, PLAYER_LAB_MODEL_VERSION);
        const next =
          cached && isPlayerLabResult(cached.result)
            ? cached.result
            : evaluatePlayerLab(
                evaluationPlayers(loaded.state),
                loaded.state.slots,
                loaded.state.teamInstructions
              );
        setResult(next);
        setSelectedKey(candidateKey(next.natural[0] ?? next.experimental[0]));
        if (!cached) {
          const save = saveTacticalStorageState(
            writePlayerLabCache(loaded.state, fingerprint, next, PLAYER_LAB_MODEL_VERSION)
          );
          if (!save.success) {
            setMessage(save.errorMessage ?? 'Hasil Player Lab hanya tersedia untuk sesi ini.');
          }
        }
        setStatus('ready');
      } catch (error) {
        setStatus('error');
        setMessage(error instanceof Error ? error.message : 'Data Player Lab tidak dapat dibaca.');
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const baseRows = useMemo(() => result?.natural ?? [], [result]);
  const experimental = useMemo(() => result?.experimental ?? [], [result]);
  const naturalRows = useMemo(() => sortPlayerLabRows(baseRows, sortKey, direction), [baseRows, sortKey, direction]);
  const experimentalRows = useMemo(
    () => sortPlayerLabRows(experimental, sortKey, direction),
    [experimental, sortKey, direction]
  );
  const visibleRows = visiblePlayerLabRows(naturalRows, experimentalRows, showExperimental);
  const selected = visibleRows.find((row) => candidateKey(row) === selectedKey) ?? visibleRows[0];
  const sourceLabel = state?.squadSource.kind === 'imported' ? 'Imported snapshot' : 'Demo preset';

  const toggleExperimental = (visible: boolean) => {
    setShowExperimental(visible);
    if (!visible && selected?.candidateType === 'experimental') {
      setSelectedKey(
        candidateKey(naturalRows.find((row) => row.playerId === selected.playerId) ?? naturalRows[0])
      );
    }
  };

  const setSort = (nextKey: PlayerLabSortKey) => {
    if (nextKey === sortKey) {
      setDirection((current) => (current === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(nextKey);
      setDirection(nextKey === 'name' ? 'asc' : 'desc');
    }
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col font-sans">
      <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur-md px-4 py-3 sticky top-0 z-30">
        <div className="mx-auto flex max-w-[1480px] items-center justify-between gap-4">
          <Link
            to="/"
            className="flex items-center gap-2 text-xs font-semibold text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Tactical Builder</span>
          </Link>
          <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            Player Lab · Lazy Tactic Evaluation
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-[1480px] w-full px-4 py-6 sm:px-6 flex-1">
        <section className="border-b border-slate-800 pb-6">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
            Scout Worksheet / Tactic Fit
          </p>
          <div className="mt-2.5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
                Siapa yang cocok untuk pekerjaan taktik ini?
              </h1>
              <p className="mt-2 max-w-3xl text-xs sm:text-sm leading-relaxed text-slate-400">
                Fit diurutkan untuk 11 slot aktif—bukan rating pemain universal. Klik pemain untuk ledger yang dapat ditelusuri, bukti yang belum tersedia, dan demand role dari mentality serta team instructions.
              </p>
            </div>
            {state && (
              <div className="grid grid-cols-3 overflow-hidden rounded-lg border border-slate-700/80 bg-slate-800/80 text-center text-xs divide-x divide-slate-700/80 shrink-0">
                <Stat value={state.players.length} label="squad" />
                <Stat value={state.slots.length} label="slots" />
                <Stat value={result?.natural.length ?? 0} label="eligible" />
              </div>
            )}
          </div>
        </section>

        {status === 'loading' && <LoadingState />}
        {status === 'error' && <SetupState message={message} />}

        {status === 'ready' && result && state && (
          <>
            {message && (
              <p className="mt-4 rounded-lg border border-amber-800/40 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
                {message}
              </p>
            )}

            <section className="mt-5 grid gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 sm:p-4 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <p className="text-xs font-semibold text-slate-200">{state.squadName}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {sourceLabel} • {state.currentFormationId} • Total minutes are a role-minutes proxy when present.
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-700/80 bg-slate-800/60 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 transition-colors">
                <input
                  type="checkbox"
                  checked={showExperimental}
                  onChange={(event) => toggleExperimental(event.target.checked)}
                  className="h-4 w-4 accent-emerald-500 rounded"
                />
                <FlaskConical className="h-4 w-4 text-emerald-400" />
                <span>Show experimental transfers ({experimental.length})</span>
              </label>
            </section>

            {!visibleRows.length && (
              <SetupState
                message={
                  experimental.length
                    ? 'Tidak ada kandidat natural untuk slot aktif. Aktifkan experimental transfers untuk melihat kandidat transfer yang lolos ambang.'
                    : 'Tidak ada kandidat untuk slot yang aktif. Kembali ke builder dan periksa posisi, role, serta duty setiap slot.'
                }
              />
            )}

            {visibleRows.length > 0 && (
              <section className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,.75fr)]">
                <div className="space-y-5">
                  {naturalRows.length > 0 && (
                    <PlayerTable
                      title="Natural-position shortlist"
                      description="Only players whose imported position is natural/mirrored for an active slot."
                      rows={naturalRows}
                      players={state.players}
                      selectedKey={candidateKey(selected)}
                      sortKey={sortKey}
                      direction={direction}
                      onSort={setSort}
                      onSelect={setSelectedKey}
                    />
                  )}
                  {showExperimental && (
                    <PlayerTable
                      title="Experimental transfer candidates"
                      description="Opt-in only. These candidates clear the transfer eligibility thresholds, but carry an explicit familiarity risk."
                      rows={experimentalRows}
                      players={state.players}
                      selectedKey={candidateKey(selected)}
                      sortKey={sortKey}
                      direction={direction}
                      onSort={setSort}
                      onSelect={setSelectedKey}
                      experimental
                    />
                  )}
                </div>

                {selected ? (
                  <PlayerInspector row={selected} />
                ) : (
                  <SetupState message="Pilih satu pemain untuk membuka worksheet bukti." compact />
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="mt-8 flex min-h-64 flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-900/40 text-center p-6">
      <LoaderCircle className="h-6 w-6 animate-spin text-emerald-400" />
      <p className="mt-3 text-sm font-semibold text-slate-200">Menilai snapshot taktik aktif…</p>
      <p className="mt-1 text-xs text-slate-500">Evaluasi baru berjalan setelah halaman Player Lab dibuka.</p>
    </div>
  );
}

function SetupState({ message, compact = false }: { message: string; compact?: boolean }) {
  return (
    <section className={`${compact ? '' : 'mt-8'} rounded-xl border border-amber-800/40 bg-amber-950/20 p-5`}>
      <FileWarning className="h-5 w-5 text-amber-400" />
      <h2 className="mt-2 text-base font-bold text-slate-100">Player Lab perlu setup yang valid</h2>
      <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-slate-400">{message}</p>
      <Link
        to="/"
        className="mt-3.5 inline-flex rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors"
      >
        Kembali ke tactical builder
      </Link>
    </section>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="px-3.5 py-2.5">
      <b className="font-mono text-base font-bold text-slate-100">{value}</b>
      <small className="block text-[9.5px] uppercase tracking-wider text-slate-400 font-medium">{label}</small>
    </div>
  );
}

function PlayerTable({
  title,
  description,
  rows,
  players,
  selectedKey,
  sortKey,
  direction,
  onSort,
  onSelect,
  experimental = false,
}: {
  title: string;
  description: string;
  rows: PlayerLabRow[];
  players: StorageStateV2['players'];
  selectedKey: string;
  sortKey: PlayerLabSortKey;
  direction: Direction;
  onSort: (key: PlayerLabSortKey) => void;
  onSelect: (id: string) => void;
  experimental?: boolean;
}) {
  const headers: Array<[string, PlayerLabSortKey | null]> = [
    ['Player / natural positions', 'name'],
    ['Best slot / role-duty', null],
    ['Type', 'candidateType'],
    ['Formation fit', 'formationFit'],
    ['Attribute', 'attributeCapacity'],
    ['Adjusted perf.', 'adjustedPerformance'],
    ['Imported-data coverage', 'reliability'],
  ];

  return (
    <section
      className={`min-w-0 overflow-hidden rounded-xl border bg-slate-900/60 shadow-xs ${
        experimental ? 'border-purple-800/50' : 'border-slate-800'
      }`}
    >
      <div className="border-b border-slate-800 px-4 py-3.5">
        <h2 className="text-sm font-bold text-slate-100">{title}</h2>
        <p className="mt-0.5 text-[11px] text-slate-400">{description} Ties resolve by player name and ID.</p>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[1100px]">
          <div className="grid grid-cols-[minmax(180px,1.15fr)_minmax(165px,1fr)_90px_95px_90px_105px_150px] gap-3 px-4 py-2.5 text-left text-[9.5px] font-semibold uppercase tracking-wider text-slate-400 bg-slate-950/40 border-b border-slate-800">
            {headers.map(([label, key]) =>
              key ? (
                <button
                  key={label}
                  type="button"
                  onClick={() => onSort(key)}
                  className="flex items-center gap-1 text-left hover:text-slate-100 cursor-pointer transition-colors"
                >
                  <span>{label}</span>
                  {sortKey === key && (
                    <ChevronDown className={`h-3 w-3 ${direction === 'asc' ? 'rotate-180' : ''}`} />
                  )}
                </button>
              ) : (
                <span key={label}>{label}</span>
              )
            )}
          </div>

          {rows.map((row) => {
            const player = players.find((item) => item.id === row.playerId);
            const positions =
              player?.positions.map((item) => `${item.position} (${item.familiarity})`).join(', ') ?? 'Not exported';
            const isSelected = selectedKey === candidateKey(row);

            return (
              <button
                key={candidateKey(row)}
                type="button"
                onClick={() => onSelect(candidateKey(row))}
                className={`grid w-full grid-cols-[minmax(180px,1.15fr)_minmax(165px,1fr)_90px_95px_90px_105px_150px] gap-3 border-t border-slate-800/80 px-4 py-3 text-left text-xs transition-colors hover:bg-slate-800/40 focus-visible:bg-slate-800/60 focus-visible:outline-none cursor-pointer ${
                  isSelected ? 'bg-slate-800/60 border-l-2 border-emerald-400' : ''
                }`}
                aria-pressed={isSelected}
              >
                <div>
                  <b className="text-slate-100 font-semibold">{row.playerName}</b>
                  <p className="mt-0.5 text-[10px] text-slate-400">{positions}</p>
                </div>
                <div className="text-[10px] leading-4 text-slate-300">
                  <span className="font-medium text-slate-200">{row.bestSlot?.roleLabel ?? 'No eligible slot'}</span>
                  <br />
                  <span className="text-slate-500 font-mono">{row.bestSlot?.slotId}</span>
                </div>
                <span
                  className={`text-[10px] font-semibold uppercase font-mono ${
                    row.candidateType === 'experimental' ? 'text-purple-300' : 'text-emerald-400'
                  }`}
                >
                  {row.candidateType === 'experimental' ? `Exp −${row.bestSlot?.familiarityRisk ?? 0}` : 'Natural'}
                </span>
                <Metric value={row.formationFit} suffix="/100" strong />
                <Metric value={row.bestSlot?.attributeCapacity ?? null} suffix="%" />
                <Metric value={row.bestSlot?.performance.adjusted ?? null} suffix="%" />
                <div className="text-[10px] leading-4 text-slate-400">
                  <span className="text-slate-200 font-mono font-medium">
                    {Math.round((row.bestSlot?.performance.reliability ?? 0) * 100)}% conf.
                  </span>
                  <br />
                  Attr {Math.round((row.bestSlot?.attributeCoverage ?? 0) * 100)}% • Metric {Math.round((row.bestSlot?.performance.metricCoverage ?? 0) * 100)}%
                </div>
              </button>
            );
          })}

          {!rows.length && (
            <p className="border-t border-slate-800 px-4 py-5 text-xs text-slate-500">
              No eligible candidates in this group.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Metric({ value, suffix, strong = false }: { value: number | null; suffix: string; strong?: boolean }) {
  return (
    <span className={`font-mono text-xs ${strong ? 'font-bold text-emerald-400' : 'text-slate-300'}`}>
      {value === null ? '—' : `${Math.round(value)}${suffix}`}
    </span>
  );
}

function PlayerInspector({ row }: { row: PlayerLabRow }) {
  const slot = row.bestSlot;
  if (!slot) return null;
  const performance = slot.performance;

  return (
    <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 shadow-xs">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400 font-mono">
              Selected Worksheet
            </p>
            <h2 className="mt-1 text-xl font-bold text-slate-100">{row.playerName}</h2>
            <p className="mt-0.5 text-xs text-slate-400">Best use: {slot.roleLabel}</p>
          </div>
          <span className="rounded-lg border border-emerald-800/60 bg-emerald-950/60 px-3 py-1.5 font-mono text-base font-bold text-emerald-300">
            {Math.round(row.formationFit)}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[10px]">
          <EvidenceCell label="Attr. coverage" value={`${Math.round(slot.attributeCoverage * 100)}%`} />
          <EvidenceCell label="Metric coverage" value={`${Math.round(performance.metricCoverage * 100)}%`} />
          <EvidenceCell label="Reliability" value={`${Math.round(performance.reliability * 100)}%`} />
        </div>

        <p className="mt-3.5 rounded-lg border border-slate-700/80 bg-slate-800/50 p-2.5 text-[11px] leading-relaxed text-slate-300">
          <ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-emerald-400" />
          Performance: raw {format(performance.raw)} → adjusted {format(performance.adjusted)}.{' '}
          {performance.minutes === null
            ? 'No exported minutes; performance stays unknown.'
            : `${performance.minutes} minutes (${
                performance.minutesKind === 'total_minutes_proxy' ? 'total-minutes proxy' : 'role minutes'
              }).`}
        </p>
      </section>

      <Radar row={row} />
      <EvidenceDetails row={row} />

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 shadow-xs text-xs">
        <h3 className="text-xs font-bold text-slate-100 uppercase tracking-wider">Score ledger</h3>
        <p className="mt-0.5 text-[10.5px] text-slate-400">Displayed contributions reconcile to the formation fit.</p>
        <div className="mt-3 space-y-2">
          {slot.ledger.map((entry) => (
            <div key={entry.id} className="grid grid-cols-[1fr_auto] gap-2 border-b border-slate-800/80 pb-2 text-xs">
              <div>
                <b className="text-slate-200 font-semibold">{entry.label}</b>
                <p className="mt-0.5 text-[10px] text-slate-500">{entry.evidence}</p>
              </div>
              <span
                className={`font-mono font-medium ${
                  entry.value < 0 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {entry.value > 0 ? '+' : ''}
                {entry.value.toFixed(1)}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-3 flex justify-between font-mono text-xs font-bold pt-1">
          <span className="text-slate-300">Total</span>
          <span className="text-emerald-400">{row.formationFit.toFixed(1)}</span>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs shadow-xs space-y-3">
        <h3 className="font-bold text-slate-100 uppercase tracking-wider text-[11px]">Why this role changes with tactic</h3>
        <ul className="space-y-1.5 leading-relaxed text-slate-400">
          {slot.demand.explanation.map((note) => (
            <li key={note}>• {note}</li>
          ))}
        </ul>
        {slot.compensationNotes.length > 0 && (
          <div className="border-t border-slate-800 pt-2.5">
            <b className="text-amber-200">Compensation / support notes</b>
            <ul className="mt-1.5 space-y-1 leading-relaxed text-amber-200/80">
              {slot.compensationNotes.map((note) => (
                <li key={note}>• {note}</li>
              ))}
            </ul>
          </div>
        )}
        {performance.missingMetrics.length > 0 && (
          <p className="border-t border-slate-800 pt-2.5 text-amber-200">
            Missing role metrics: {performance.missingMetrics.join(', ')}. They are not treated as zero.
          </p>
        )}
        {row.alternatives.length > 0 && (
          <p className="border-t border-slate-800 pt-2.5 text-slate-400">
            Other active slots:{' '}
            {row.alternatives
              .slice(0, 3)
              .map((alternative) => `${alternative.roleLabel} (${Math.round(alternative.fit)})`)
              .join(' · ')}
          </p>
        )}
      </section>
    </aside>
  );
}

function EvidenceDetails({ row }: { row: PlayerLabRow }) {
  const slot = row.bestSlot!;
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs shadow-xs">
      <h3 className="text-xs font-bold text-slate-100 uppercase tracking-wider">Auditable evidence</h3>
      <p className="mt-0.5 text-[10.5px] text-slate-400">
        Observed values, demand importance, baseline/opportunity proxy, and visible contribution. Missing values never become zero.
      </p>
      <EvidenceTable
        title="Role attributes"
        headers={['Attribute', 'Observed', 'Importance / weight', 'Normalised', 'Contribution']}
        rows={slot.attributeEvidence.map((item) => [
          item.id,
          item.observed === null ? 'Unknown' : String(item.observed),
          `${item.importance} / ${item.demandWeight}`,
          format(item.normalized),
          format(item.contribution),
          item.note,
        ])}
      />
      <EvidenceTable
        title="Role performance metrics"
        headers={['Metric', 'Observed', 'Baseline', 'Adj. / reliability', 'Contribution']}
        rows={slot.performance.contributions.map((item) => [
          item.label,
          item.observed === null ? 'Missing' : format(item.observed),
          format(item.baseline),
          item.adjusted === null
            ? `Unknown / ${format(item.reliability)}`
            : `${format(item.adjusted)} / ${format(item.reliability)}`,
          format(item.contribution),
          item.proxyNote,
        ])}
      />
      <EvidenceTable
        title="Active tactic demand"
        headers={['Axis', 'Player', 'Demand', 'Compatibility', 'Contribution']}
        rows={slot.demandEvidence.map((item) => [
          AXIS_LABELS[item.axis],
          format(item.player),
          format(item.demand),
          format(item.compatibility),
          format(item.contribution),
          item.missing ? 'No player axis evidence available.' : undefined,
        ])}
      />
    </section>
  );
}

function EvidenceTable({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string[];
  rows: Array<[string, string, string, string, string, string?]>;
}) {
  return (
    <div className="mt-4 overflow-x-auto">
      <h4 className="mb-1.5 font-semibold text-slate-200 text-xs">{title}</h4>
      <table className="w-full min-w-[500px] border-collapse text-left text-[10px]">
        <thead className="border-y border-slate-800 text-slate-400 bg-slate-950/40">
          <tr>
            {headers.map((header) => (
              <th key={header} className="px-2 py-1.5 font-semibold">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, observed, baseline, adjusted, contribution, note]) => (
            <tr key={label} className="border-b border-slate-800/60 align-top text-slate-300 hover:bg-slate-800/30">
              <td className="px-2 py-1.5 font-medium text-slate-200">
                {label}
                {note && <span className="mt-0.5 block text-[9px] font-normal leading-4 text-amber-200">{note}</span>}
              </td>
              <td className="px-2 py-1.5 font-mono">{observed}</td>
              <td className="px-2 py-1.5 font-mono">{baseline}</td>
              <td className="px-2 py-1.5 font-mono">{adjusted}</td>
              <td className="px-2 py-1.5 font-mono font-medium text-emerald-400">{contribution}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EvidenceCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-2">
      <b className="font-mono text-xs font-bold text-slate-100">{value}</b>
      <span className="mt-0.5 block text-[8.5px] uppercase tracking-wide text-slate-500">{label}</span>
    </div>
  );
}

function format(value: number | null) {
  return value === null ? '—' : value.toFixed(1);
}

function Radar({ row }: { row: PlayerLabRow }) {
  const points = (values: Record<RadarAxis, number | null>) =>
    RADAR_AXES.map((axis, index) => {
      const angle = -Math.PI / 2 + (index * Math.PI) / 3;
      const radius = ((values[axis] ?? 0) / 100) * 74;
      return `${100 + Math.cos(angle) * radius},${100 + Math.sin(angle) * radius}`;
    }).join(' ');

  const outer = RADAR_AXES.map((_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI) / 3;
    return `${100 + Math.cos(angle) * 74},${100 + Math.sin(angle) * 74}`;
  }).join(' ');

  const cohort = Object.fromEntries(
    RADAR_AXES.map((axis) => [axis, row.radar.cohortMedian[axis]])
  ) as Record<RadarAxis, number | null>;

  const summary = RADAR_AXES.map(
    (axis) =>
      `${AXIS_LABELS[axis]}: player ${
        row.radar.player[axis] === null ? 'unknown' : Math.round(row.radar.player[axis] ?? 0)
      }, cohort ${
        row.radar.cohortMedian[axis] === null ? 'unknown' : Math.round(row.radar.cohortMedian[axis] ?? 0)
      }, demand ${Math.round(row.radar.demand[axis])}`
  ).join('. ');

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 shadow-xs">
      <h3 className="text-xs font-bold text-slate-100 uppercase tracking-wider">Behavior radar</h3>
      <p className="mt-0.5 text-[10.5px] text-slate-400">Explanatory only; it does not add hidden points to fit.</p>
      <svg
        className="mx-auto mt-2 h-52 w-full max-w-[280px]"
        viewBox="0 0 200 200"
        role="img"
        aria-label={`Six-axis comparison. ${summary}`}
      >
        <title>Player, same-slot cohort, and role demand behavior comparison</title>
        <polygon points={outer} fill="none" stroke="#334155" strokeWidth="1" />
        <polygon points={points(row.radar.demand)} fill="#a855f7" fillOpacity=".12" stroke="#a855f7" strokeWidth="1.5" />
        <polygon points={points(cohort)} fill="#64748b" fillOpacity=".16" stroke="#94a3b8" strokeWidth="1.5" />
        <polygon points={points(row.radar.player)} fill="#10b981" fillOpacity=".2" stroke="#34d399" strokeWidth="2" />
        {RADAR_AXES.map((axis, index) => {
          const angle = -Math.PI / 2 + (index * Math.PI) / 3;
          return (
            <text
              key={axis}
              x={100 + Math.cos(angle) * 92}
              y={104 + Math.sin(angle) * 92}
              textAnchor="middle"
              className="fill-slate-400 text-[7px]"
            >
              {index + 1}
            </text>
          );
        })}
      </svg>
      <div className="mt-2 grid grid-cols-3 gap-2 text-[10px] text-center font-medium">
        <span className="text-emerald-400">● Player</span>
        <span className="text-slate-400">● Cohort median</span>
        <span className="text-purple-400">● Role demand</span>
      </div>
      <ol className="mt-3 grid gap-1 text-[10px] leading-4 text-slate-400">
        {RADAR_AXES.map((axis, index) => (
          <li key={axis}>
            {index + 1}. {AXIS_LABELS[axis]} — axis evidence {Math.round(row.radar.confidence[axis] * 100)}%
          </li>
        ))}
      </ol>
    </section>
  );
}
