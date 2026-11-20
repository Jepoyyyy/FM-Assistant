# FM24 Live Memory & Performance Statistics Research Protocol

Dokumen ini adalah aturan resmi (**Mandatory Research Protocol**) untuk asisten AI (OMP / Claude / Codex) dalam melakukan pengujian, riset, dan pemetaan memori *In-Game Performance Statistics* (118 kolom) pada proses `fm.exe` di direktori `D:/FM`.

## Aturan Script
Script Harus dibuat menggunaan Rust
---

## 1. Aturan Wajib: Protokol Skenario B (Filter Jangkar Tahap 1–5)

Setiap pengujian atau script riset pemetaan data statistik performa **WAJIB** mengeksekusi Workflow **Tahap 1 s.d. Tahap 5 terlebih dahulu** sebelum script pencarian dan pemetaan statistik dijalankan di Tahap 6.

### Mengapa Tahap 1–5 Wajib Dijalankan?
1. **Mengeliminasi 74% False Positive (Noise Heap)**:
   - Dari 206.013 entitas mentah di `PeopleVector`, Tahap 5 membuang 152.096 entitas non-pemain (staf, wasit, dummy slot, unallocated heap).
   - Mencegah *blind-scan* pada heap memori 16 GB yang rawan menghasilkan halusinasi dan cocoklogi.
2. **Kunci Verifikasi Mutlak (UID & Base Address Terkunci)**:
   - Menghasilkan UID pasti (misal: Éder Militão = `19273276`, Borja Fernández = `67199152`) dan alamat memori `PersonBase` yang 100% tervalidasi.
   - Menghilangkan ketidakpastian identitas subjek uji.

---

## 2. Alur Eksekusi Riset (Workflow Steps)

### [Fase A] Tahap 1–5: Pembangunan Jangkar Entitas (*Anchor Filter*)
* **Tahap 1 (Process Hooking)**: Deteksi PID `fm.exe` dan buka handle Win32 `PROCESS_VM_READ | PROCESS_QUERY_INFORMATION`.
* **Tahap 2 (Build Fingerprint)**: Validasi RVA Global Table dengan *double-invariant check* (`Continents == 7` && `Injuries == 28`).
* **Tahap 3 (Global Vectors)**: Dereferensi 10 Vektor Global (`tableBase + offset -> ptr1 -> *(ptr1 + 0x80) -> vecAddr`).
* **Tahap 4 (PeopleVector Fetch)**: Baca contiguous array pointer `PeopleVector` (~1.64 MB) ke memori kerja.
* **Tahap 5 (VTable Classification)**: Filter VTable Type 2 (Pure Player) / Type 3 (Player-Staff). Kunci pointer `PersonBase` dan `UID` dari target pemain uji coba.

---

### [Fase B] Tahap 6: Mekanisme Pencarian Efektif (Ke Atas / Ke Samping)
> ⚠️ **DILARANG MENCARI KE BAWAH**: Data statistik akumulasi kompetisi liga **TIDAK DISIMPAN** di dalam struct pemain `0x458` byte (`PersonBase` / `PlayerDataBase`). Jangan menelusuri sub-struct lokal (`+0x100`, `+0x108`, `+0x110`, `+0x3B8`) untuk generalisasi statistik musim.

Script di Tahap 6 **WAJIB** menggunakan salah satu dari 3 metode approved Skenario B berikut:

#### Metode 1: Cross-Reference Hash/Map (UID Search Needle)
* Gunakan UID 4-byte pemain yang sudah terkunci dari Tahap 5 sebagai *search needle*.
* Pindai buffer heap kompetisi aktif (`COMP_STATS`), database table (`PLAYING_HISTORY`), atau instance singleton yang RTTI-nya sudah ditemukan di Approach #5:
  - `.?AVPLAYER_STATS_MANAGER@@` (RVA: `0x6356cf0`)
  - `.?AVOFFICIAL_STATS_MANAGER@@` (RVA: `0x6356ef0`)
  - `.?AVCOMP_STATS@sicomps@@` (RVA: `0x63239e0`)
  - `.?AVPLAYER_SEASON_STATS_PANEL@@` (RVA: `0x6278d20`)

#### Metode 2: Reverse Pointer Reference (Back-Tracing)
* Pindai seluruh memory heap game untuk mencari pointer 8-byte yang nilainya sama persis dengan alamat `PersonBase` pemain target.
* Engine pertandingan dan modul statistik SI Games menyimpan array/tabel pointer `Player*` untuk mengakumulasi menit bermain dan statistik laga. Alamat pemanggil ini adalah lokasi tabel manajer statistik yang sebenarnya.

#### Metode 3: Differential Snapshot T1 vs T2 Terarah
* Karena alamat `PersonBase` dan UID sudah terkunci pada Tahap 5:
  1. Ambil snapshot memori heap manager sebelum pertandingan (T1).
  2. Mainkan/simulasikan 1 pertandingan penuh di FM24.
  3. Ambil snapshot memori heap manager setelah laga tuntas (T2).
  4. Bandingkan delta integer (T2 - T1) dan cocokkan dengan data event laga aktual (Goals, Minutes, Key Passes, Tackles Won, Pres A).

