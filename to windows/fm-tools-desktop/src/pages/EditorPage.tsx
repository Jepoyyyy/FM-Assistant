import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Header } from '../components/Header';
import { TransferLoanPanel } from '../components/TransferLoanPanel';
import {
  ATTRIBUTE_LABELS,
  HIDDEN_PERSONALITY_KEYS,
  HIDDEN_PLAYING_KEYS,
  POSITION_CA_WEIGHTS,
  calculateCaFromAttributes,
  distributeAttributesForTargetCa,
} from '../engine/caCalculator';
import type {
  AttributeDistributionChange,
} from '../engine/caCalculator';
import type {
  EditorClubOption,
  EditorNationOption,
  LivePlayerEditorState,
  Player,
  PlayerEditorPatchPayload,
  Position,
} from '../types';

type TabId = 'attributes' | 'condition' | 'nationality' | 'transfer';

interface Draft {
  ca: number;
  pa: number;
  condition: number;
  sharpness: number;
  jadedness: number;
  attributes: Record<string, number>;
  personality: Record<string, number>;
  positions: Record<string, number>;
  primaryNationPtr: number;
  secondNationPtrs: number[];
  hgnNationPtrs: number[];
  hgcClubPtrs: number[];
  intCaps: number;
  intGoals: number;
  u21Caps: number;
  u21Goals: number;
  clearForeignCapRelations: boolean;
}

interface Banner {
  kind: 'success' | 'error';
  text: string;
}

const ATTRIBUTE_GROUPS: Array<{ title: string; keys: string[] }> = [
  {
    title: 'Technical',
    keys: [
      'corners', 'crossing', 'dribbling', 'finishing', 'firstTouch', 'freeKickTaking',
      'heading', 'longShots', 'longThrows', 'marking', 'passing', 'penaltyTaking',
      'tackling', 'technique',
    ],
  },
  {
    title: 'Mental',
    keys: [
      'aggression', 'anticipation', 'bravery', 'composure', 'concentration', 'decisions',
      'determination', 'flair', 'leadership', 'offTheBall', 'positioning', 'teamwork',
      'vision', 'workRate',
    ],
  },
  {
    title: 'Physical',
    keys: [
      'acceleration', 'agility', 'balance', 'jumpingReach', 'naturalFitness', 'pace',
      'stamina', 'strength', 'leftFoot', 'rightFoot',
    ],
  },
  {
    title: 'Goalkeeping',
    keys: [
      'aerialReach', 'commandOfArea', 'communication', 'eccentricity', 'handling',
      'kicking', 'oneOnOnes', 'tendencyToPunch', 'reflexes', 'rushingOut', 'throwing',
    ],
  },
];

const POSITION_ORDER = [
  'GK', 'SW', 'DL', 'DC', 'DR', 'WBL', 'WBR', 'DM', 'ML', 'MC', 'MR', 'AML', 'AMC', 'AMR', 'STC',
];

