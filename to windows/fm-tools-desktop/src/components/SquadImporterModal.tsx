'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, FileText, LoaderCircle, ShieldAlert, UploadCloud, Users, X } from 'lucide-react';
import { DEMO_SQUADS } from '../data/demoSquads';
import { createImportDraft } from '../engine/parser';
import { ImportDraft, Player } from '../types';

interface SquadImporterModalProps {
  currentSquadId: string;
  onSelectDemo: (squadId: string) => void;
  onConfirmImport: (draft: ImportDraft, squadName: string) => { success: boolean; error?: string };
  onConfirmLiveSync?: (players: Player[], squadName: string) => { success: boolean; error?: string };
  onClose: () => void;
}

type FileKind = 'attribute' | 'performance';

function coverageLabel(coverage: Record<string, number>, rows: number) {
  return `${Object.keys(coverage).length} field tersedia dari ${rows} baris`;
}

type HeaderCoverageStatus = 'mapped' | 'identity' | 'unmapped';

/**
 * Shows the parser's header-by-occurrence audit, rather than implying that a
 * raw header count means every column will influence Player Lab.
 */
function HeaderCoverageDetails({
  title,
  coverage,
  duplicates,
}: {
  title: string;
  coverage?: Record<string, HeaderCoverageStatus>;
  duplicates?: Array<{ header: string; occurrences: number }>;
}) {
  const entries = Object.entries(coverage ?? {});
  const buckets: Array<{ status: HeaderCoverageStatus; label: string; description: string; className: string }> = [
    { status: 'mapped', label: 'Mapped', description: 'dipakai oleh model', className: 'border-emerald-800/60 bg-emerald-950/20 text-emerald-100' },
    { status: 'identity', label: 'Identity', description: 'kunci/metadata untuk merge', className: 'border-slate-700 bg-slate-900 text-slate-200' },
    { status: 'unmapped', label: 'Unmapped', description: 'dibaca tetapi belum dipakai', className: 'border-amber-800/60 bg-amber-950/20 text-amber-100' },
  ];

  return (
    <details className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-[11px]">
      <summary className="cursor-pointer list-none font-semibold text-slate-200 marker:content-none">
        <span className="inline-flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5 text-emerald-400" />
          {title} field mapping <span className="font-normal text-slate-500">({entries.length} columns; klik untuk audit)</span>
        </span>
      </summary>
      <p className="mt-2 leading-relaxed text-slate-400">
        Mapped fields mempengaruhi snapshot ini. Identity fields untuk identifikasi pemain. Unmapped fields disimpan dalam audit tanpa mempengaruhi kalkulasi skor.
      </p>
      <div className="mt-3 grid gap-2 lg:grid-cols-3">
        {buckets.map(bucket => {
          const fields = entries.filter(([, status]) => status === bucket.status);
          return (
            <section key={bucket.status} className={`rounded-md border p-2.5 ${bucket.className}`} aria-label={`${title} ${bucket.label} fields`}>
              <p className="font-semibold text-xs">{bucket.label} <span className="font-normal opacity-75">· {fields.length}</span></p>
              <p className="mt-0.5 text-[10px] opacity-75">{bucket.description}</p>
              {fields.length > 0 ? (
                <ul className="mt-2 max-h-28 space-y-1 overflow-y-auto pr-1 font-mono text-[10px] leading-4">
                  {fields.map(([header]) => <li key={header}>{header}</li>)}
                </ul>
              ) : (
                <p className="mt-2 text-[10px] opacity-70">Tidak ada.</p>
              )}
            </section>
          );
        })}
      </div>
      {duplicates && duplicates.length > 0 && (
        <p className="mt-3 rounded border border-amber-800/60 bg-amber-950/20 p-2 text-amber-100">
          <strong>Repeated header occurrences:</strong> {duplicates.map(item => `${item.header} ×${item.occurrences}`).join(' · ')}. Setiap kemunculan memiliki kolom <span className="font-mono">#</span> tersendiri.
        </p>
      )}
    </details>
  );
}

