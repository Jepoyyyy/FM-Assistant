# FM24 Live Memory Sync & Tactical Scouting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menghubungkan FM Tools Desktop langsung ke memori RAM Football Manager 2024 (`fm.exe`) menggunakan teknik reverse-engineering (memory offsets dari Genie Scout & differential scanning) untuk menarik skuad, form pemain, taktik aktif secara live, serta memberikan rekomendasi pemain global dari database game.

**Architecture:** Electron Main Process menggunakan Windows Native FFI (`koffi` untuk `OpenProcess` & `ReadProcessMemory` 64-bit) untuk membaca data proses `fm.exe`. Lapisan abstraksi memory reader mengekstrak struct pemain (`0x458` bytes), mendereference pointer tabel (`PeopleOffset`, `TeamOffset`), dan menjalankan differential scanner untuk memetakan biner taktik. Data dinormalisasi ke antarmuka domain `Player`, `FormationTemplate`, dan `TacticSlot[]` yang terhubung langsung ke UI via IPC `desktopAPI`.

**Tech Stack:** Electron 44, Next.js 16, React 19, TypeScript 5, Koffi (Native FFI) / Win32 API, Vitest.

**Spec:** Reverse engineered memory specification dari `FMGenieScout.exe` & `FMGenieScoutProxy_x64.exe` (Base RVA `0x642ec80` untuk build 24.4.2 `0x1fc423`, struct record pemain `0x458` bytes).

## Global Constraints

- Platform Windows x64 target untuk Live Memory Read; Linux/macOS fallback ke mock data / fixture mode untuk pengujian lokal.
- Operasi memori harus bersifat **Read-Only** (`PROCESS_VM_READ | PROCESS_QUERY_INFORMATION`); dilarang keras menulis atau memodifikasi byte memori `fm.exe` (`PROCESS_VM_WRITE`).
- Graceful degradation: Jika FM24 tidak berjalan atau pointer gagal dideferensi, aplikasi harus memberikan diagnostik yang jelas tanpa membuat UI crash.
- Model data yang dihasilkan harus 100% kompatibel dengan antarmuka `Player` (`src/types/index.ts`) dan evaluasi taktik V2 (`src/engine/v2/`).

## Review Focus

1. **Game Crash or Exit during Read:** Handle proses `fm.exe` tiba-tiba ditutup saat pembacaan memori massal berlangsung; harus menangani `ERROR_PARTIAL_COPY` atau handle invalid tanpa throw fatal.
2. **Game Version Mismatch:** Game menggunakan patch di luar 24.4.2 (misal 24.3 atau 24.2); reader harus mendeteksi build ID dan menolak pembacaan dengan kode error `UNSUPPORTED_FM_VERSION` alih-alih membaca garbage memory.
3. **Pointers Alignment & ASLR:** Base address `fm.exe` berubah setiap peluncuran (ASLR); reader harus menghitung RVA dari base module dinamis, bukan alamat absolut.
4. **Player Memory Boundary:** Pembacaan 0x458 bytes di akhir halaman memori yang terproteksi; reader harus memverifikasi batas alokasi memori halaman (`VirtualQueryEx`).
5. **Slot Mapping Bounds:** Struktur taktik di RAM memiliki slot kosong atau pemain yang di-swap ke cadangan; parser taktik harus memetakan ke 11 slot taktis valid.

---

### Task 1: Core Win32 Process & Memory Reader Abstraction

**Files:**
- Create: `electron/memory/win32Bridge.ts`
- Create: `electron/memory/types.ts`
- Test: `src/test/win32Bridge.test.ts`

**Interfaces:**
- Produces: `interface IFmMemoryBridge { isAvailable(): boolean; openProcess(pid: number): boolean; closeProcess(): void; readBuffer(address: bigint, size: number): Buffer | null; readUInt64(address: bigint): bigint | null; readUInt32(address: bigint): number | null; getModuleBase(moduleName: string): bigint | null; }`

- [ ] **Step 1: Write the failing test for IFmMemoryBridge mock implementation**

```typescript
import { describe, it, expect } from 'vitest';
import { createMockMemoryBridge } from '../../electron/memory/win32Bridge';

describe('Win32Bridge Interface & Mock', () => {
  it('returns valid buffer on mocked memory reads', () => {
    const bridge = createMockMemoryBridge();
    expect(bridge.isAvailable()).toBe(true);
    bridge.setMockMemory(0x1000n, Buffer.from([0x01, 0x02, 0x03, 0x04]));
    const data = bridge.readBuffer(0x1000n, 4);
    expect(data).toBeDefined();
    expect(data?.[0]).toBe(0x01);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test src/test/win32Bridge.test.ts`
Expected: FAIL with "cannot find module electron/memory/win32Bridge"

- [ ] **Step 3: Implement `electron/memory/types.ts` and `electron/memory/win32Bridge.ts`**