function labelFor(key: string): string {
  return ATTRIBUTE_LABELS[key] ?? key;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function normalizeEditorPosition(raw: string): Position {
  const upper = (raw || '').toUpperCase();
  if (upper === 'ST') return 'STC';
  if (upper === 'SW') return 'DC';
  if (upper in POSITION_CA_WEIGHTS) return upper as Position;
  return 'MC';
}

function draftFromState(state: LivePlayerEditorState): Draft {
  return {
    ca: state.ca,
    pa: state.pa,
    condition: state.condition,
    sharpness: state.sharpness,
    jadedness: state.jadedness,
    attributes: { ...state.attributes },
    personality: { ...state.personality },
    positions: { ...state.positions },
    primaryNationPtr: state.primaryNationPtr,
    secondNationPtrs: state.secondNationalities.map((e) => e.targetPtr),
    hgnNationPtrs: state.hgnNations.map((e) => e.targetPtr),
    hgcClubPtrs: state.hgcClubs.map((e) => e.targetPtr),
    intCaps: state.intCaps,
    intGoals: state.intGoals,
    u21Caps: state.u21Caps,
    u21Goals: state.u21Goals,
    clearForeignCapRelations: false,
  };
}

function diffRecord(
  base: Record<string, number>,
  next: Record<string, number>
): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(next)) {
    if (k in base && base[k] !== v) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sameArray(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function buildEditorPatch(
  live: LivePlayerEditorState,
  draft: Draft
): PlayerEditorPatchPayload | null {
  const payload: PlayerEditorPatchPayload = { uid: live.uid, hintPersonAddress: live.personAddress };
  let changed = false;
  const mark = () => {
    changed = true;
  };
  if (draft.ca !== live.ca) { payload.ca = draft.ca; mark(); }
  if (draft.pa !== live.pa) { payload.pa = draft.pa; mark(); }
  if (draft.condition !== live.condition) { payload.condition = draft.condition; mark(); }
  if (draft.sharpness !== live.sharpness) { payload.sharpness = draft.sharpness; mark(); }
  if (draft.jadedness !== live.jadedness) { payload.jadedness = draft.jadedness; mark(); }
  const attrs = diffRecord(live.attributes, draft.attributes);
  if (attrs) { payload.attributesPatch = attrs; mark(); }
  const pers = diffRecord(live.personality, draft.personality);
  if (pers) { payload.personalityPatch = pers; mark(); }
  const pos = diffRecord(live.positions, draft.positions);
  if (pos) { payload.positionsPatch = pos; mark(); }
  if (draft.intCaps !== live.intCaps) { payload.intCaps = draft.intCaps; mark(); }
  if (draft.intGoals !== live.intGoals) { payload.intGoals = draft.intGoals; mark(); }
  if (draft.u21Caps !== live.u21Caps) { payload.u21Caps = draft.u21Caps; mark(); }
  if (draft.u21Goals !== live.u21Goals) { payload.u21Goals = draft.u21Goals; mark(); }
  if (draft.primaryNationPtr !== live.primaryNationPtr) {
    payload.primaryNationPtr = draft.primaryNationPtr;
    mark();
  }
  if (!sameArray(draft.secondNationPtrs, live.secondNationalities.map((e) => e.targetPtr))) {
    payload.secondNationPtrs = draft.secondNationPtrs;
    mark();
  }
  if (!sameArray(draft.hgnNationPtrs, live.hgnNations.map((e) => e.targetPtr))) {
    payload.hgnNationPtrs = draft.hgnNationPtrs;
    mark();
  }
  if (!sameArray(draft.hgcClubPtrs, live.hgcClubs.map((e) => e.targetPtr))) {
    payload.hgcClubPtrs = draft.hgcClubPtrs;
    mark();
  }
  if (draft.clearForeignCapRelations) {
    payload.clearForeignCapRelations = true;
    mark();
  }
  return changed ? payload : null;
}

interface NumFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  modified: boolean;
  onChange: (v: number) => void;
  disabled?: boolean;
}

function NumField({ label, value, min, max, modified, onChange, disabled }: NumFieldProps) {
  return (
    <label
      className={`flex items-center justify-between gap-2 rounded px-2 py-1 text-xs border ${
        modified
          ? 'border-amber-400/70 bg-amber-500/10 text-amber-200'
          : 'border-slate-700/60 bg-slate-900/40 text-slate-300'
      }`}
    >
      <span className="truncate">{label}</span>
      <input
        type="number"
        aria-label={label}
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isNaN(n)) return;
          onChange(clamp(n, min, max));
        }}
        className="w-16 rounded bg-slate-950 border border-slate-700 px-1 py-0.5 text-right font-mono text-slate-100"
      />
    </label>
  );
}