/** Stages both FM exports locally. No application state changes until explicit confirmation. */
export function SquadImporterModal({ currentSquadId, onSelectDemo, onConfirmImport, onConfirmLiveSync, onClose }: SquadImporterModalProps) {
  const [isLiveSyncing, setIsLiveSyncing] = useState(false);
  const [attributeFile, setAttributeFile] = useState<File | null>(null);
  const [performanceFile, setPerformanceFile] = useState<File | null>(null);
  const [draft, setDraft] = useState<ImportDraft | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const parseGeneration = useRef(0);

  useEffect(() => {
    const generation = ++parseGeneration.current;
    if (!attributeFile || !performanceFile) {
      Promise.resolve().then(() => { if (generation === parseGeneration.current) setIsParsing(false); });
      return;
    }
    Promise.resolve().then(() => { if (generation === parseGeneration.current) setIsParsing(true); });
    Promise.all([attributeFile.text(), performanceFile.text()])
      .then(([attributes, performance]) => {
        if (generation === parseGeneration.current) setDraft(createImportDraft(attributes, performance));
      })
      .catch(() => {
        if (generation === parseGeneration.current) {
          setDraft(null);
          setMessage('File tidak dapat dibaca. Pastikan keduanya adalah ekspor Web Page (.html) dari FM24.');
        }
      })
      .finally(() => { if (generation === parseGeneration.current) setIsParsing(false); });
  }, [attributeFile, performanceFile]);

  const fatalDiagnostics = useMemo(() => draft?.diagnostics.filter(item => item.severity === 'fatal') ?? [], [draft]);
  const warnings = useMemo(() => draft?.diagnostics.filter(item => item.severity === 'warning') ?? [], [draft]);

  const selectFile = (kind: FileKind, file: File | null) => {
    setMessage(null);
    setDraft(null);
    if (kind === 'attribute') setAttributeFile(file); else setPerformanceFile(file);
  };

  const confirmImport = () => {
    if (!draft || !draft.canConfirm || !attributeFile) return;
    const squadName = attributeFile.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imported FM Squad';
    const result = onConfirmImport(draft, squadName);
    if (result.success) onClose(); else setMessage(result.error ?? 'Snapshot impor tidak dapat disimpan. Skuad aktif tidak diubah.');
  };

  const handleLiveSync = async () => {
    if (typeof window === 'undefined' || !window.desktopAPI?.syncLiveSquad) {
      setMessage('Fitur live sync hanya tersedia di aplikasi desktop saat FM24 aktif.');
      return;
    }
    setIsLiveSyncing(true);
    setMessage(null);
    try {
      const res = await window.desktopAPI.syncLiveSquad();
      if (!res.success || !res.players || res.players.length === 0) {
        setMessage(res.error || 'Klub aktif FM24 tidak ditemukan atau skuad kosong — pastikan save game sudah dimuat.');
        return;
      }
      if (onConfirmLiveSync) {
        const squadTitle = res.clubName
          ? `${res.clubName} (FM24 Live RAM)`
          : 'FM24 Live Memory Squad';
        const result = onConfirmLiveSync(res.players, squadTitle);
        if (result.success) onClose();
        else setMessage(result.error ?? 'Gagal menyimpan snapshot live sync.');
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setMessage(`Error live sync: ${errMsg}`);
    } finally {
      setIsLiveSyncing(false);
    }
  };

  const fileSlot = (kind: FileKind, title: string, description: string, file: File | null) => (
    <section className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">{title}</h4>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{description}</p>
        </div>
        {file && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-label="File selected" />}
      </div>
      <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-md border border-dashed border-slate-700 bg-slate-900 px-3 py-2.5 transition hover:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500">
        <span className="min-w-0 truncate text-xs font-medium text-slate-200">{file ? file.name : 'Pilih file .html'}</span>
        <span className="shrink-0 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-[10px] font-semibold text-slate-300">Ganti</span>
        <input aria-label={title} className="sr-only" type="file" accept=".html,.htm,text/html" onChange={event => selectFile(kind, event.target.files?.[0] ?? null)} />
      </label>
      {file && (
        <button
          type="button"
          className="mt-2 text-[11px] font-medium text-slate-400 underline decoration-slate-600 underline-offset-2 hover:text-white cursor-pointer"
          onClick={() => selectFile(kind, null)}
        >
          Hapus {title}
        </button>
      )}
    </section>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="squad-import-title">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-800 bg-slate-950/80 p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-2 text-emerald-400">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h3 id="squad-import-title" className="text-base font-bold text-white">Import squad snapshot</h3>
              <p className="text-xs text-slate-400">Staging dulu, lalu konfirmasi satu snapshot yang dapat diaudit.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup import squad"
            className="rounded-lg bg-slate-800 p-1.5 text-slate-400 transition hover:bg-slate-700 hover:text-white border border-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-[11px] leading-relaxed text-slate-300">
            <span className="font-bold text-emerald-400">Cara ekspor FM24:</span> buat dua custom view pada layar Squad/Player Search: <strong>Attribute View</strong> (UID, Name, Position, Sec. Position, atribut) dan <strong>Performance View</strong> (UID, Name, Mins, Apps, statistik). Pada masing-masing view pilih <strong>Print → Web Page (.html)</strong>. UID adalah kunci utama; nama hanya fallback unik bila UID kosong.
          </div>

          <section>
            <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">Demo presets</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {DEMO_SQUADS.map(squad => (
                <button
                  key={squad.id}
                  type="button"
                  onClick={() => { onSelectDemo(squad.id); onClose(); }}
                  className={`flex min-h-32 flex-col rounded-lg border p-3.5 text-left transition cursor-pointer ${
                    currentSquadId === squad.id
                      ? 'border-emerald-500/80 bg-slate-800 ring-1 ring-emerald-500/30'
                      : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                  }`}
                >
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">{squad.league}</span>
                  <span className="mt-1 text-sm font-semibold text-white">{squad.name}</span>
                  <span className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-slate-400">{squad.description}</span>
                  <span className="mt-auto pt-2 text-[10px] text-slate-500">{squad.players.length} pemain · atribut demo</span>
                </button>
              ))}
            </div>
          </section>

          {/* FM24 Direct Memory Sync Option */}
          <section className="rounded-lg border border-emerald-900/60 bg-emerald-950/20 p-3.5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <Activity className="h-3.5 w-3.5" /> Direct RAM Sync
                </span>
                <h4 className="mt-0.5 text-xs font-bold text-white">FM24 Live Memory Sync</h4>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                  Baca data skuad pemain langsung dari memori game FM24 yang sedang aktif tanpa perlu ekspor manual HTML.
                </p>
              </div>
              <button
                type="button"
                onClick={handleLiveSync}
                disabled={isLiveSyncing}
                className="shrink-0 flex items-center gap-1.5 rounded-lg border border-emerald-700/80 bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLiveSyncing ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                    <span>Membaca RAM...</span>
                  </>
                ) : (
                  <span>Sync dari Game</span>
                )}
              </button>
            </div>
          </section>

          <section className="border-t border-slate-800 pt-4">
            <div className="mb-3 flex items-center gap-2">
              <UploadCloud className="h-4 w-4 text-emerald-400" />
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Dua file FM HTML</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {fileSlot('attribute', 'Attribute View', 'UID, Name, Position, Sec. Position dan atribut pemain.', attributeFile)}
              {fileSlot('performance', 'Performance View', 'UID, Name, Mins, Apps dan statistik performa.', performanceFile)}
            </div>
          </section>

          <div aria-live="polite">
            {isParsing && (
              <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3 text-slate-300">
                <LoaderCircle className="h-4 w-4 animate-spin text-emerald-400" /> Memeriksa skema, identitas, dan cakupan data…
              </div>
            )}
            {message && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-800/80 bg-rose-950/30 p-3 text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{message}
              </div>
            )}
          </div>

          {draft && (
            <section className={`rounded-lg border p-4 ${draft.canConfirm ? 'border-emerald-800/80 bg-emerald-950/20' : 'border-rose-800/80 bg-rose-950/20'}`} aria-label="Import preview">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-white">Preview snapshot</h4>
                  <p className="mt-0.5 text-[11px] text-slate-400">{draft.snapshotId} · belum mengubah squad aktif.</p>
                </div>
                {draft.canConfirm ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : <ShieldAlert className="h-5 w-5 text-rose-400" />}
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                <Metric label="Attribute rows" value={draft.report.attributeRows} />
                <Metric label="Performance rows" value={draft.report.performanceRows} />
                <Metric label="UID joined" value={draft.report.uidMatches} />
                <Metric label="Name fallback" value={draft.report.nameFallbackMatches} />
              </dl>
              <div className="mt-3 grid gap-2 text-[11px] text-slate-300 sm:grid-cols-2">
                <p><FileText className="mr-1 inline h-3.5 w-3.5 text-emerald-400" />Attribute coverage: {coverageLabel(draft.report.attributeCoverage, draft.report.attributeRows)}</p>
                <p><FileText className="mr-1 inline h-3.5 w-3.5 text-emerald-400" />Performance coverage: {coverageLabel(draft.report.performanceCoverage, draft.report.performanceRows)}</p>
              </div>
              <div className="mt-3 grid gap-3 xl:grid-cols-2">
                <HeaderCoverageDetails title="Attribute View" coverage={draft.report.attributeHeaderCoverage} duplicates={draft.report.duplicateHeaderOccurrences?.filter(item => item.view === 'attribute')} />
                <HeaderCoverageDetails title="Performance View" coverage={draft.report.performanceHeaderCoverage} duplicates={draft.report.duplicateHeaderOccurrences?.filter(item => item.view === 'performance')} />
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Unmatched: {draft.report.unmatchedAttributeRows} attribute (tetap dipakai, performance unknown) · {draft.report.unmatchedPerformanceRows} performance (dibuang).
              </p>
              {fatalDiagnostics.length > 0 && <DiagnosticList title="Perbaiki sebelum konfirmasi" diagnostics={fatalDiagnostics.map(item => item.message)} tone="fatal" />}
              {warnings.length > 0 && <DiagnosticList title="Peringatan yang akan ikut tercatat" diagnostics={warnings.map(item => item.message)} tone="warning" />}
            </section>
          )}
        </div>

        <footer className="flex flex-col-reverse gap-2 border-t border-slate-800 bg-slate-950/80 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] text-slate-400">
            {draft?.canConfirm ? 'Konfirmasi akan mengganti snapshot sekali dan mengosongkan cache Player Lab.' : 'Pilih dua file yang valid untuk membuka konfirmasi.'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={!draft?.canConfirm || isParsing}
              onClick={confirmImport}
              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer shadow-sm"
            >
              Konfirmasi snapshot
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md bg-slate-950 border border-slate-800 p-2.5">
      <dt className="text-slate-400 text-[10px] uppercase tracking-wider font-semibold">{label}</dt>
      <dd className="mt-0.5 font-bold text-white text-sm">{value}</dd>
    </div>
  );
}

function DiagnosticList({ title, diagnostics, tone }: { title: string; diagnostics: string[]; tone: 'fatal' | 'warning' }) {
  const classes = tone === 'fatal' ? 'border-rose-800/80 bg-rose-950/30 text-rose-100' : 'border-amber-800/80 bg-amber-950/20 text-amber-100';
  return (
    <div className={`mt-3 rounded-lg border p-2.5 ${classes}`}>
      <p className="font-semibold text-xs">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] leading-relaxed">
        {diagnostics.map((diagnostic, index) => <li key={`${diagnostic}-${index}`}>{diagnostic}</li>)}
      </ul>
    </div>
  );
}