Definisikan kontrak `IFmMemoryBridge`, implementasikan bridge nyata menggunakan `koffi` untuk platform `win32` (memanggil `OpenProcess`, `ReadProcessMemory`, `CloseHandle`, `EnumProcessModulesEx`), dan fallback mock bridge untuk non-Windows atau mode pengetesan.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test src/test/win32Bridge.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add electron/memory/ src/test/win32Bridge.test.ts
git commit -m "feat(memory): add win32 memory bridge interface and mock implementation"
```

---

### Task 2: FM24 Process Detector & Offset Resolver

**Files:**
- Create: `electron/memory/fmScanner.ts`
- Test: `src/test/fmScanner.test.ts`

**Interfaces:**
- Consumes: `IFmMemoryBridge` from `electron/memory/win32Bridge.ts`
- Produces: `interface FmOffsets { buildId: number; baseAddress: bigint; peopleOffset: bigint; teamOffset: bigint; clubOffset: bigint; }`
- Produces: `function resolveFmOffsets(bridge: IFmMemoryBridge): FmOffsets | null`

- [ ] **Step 1: Write the failing test for resolveFmOffsets**

```typescript
import { describe, it, expect } from 'vitest';
import { createMockMemoryBridge } from '../../electron/memory/win32Bridge';
import { resolveFmOffsets, KNOWN_FM24_BUILDS } from '../../electron/memory/fmScanner';