export default function EditorPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const uidParam = searchParams.get('uid');
  const uid = uidParam && !Number.isNaN(Number(uidParam)) ? Number(uidParam) : null;
  const api = typeof window !== 'undefined' ? window.desktopAPI : undefined;

  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Player[]>([]);
  const [nations, setNations] = useState<EditorNationOption[]>([]);
  const [clubs, setClubs] = useState<EditorClubOption[]>([]);
  const [liveState, setLiveState] = useState<LivePlayerEditorState | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<TabId>('attributes');
  const [autoSync, setAutoSync] = useState(true);
  const [deltas, setDeltas] = useState<AttributeDistributionChange[]>([]);
  const [achievedCa, setAchievedCa] = useState<number | null>(null);
  const [caNotice, setCaNotice] = useState<{ from: number; to: number } | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [clubFilter, setClubFilter] = useState('');

  const resetFromState = useCallback((state: LivePlayerEditorState) => {
    setLiveState(state);
    setDraft(draftFromState(state));
    setDeltas([]);
    setAchievedCa(null);
    setCaNotice(null);
  }, []);

  // Nations / clubs loaded once.
  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    api.listEditorNations().then((n) => { if (!cancelled) setNations(n); }).catch(() => undefined);
    api.listEditorClubs().then((c) => { if (!cancelled) setClubs(c); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [api]);

  // Player search.
  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    const handle = setTimeout(() => {
      Promise.resolve(api.getAllDatabasePlayers({ search, limit: 40 }))
        .then((r) => { if (!cancelled) setResults(r?.players ?? []); })
        .catch(() => { if (!cancelled) setResults([]); });
    }, 200);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [api, search]);

  // Load selected player.
  useEffect(() => {
    if (!api || uid === null) {
      setLiveState(null);
      setDraft(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setBanner(null);
    api
      .getPlayerEditorState(uid)
      .then((state) => {
        if (cancelled) return;
        if (state) resetFromState(state);
        else {
          setLiveState(null);
          setDraft(null);
          setBanner({ kind: 'error', text: `Player UID ${uid} not found in live memory.` });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLiveState(null);
        setDraft(null);
        setBanner({ kind: 'error', text: String(err?.message ?? err) });
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [api, uid, resetFromState]);

  const pos = useMemo(
    () => normalizeEditorPosition(liveState?.primaryPosition ?? ''),
    [liveState?.primaryPosition]
  );

  const patch = useMemo(
    () => (liveState && draft ? buildEditorPatch(liveState, draft) : null),
    [liveState, draft]
  );
  const dirty = patch !== null;

  const nationName = useCallback(
    (ptr: number) => nations.find((n) => n.nationPtr === ptr)?.name ?? `0x${ptr.toString(16)}`,
    [nations]
  );
  const clubName = useCallback(
    (ptr: number) => clubs.find((c) => c.clubPtr === ptr)?.name ?? `0x${ptr.toString(16)}`,
    [clubs]
  );

  const updateDraft = (fn: (d: Draft) => Draft) => {
    setDraft((d) => (d ? fn(d) : d));
  };

  const onCaChange = (value: number) => {
    if (!liveState) return;
    const newCa = clamp(value, 1, 200);
    if (autoSync) {
      const res = distributeAttributesForTargetCa(liveState.ca, newCa, liveState.attributes, pos);
      setDeltas(res.changes);
      setAchievedCa(res.achievedCa);
      setCaNotice(null);
      updateDraft((d) => ({
        ...d,
        ca: newCa,
        attributes: { ...liveState.attributes, ...res.updatedAttributes },
      }));
    } else {
      updateDraft((d) => ({ ...d, ca: newCa }));
    }
  };

  const onAttrChange = (key: string, value: number) => {
    if (!liveState || !draft) return;
    const nextAttrs = { ...draft.attributes, [key]: clamp(value, 1, 20) };
    const calc = calculateCaFromAttributes(liveState.ca, liveState.attributes, nextAttrs, pos);
    const nextCa = clamp(calc.calculatedCa, 1, 200);
    setDeltas([]);
    setAchievedCa(null);
    setCaNotice({ from: liveState.ca, to: nextCa });
    setDraft({ ...draft, attributes: nextAttrs, ca: nextCa });
  };

  const selectPlayer = (playerUid: number) => {
    setSearchParams({ uid: String(playerUid) });
  };

  const handleApply = async () => {
    if (!api || !patch || busy) return;
    setBusy(true);
    try {
      const result = await api.applyPlayerEditorPatch(patch);
      if (result.success) {
        if (result.state) resetFromState(result.state);
        setBanner({ kind: 'success', text: result.message || `Applied ${result.patchedFieldsCount} field(s).` });
      } else {
        setBanner({ kind: 'error', text: result.message || 'Patch failed.' });
      }
    } catch (err) {
      setBanner({ kind: 'error', text: String((err as Error)?.message ?? err) });
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!api || !liveState || busy) return;
    setBusy(true);
    try {
      const result = await api.revertPlayerEditorPatch(liveState.uid);
      if (result.success) {
        if (result.state) resetFromState(result.state);
        setBanner({ kind: 'success', text: result.message || 'Reverted last patch.' });
      } else {
        setBanner({ kind: 'error', text: result.message || 'Revert failed.' });
      }
    } catch (err) {
      setBanner({ kind: 'error', text: String((err as Error)?.message ?? err) });
    } finally {
      setBusy(false);
    }
  };

  const handleReset = () => {
    if (liveState) resetFromState(liveState);
  };

  const tabBtn = (id: TabId, label: string) => (
    <button
      key={id}
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors ${
        tab === id
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
          : 'bg-slate-900/60 text-slate-400 border-slate-700 hover:text-slate-200'
      }`}
    >
      {label}
    </button>
  );

  const renderAttributeSection = (title: string, keys: string[]) => {
    if (!liveState || !draft) return null;
    const present = keys.filter((k) => k in draft.attributes);
    if (present.length === 0) return null;
    return (
      <section key={title} className="space-y-1.5">
        <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</h4>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-1.5">
          {present.map((k) => (
            <NumField
              key={k}
              label={labelFor(k)}
              value={draft.attributes[k]}
              min={1}
              max={20}
              modified={draft.attributes[k] !== liveState.attributes[k]}
              onChange={(v) => onAttrChange(k, v)}
            />
          ))}
        </div>
      </section>
    );
  };

  const renderAttributesTab = () => {
    if (!liveState || !draft) return null;
    const hiddenPlaying = HIDDEN_PLAYING_KEYS.map((h) => h.key).filter((k) => k in draft.attributes);
    const personalityKeys = HIDDEN_PERSONALITY_KEYS.map((h) => h.key).filter((k) => k in draft.personality);
    const positionKeys = POSITION_ORDER.filter((k) => k in draft.positions);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <NumField
            label="Current Ability"
            value={draft.ca}
            min={1}
            max={200}
            modified={draft.ca !== liveState.ca}
            onChange={onCaChange}
          />
          <NumField
            label="Potential Ability"
            value={draft.pa}
            min={1}
            max={200}
            modified={draft.pa !== liveState.pa}
            onChange={(v) => updateDraft((d) => ({ ...d, pa: v }))}
          />
          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
            />
            Auto-sync attributes with CA
          </label>
        </div>

        {caNotice && (
          <div data-testid="ca-recalc-notice" className="text-xs text-sky-300">
            CA recalculated: {caNotice.from} -&gt; {caNotice.to}
          </div>
        )}
        {achievedCa !== null && (
          <div data-testid="ca-achieved" className="text-xs text-emerald-300">
            Achieved CA {achievedCa}
          </div>
        )}
        {deltas.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {deltas.map((c) => (
              <span
                key={c.key}
                data-testid="attr-delta-badge"
                className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300 font-mono"
              >
                {c.label} {c.oldVal} -&gt; {c.newVal} ({c.delta > 0 ? '+' : ''}{c.delta})
              </span>
            ))}
          </div>
        )}

        {ATTRIBUTE_GROUPS.map((g) => renderAttributeSection(g.title, g.keys))}

        {hiddenPlaying.length > 0 && (
          <section className="space-y-1.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Hidden Playing</h4>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-1.5">
              {hiddenPlaying.map((k) => (
                <NumField
                  key={k}
                  label={labelFor(k)}
                  value={draft.attributes[k]}
                  min={1}
                  max={20}
                  modified={draft.attributes[k] !== liveState.attributes[k]}
                  onChange={(v) => onAttrChange(k, v)}
                />
              ))}
            </div>
          </section>
        )}

        {personalityKeys.length > 0 && (
          <section className="space-y-1.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Personality</h4>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-1.5">
              {personalityKeys.map((k) => (
                <NumField
                  key={k}
                  label={`Personality ${labelFor(k)}`}
                  value={draft.personality[k]}
                  min={1}
                  max={20}
                  modified={draft.personality[k] !== liveState.personality[k]}
                  onChange={(v) =>
                    updateDraft((d) => ({ ...d, personality: { ...d.personality, [k]: v } }))
                  }
                />
              ))}
            </div>
          </section>
        )}

        {positionKeys.length > 0 && (
          <section className="space-y-1.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Positions</h4>
            <div className="grid grid-cols-3 lg:grid-cols-5 gap-1.5">
              {positionKeys.map((k) => (
                <NumField
                  key={k}
                  label={`Position ${k}`}
                  value={draft.positions[k]}
                  min={1}
                  max={20}
                  modified={draft.positions[k] !== liveState.positions[k]}
                  onChange={(v) =>
                    updateDraft((d) => ({ ...d, positions: { ...d.positions, [k]: v } }))
                  }
                />
              ))}
            </div>
          </section>
        )}
      </div>
    );
  };

  const renderConditionTab = () => {
    if (!liveState || !draft) return null;
    return (
      <div className="space-y-3 max-w-md">
        <NumField
          label="Condition %"
          value={draft.condition}
          min={0}
          max={100}
          modified={draft.condition !== liveState.condition}
          onChange={(v) => updateDraft((d) => ({ ...d, condition: v }))}
        />
        <NumField
          label="Sharpness %"
          value={draft.sharpness}
          min={0}
          max={100}
          modified={draft.sharpness !== liveState.sharpness}
          onChange={(v) => updateDraft((d) => ({ ...d, sharpness: v }))}
        />
        <NumField
          label="Jadedness"
          value={draft.jadedness}
          min={-2000}
          max={2000}
          modified={draft.jadedness !== liveState.jadedness}
          onChange={(v) => updateDraft((d) => ({ ...d, jadedness: v }))}
        />
        <button
          onClick={() => updateDraft((d) => ({ ...d, condition: 100, sharpness: 100, jadedness: 0 }))}
          className="px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30"
        >
          Max Match Ready
        </button>
      </div>
    );
  };

  const renderChips = (
    ptrs: number[],
    nameOf: (ptr: number) => string,
    testId: string,
    onRemove: (ptr: number) => void
  ) => (
    <div className="flex flex-wrap gap-1.5">
      {ptrs.length === 0 && <span className="text-xs text-slate-500">None</span>}
      {ptrs.map((ptr) => (
        <span
          key={ptr}
          data-testid={testId}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-xs text-slate-200"
        >
          {nameOf(ptr)}
          <button
            aria-label={`Remove ${nameOf(ptr)}`}
            onClick={() => onRemove(ptr)}
            className="text-slate-400 hover:text-red-400"
          >
            ×
          </button>
        </span>
      ))}
    </div>
  );

  const renderNationalityTab = () => {
    if (!liveState || !draft) return null;
    const secondChoices = nations.filter(
      (n) => n.nationPtr !== draft.primaryNationPtr && !draft.secondNationPtrs.includes(n.nationPtr)
    );
    const hgnChoices = nations.filter((n) => !draft.hgnNationPtrs.includes(n.nationPtr));
    const needle = clubFilter.trim().toLowerCase();
    const clubChoices = clubs
      .filter((c) => !draft.hgcClubPtrs.includes(c.clubPtr))
      .filter(
        (c) =>
          !needle ||
          c.name.toLowerCase().includes(needle) ||
          c.shortName.toLowerCase().includes(needle)
      )
      .slice(0, 30);
    const selectCls =
      'rounded bg-slate-950 border border-slate-700 px-2 py-1 text-xs text-slate-100';
    return (
      <div className="space-y-5">
        <div className="inline-block px-2 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-[11px] text-slate-300 font-mono">
          Slots: {liveState.vec1Count} / {liveState.vec1Capacity}
        </div>

        <section className="space-y-1.5">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Primary Nation</h4>
          <select
            aria-label="Primary nation"
            value={draft.primaryNationPtr}
            onChange={(e) => updateDraft((d) => ({ ...d, primaryNationPtr: Number(e.target.value) }))}
            className={selectCls}
          >
            {!nations.some((n) => n.nationPtr === draft.primaryNationPtr) && (
              <option value={draft.primaryNationPtr}>{liveState.primaryNationName}</option>
            )}
            {nations.map((n) => (
              <option key={n.nationPtr} value={n.nationPtr}>{n.name}</option>
            ))}
          </select>
        </section>

        <section className="space-y-1.5">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Second Nationalities</h4>
          {renderChips(draft.secondNationPtrs, nationName, 'second-nation-chip', (ptr) =>
            updateDraft((d) => ({ ...d, secondNationPtrs: d.secondNationPtrs.filter((p) => p !== ptr) }))
          )}
          <select
            aria-label="Add second nationality"
            value=""
            onChange={(e) => {
              const ptr = Number(e.target.value);
              if (!ptr) return;
              updateDraft((d) => ({ ...d, secondNationPtrs: [...d.secondNationPtrs, ptr] }));
            }}
            className={selectCls}
          >
            <option value="">+ Add nationality…</option>
            {secondChoices.map((n) => (
              <option key={n.nationPtr} value={n.nationPtr}>{n.name}</option>
            ))}
          </select>
        </section>

        <section className="space-y-1.5">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Homegrown Nations (HGN)</h4>
          {renderChips(draft.hgnNationPtrs, nationName, 'hgn-chip', (ptr) =>
            updateDraft((d) => ({ ...d, hgnNationPtrs: d.hgnNationPtrs.filter((p) => p !== ptr) }))
          )}
          <select
            aria-label="Add homegrown nation"
            value=""
            onChange={(e) => {
              const ptr = Number(e.target.value);
              if (!ptr) return;
              updateDraft((d) => ({ ...d, hgnNationPtrs: [...d.hgnNationPtrs, ptr] }));
            }}
            className={selectCls}
          >
            <option value="">+ Add homegrown nation…</option>
            {hgnChoices.map((n) => (
              <option key={n.nationPtr} value={n.nationPtr}>{n.name}</option>
            ))}
          </select>
        </section>

        <section className="space-y-1.5">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Homegrown Clubs (HGC)</h4>
          {renderChips(draft.hgcClubPtrs, clubName, 'hgc-chip', (ptr) =>
            updateDraft((d) => ({ ...d, hgcClubPtrs: d.hgcClubPtrs.filter((p) => p !== ptr) }))
          )}
          <div className="flex gap-2">
            <input
              aria-label="Filter clubs"
              placeholder="Filter clubs…"
              value={clubFilter}
              onChange={(e) => setClubFilter(e.target.value)}
              className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-xs text-slate-100"
            />
            <select
              aria-label="Add homegrown club"
              value=""
              onChange={(e) => {
                const ptr = Number(e.target.value);
                if (!ptr) return;
                updateDraft((d) => ({ ...d, hgcClubPtrs: [...d.hgcClubPtrs, ptr] }));
              }}
              className={selectCls}
            >
              <option value="">+ Add club…</option>
              {clubChoices.map((c) => (
                <option key={c.clubPtr} value={c.clubPtr}>{c.name}</option>
              ))}
            </select>
          </div>
        </section>

        <section className="space-y-1.5">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">International Record</h4>
          <div className="grid grid-cols-2 gap-1.5 max-w-md">
            <NumField label="Int Caps" value={draft.intCaps} min={0} max={255} modified={draft.intCaps !== liveState.intCaps}
              onChange={(v) => updateDraft((d) => ({ ...d, intCaps: v }))} />
            <NumField label="Int Goals" value={draft.intGoals} min={0} max={255} modified={draft.intGoals !== liveState.intGoals}
              onChange={(v) => updateDraft((d) => ({ ...d, intGoals: v }))} />
            <NumField label="U21 Caps" value={draft.u21Caps} min={0} max={255} modified={draft.u21Caps !== liveState.u21Caps}
              onChange={(v) => updateDraft((d) => ({ ...d, u21Caps: v }))} />
            <NumField label="U21 Goals" value={draft.u21Goals} min={0} max={255} modified={draft.u21Goals !== liveState.u21Goals}
              onChange={(v) => updateDraft((d) => ({ ...d, u21Goals: v }))} />
          </div>
          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={draft.clearForeignCapRelations}
              onChange={(e) => updateDraft((d) => ({ ...d, clearForeignCapRelations: e.target.checked }))}
            />
            Clear Foreign Cap/Eligibility Lock (0x6808)
          </label>
        </section>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-200 flex flex-col">
      <Header />
      <main className="flex-1 flex gap-4 p-4 max-w-[1600px] w-full mx-auto">
        <aside className="w-64 shrink-0 space-y-2">
          <input
            aria-label="Search players"
            placeholder="Search players…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
          />
          <div className="max-h-[75vh] overflow-y-auto space-y-1">
            {results
              .filter((p) => typeof p.uid === 'number')
              .map((p) => (
                <button
                  key={p.id}
                  onClick={() => selectPlayer(p.uid as number)}
                  className={`w-full text-left px-2 py-1 rounded text-xs border ${
                    p.uid === uid
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      : 'bg-slate-900/50 border-slate-800 hover:border-slate-600 text-slate-300'
                  }`}
                >
                  {p.name}
                  <span className="ml-1 text-slate-500 font-mono">#{p.uid}</span>
                </button>
              ))}
          </div>
        </aside>

        <section className="flex-1 min-w-0 space-y-3">
          {!api && (
            <div className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              Desktop API unavailable
            </div>
          )}
          {api && uid === null && (
            <div className="text-sm text-slate-500">Select a player from the list to edit live memory.</div>
          )}
          {loading && <div className="text-sm text-slate-500">Loading…</div>}

          {banner && (
            <div
              role="status"
              data-testid="editor-banner"
              className={`rounded px-3 py-2 text-xs border ${
                banner.kind === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/40 text-red-300'
              }`}
            >
              {banner.text}
            </div>
          )}

          {liveState && draft && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-700 bg-slate-900/60 px-4 py-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-100">{liveState.fullName}</h2>
                  <div className="text-xs text-slate-400">
                    {liveState.clubName} · {liveState.primaryPosition} · UID {liveState.uid} ·{' '}
                    <span className="font-mono">0x{liveState.personAddress.toString(16)}</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleApply}
                    disabled={!dirty || busy}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Apply Live Patch
                  </button>
                  <button
                    onClick={handleReset}
                    disabled={!dirty || busy}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-600 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Reset Draft
                  </button>
                  <button
                    onClick={handleUndo}
                    disabled={!liveState.hasUndo || busy}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Undo Last Patch
                  </button>
                </div>
              </div>

              <div role="tablist" className="flex gap-2">
                {tabBtn('attributes', 'Attributes & CA/PA')}
                {tabBtn('condition', 'Condition & Fitness')}
                {tabBtn('nationality', 'Nationality & Homegrown')}
                {tabBtn('transfer', 'Transfer & Loan')}
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/30 p-4">
                {tab === 'attributes' && renderAttributesTab()}
                {tab === 'condition' && renderConditionTab()}
                {tab === 'nationality' && renderNationalityTab()}
                {tab === 'transfer' && (
                  <TransferLoanPanel
                    uid={liveState.uid}
                    hintPersonAddress={liveState.personAddress}
                    clubs={clubs}
                    onCompleted={(message) => {
                      setBanner({ kind: 'success', text: message });
                      api?.getPlayerEditorState(liveState.uid, liveState.personAddress)
                        .then((fresh) => { if (fresh) setLiveState(fresh); })
                        .catch(() => undefined);
                    }}
                    onError={(message) => setBanner({ kind: 'error', text: message })}
                  />
                )}
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