---

## 3. Aturan Verifikasi & Falsifikasi (Anti-Hallucination Guard)

1. **Uji Lintas Pemain (Cross-Player Validation)**:
   - Sebuah pola memory offset TIDAK BOLEH dinyatakan valid jika baru diuji pada 1 pemain.
   - Wajib diverifikasi minimal pada **2 hingga 3 pemain dari liga/klub berbeda** (contoh: Real Madrid / Éder Militão vs Europa FC / Borja Fernández vs Bologna / Tommaso Ravaglioli).
2. **Dekonstruksi Formula Per-90**:
   - Ingat temuan matematis: FM24 **tidak menyimpan 118 float di RAM**.
   - Statistik per-90 dihitung secara dinamis saat render:
     $$\text{Metric/90} = \frac{\text{Raw Event Count} \times 90}{\text{Minutes Played}}$$
   - Cari *raw integer counters* di RAM, bukan hasil float per-90-nya.
3. **Pencatatan Log Riset**:
   - Setiap pengetesan metode baru wajib dicatat secara kronologis di `RESEARCH_PERFORMANCE_STATS_LOG.md`. Jika terbukti tidak universal, tandai sebagai `DEPRECATED` dan jangan diulangi.

---

## 4. Protokol Wajib: Resolusi Tanggal In-Game & Musim Aktif

### A. Bahaya Fatal: Blind String Scan (Anti-Pattern)
* **DILARANG KERAS** mencari tanggal in-game menggunakan string search bebas di heap (misal mencocokkan pola `" 202"` atau nama hari/bulan biasa).
* **Penyebab Falsifikasi**: Heap memori game menampung respons HTTP header dari server Amazon S3 SI Games (`Date: ... GMT`, `Last-Modified: ...`) atau timestamp sistem Windows real-world. Menggunakan string ini menyebabkan halusinasi fatal (seperti mengira tanggal game adalah tanggal dunia nyata hari ini).
* **DILARANG** mengasumsikan tahun default (misal 2026 atau 2023) tanpa pembuktian biner `DateStruct`.

### B. Struktur Data Biner Resmi (`DateStruct`)
Mesin FM24 menyimpan tanggal kalender in-game dalam struktur biner tetap 4-byte:
`DateStruct = [uint16 dayOfYear, uint16 year]` (Little-Endian)
* **dayOfYear**: Integer `1` s.d. `366` (hari dalam setahun).
* **year**: Integer tahun `2023` s.d. `2040`.
* *Contoh*: `d8 00 eb 07` $\implies$ Day `216` (`0x00D8`), Year `2027` (`0x07EB`) $\implies$ **Rabu, 4 Agustus 2027**.

### C. Prosedur Ekstraksi Tanggal & Musim yang Sah
1. **Lokasi Instance `CURRENT_GAME_DATE_WIDGET`**:
   - VTable RVA resmi pada FM 24.4.2 / 24.4.1 (Steam): `0x56637a8` (Alamat VTable: `ModuleBase + 0x56637a8`).
   - Pindai rentang heap UI client (`0x70000000` s.d. `0x7e000000`) untuk menemukan instance widget ini (< 1 ms).
   - Child text label `"dtam"` / `"dytm"` pada widget ini membawa string tanggal aktual UI dan pointer tahun aktif (`+0x18`: `0x07eb` / 2027).
2. **Verifikasi Silang `DateStruct` Biner**:
   - Tanggal kalender aktif game akan tereplikasi ratusan kali di heap jadwal/client (misal `584x` untuk `4 Aug 2027`).
   - Cocokkan dengan entri jadwal resmi UI (misal: `"Schedule ... 4 Aug 2027"`).
3. **Formula Penentuan Musim Resmi**:
   $$\text{Musim Aktif} = \begin{cases} \text{Tahun} \ / \ (\text{Tahun} + 1) & \text{jika } \text{Bulan} \ge 7 \\ (\text{Tahun} - 1) \ / \ \text{Tahun} & \text{jika } \text{Bulan} \le 6 \end{cases}$$
   - *Contoh*: 4 Agustus 2027 (Bulan 8 $\ge$ 7) $\implies$ **Musim 2027/2028**.
4. **Validasi Fase Musim via `ACTUAL_COMP` (`VTable 0x145a20e08`)**:
   - Periksa start date kompetisi liga di `ACTUAL_COMP + 0xb8` (misal kickoff Gib Football League: 11 September 2027) untuk menentukan status fase (Pra-Musim vs Tengah Musim).

---

## 5. Konteks Desktop App & Tooling

Untuk arsitektur aplikasi desktop UI, Win32 FFI bridge, dan tata kelola kode Electron:
@to windows/fm-tools-desktop/AGENTS.md

## 6. Personality And Rules
Untuk Personality baca D:\FM\PERSONALITY, Gunakan Ke 4 Personality Itu Sesuai Porsinya.
untuk Rules Baca D:\FM\RULES.