describe('FM Offset Resolver', () => {
  it('resolves correct base table pointer for FM24.4.2 (build 0x1fc423)', () => {
    const bridge = createMockMemoryBridge();
    const mockBase = 0x7ff700000000n;
    bridge.setModuleBase('fm.exe', mockBase);
    // Mock build number at expected offset
    bridge.setMockBuildId(0x1fc423);
    const offsets = resolveFmOffsets(bridge);
    expect(offsets).not.toBeNull();
    expect(offsets?.buildId).toBe(0x1fc423);
    expect(offsets?.peopleOffset).toBeDefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test src/test/fmScanner.test.ts`
Expected: FAIL with "resolveFmOffsets is not defined"

- [ ] **Step 3: Implement `electron/memory/fmScanner.ts`**

Implementasikan pemetaan RVA dari reverse engineering Genie Scout:
- Build `0x1fc423` (24.4.2) -> Base Pointer RVA `0x642ec80`
- Build `0x1dda12` (24.3.0) -> Base Pointer RVA `0x642cc70`
- Lakukan dereference bertingkat untuk mengekstrak `PeopleOffset`, `TeamOffset`, dan `ClubOffset`.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test src/test/fmScanner.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add electron/memory/fmScanner.ts src/test/fmScanner.test.ts
git commit -m "feat(memory): implement FM24 build detection and offset resolver"
```

---

### Task 3: Player Record Parser (`0x458` Bytes Struct to `Player` Model)

**Files:**
- Create: `electron/memory/fmPlayerParser.ts`
- Test: `src/test/fmPlayerParser.test.ts`

**Interfaces:**
- Consumes: `Player` from `src/types/index.ts`
- Produces: `function parseRawPlayerBuffer(buffer: Buffer, buildId: number): Partial<Player> & { ca: number; pa: number; fitness: number; condition: number }`

- [ ] **Step 1: Write the failing test with binary fixture replicating Genie Scout layout**

```typescript
import { describe, it, expect } from 'vitest';
import { parseRawPlayerBuffer } from '../../electron/memory/fmPlayerParser';

describe('Player Buffer Parser (0x458 bytes)', () => {
  it('extracts CA, PA, Condition, and attributes at verified offsets', () => {
    const buffer = Buffer.alloc(0x458);
    // Offset +0x14C: Condition = 9800 (98%)
    buffer.writeUInt16LE(9800, 0x14c);
    // Offset +0x14E: Fitness = 9500 (95%)
    buffer.writeUInt16LE(9500, 0x14e);
    // Offset +0x1F4 (0x1F0 + 4 padding): CA = 165
    buffer.writeUInt16LE(165, 0x1f4);
    // Offset +0x1F6: PA = 180
    buffer.writeUInt16LE(180, 0x1f6);

    const parsed = parseRawPlayerBuffer(buffer, 0x1fc423);
    expect(parsed.ca).toBe(165);
    expect(parsed.pa).toBe(180);
    expect(parsed.condition).toBe(98);
    expect(parsed.fitness).toBe(95);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test src/test/fmPlayerParser.test.ts`
Expected: FAIL with "parseRawPlayerBuffer is not defined"

- [ ] **Step 3: Implement `electron/memory/fmPlayerParser.ts`**

Membaca field dari buffer `0x458` byte:
- Identitas, CA, PA, Condition, Fitness.
- Posisi dan nilai familiaritas (1–20) dikonversi ke `'Natural' | 'Accomplished' | 'Unconvincing' | 'Awkward'`.
- Seluruh 36 atribut teknis/mental/fisik dipetakan ke dictionary `attributes: Record<string, number>`.
- Hidden attributes & personality traits dipetakan ke field ekstensi.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test src/test/fmPlayerParser.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add electron/memory/fmPlayerParser.ts src/test/fmPlayerParser.test.ts
git commit -m "feat(memory): parse raw player 0x458 memory buffer into domain Player"
```

---

### Task 4: Differential Scanner for Live Tactic & Formation Discovery

**Files:**
- Create: `electron/memory/fmTacticScanner.ts`
- Test: `src/test/fmTacticScanner.test.ts`

**Interfaces:**
- Produces: `interface LiveTacticDiffResult { modifiedOffsets: Array<{ address: bigint; oldValue: number; newValue: number }>; detectedRoleSlots: Array<{ slotIndex: number; roleId: number; dutyId: number }>; }`
- Produces: `function takeTacticSnapshot(bridge: IFmMemoryBridge, teamAddress: bigint): Buffer`
- Produces: `function diffTacticSnapshots(before: Buffer, after: Buffer): LiveTacticDiffResult`

- [ ] **Step 1: Write the failing test for diffTacticSnapshots**

```typescript
import { describe, it, expect } from 'vitest';
import { diffTacticSnapshots } from '../../electron/memory/fmTacticScanner';

describe('Tactic Memory Differential Scanner', () => {
  it('isolates changed slot roles between two memory snapshots', () => {
    const before = Buffer.alloc(512);
    const after = Buffer.alloc(512);
    // Ubah slot ke-3 dari role 5 (CM Support) ke 8 (Mezzala Attack)
    before.writeUInt8(5, 0x80);
    after.writeUInt8(8, 0x80);

    const diff = diffTacticSnapshots(before, after);
    expect(diff.modifiedOffsets.length).toBe(1);
    expect(diff.modifiedOffsets[0].oldValue).toBe(5);
    expect(diff.modifiedOffsets[0].newValue).toBe(8);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test src/test/fmTacticScanner.test.ts`
Expected: FAIL with "diffTacticSnapshots is not defined"

- [ ] **Step 3: Implement `electron/memory/fmTacticScanner.ts`**

Implementasikan algoritma differential scanning untuk snapshot memori taktik:
- Mengidentifikasi slot formasi aktif (koordinat X/Y, player ID terpasang, role, duty).
- Mengidentifikasi Team Instructions (Mentality slider, line height, tempo).
- Menghasilkan format yang siap dikonversi ke `FormationTemplate` dan `TeamInstructions`.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test src/test/fmTacticScanner.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add electron/memory/fmTacticScanner.ts src/test/fmTacticScanner.test.ts
git commit -m "feat(memory): implement differential memory scanner for live tactics"
```

---

### Task 5: Electron IPC Wiring & UI Integration (One-Click Sync + Global Scout)

**Files:**
- Modify: `electron/main.js`
- Modify: `electron/preload.js`
- Create: `src/components/LiveGameSyncButton.tsx`
- Modify: `src/components/Header.tsx`
- Modify: `src/components/SquadImporterModal.tsx`
- Test: `src/test/liveGameSync.test.tsx`

**Interfaces:**
- Exposes on `window.desktopAPI`:
  - `checkFmStatus(): Promise<{ running: boolean; version?: string }>`
  - `syncLiveSquad(): Promise<{ success: boolean; players: Player[]; error?: string }>`
  - `syncLiveTactic(): Promise<{ success: boolean; formationId?: string; instructions?: any; error?: string }>`
  - `scoutGlobalTargets(roleId: string, minSuitability: number): Promise<Player[]>`

- [ ] **Step 1: Write UI integration test for LiveGameSyncButton**

```typescript
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { LiveGameSyncButton } from '../components/LiveGameSyncButton';

describe('LiveGameSyncButton UI Component', () => {
  it('renders live connected badge and triggers squad sync on click', async () => {
    const mockSync = vi.fn().mockResolvedValue({ success: true, count: 25 });
    render(<LiveGameSyncButton onSync={mockSync} status="connected" version="24.4.2" />);
    expect(screen.getByText(/FM24 Live Connected/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sync Skuad/i }));
    expect(mockSync).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test src/test/liveGameSync.test.tsx`
Expected: FAIL with "LiveGameSyncButton is not defined"

- [ ] **Step 3: Implement IPC handlers in `electron/main.js`, expose in `preload.js`, and build `LiveGameSyncButton.tsx`**

- Daftarkan `ipcMain.handle('fm:status')`, `ipcMain.handle('fm:sync-squad')`, `ipcMain.handle('fm:sync-tactic')`.
- Tambahkan status indicator di `Header.tsx` (menampilkan status FM24 hijau ketika game aktif).
- Tambahkan opsi "Live Sync dari Game (RAM)" di dalam `SquadImporterModal.tsx` sebagai opsi instan di samping ekspor HTML.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test src/test/liveGameSync.test.tsx`
Expected: PASS

- [ ] **Step 5: Run full test suite to ensure no regressions**

Run: `bun run test`
Expected: All 18+ existing test suites pass.

- [ ] **Step 6: Commit**

```bash
git add electron/ src/components/LiveGameSyncButton.tsx src/components/Header.tsx src/components/SquadImporterModal.tsx src/test/liveGameSync.test.tsx
git commit -m "feat(ui): integrate live FM24 memory sync into header and squad importer"
```
