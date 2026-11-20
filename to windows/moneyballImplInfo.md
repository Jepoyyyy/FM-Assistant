# FM24 Moneyball Implementation Architecture & Technical Specification (Plan 2: Native Flat Vector & Form Traversal)

Dokumen ini adalah spesifikasi teknis dan rencana implementasi resmi untuk membangun modul **Moneyball Player Engine** pada Football Manager 2024. Dokumen merinci implementasi teknis penarikan profil master pemain via *Native Flat Vector*, alur kerja (*workflow*), batas implementasi saat ini, riset lanjutan untuk statistik performa (*Form & Match Stats*), serta alur alternatif (*In-Game View Export*).

---

## 1. Ringkasan Eksekutif & Prinsip Arsitektur (Plan 2)

Sistem Moneyball membutuhkan dua pilar data independen:
1. **Pilar Profil & Kapasitas Pemain (Static/Attributes)**: 45 atribut teknis, mental, fisik, atribut tersembunyi (*hidden attributes*), CA (*Current Ability*), PA (*Potential Ability*), kaki dominan, posisi, dan data kontrak.
2. **Pilar Performa Pertandingan (Dynamic/Performance Form)**: Menit bermain, penampilan (*Apps*), rata-rata rating (*Average Rating/Form* 5 laga terakhir), gol, *assist*, *expected goals* (xG), *key passes*, persentase tekel berhasil (*tackles won %*), duel udara, dan *interceptions*.

**Prinsip Plan 2**:
Mengeliminasi metode pemindaian memori acak (*Heap Brute-Force*) yang lambat dan terfragmentasi (~7.800 pemain) dengan beralih ke pembacaan langsung **Master Pointer Vector (Flat Vector Array)** yang menyimpan seluruh 54.000+ pemain in-game dalam satu blok memori linier sebesar ~430 KB.

---

## 2. Data Terverifikasi yang Dimiliki Saat Ini (Ground Truth)

Berdasarkan hasil pengujian biner dan *reverse engineering* memori `fm.exe` serta modul Genie Scout:

1. **Skala Database Penuh Game Aktif**:
   * **Pemain Aktif (Players)**: `54.274` orang (pada save aktif saat ini).
   * **Non-Pemain (Staff/Pelatih/Scout)**: `35.765` orang.
   * **Klub Aktif (Clubs)**: `29.967` klub.
   * **Total Entitas People Table di RAM**: `116.206` entitas (blok memori terpetakan di `0xbb999000`).
2. **Target Lingkungan & Win32 API**:
   * Proses Target: `fm.exe` (64-bit PE32+, ASLR aktif).
   * Hak Akses: `PROCESS_VM_READ | PROCESS_QUERY_INFORMATION` (aman dari anti-cheat / *read-only*).
   * Runtime Pemrosesan: Node.js / Bun x64 (Native 64-bit memori akses tanpa limitasi 4GB).
3. **Peta Offset Struct Pemain (`0x458` bytes)**:
   * `+0x0C` (uint32): Unique ID (UID resmi Football Manager).
   * `+0x28` (uint16): Current Ability / CA (1–200).
   * `+0x2A` (uint16): Potential Ability / PA (1–200).
   * `+0x26` (uint16): Kondisi Fisik / *Condition* (skala 1–10.000 $\rightarrow$ 100%).
   * `+0x14E` (uint16): Kebugaran Tanding / *Match Fitness* (skala 1–10.000 $\rightarrow$ 100%).
   * `+0x40` s.d. `+0x6C`: 36 Atribut Lengkap (Teknis, Mental, Fisik, Kiper) berskala mentah 1–100 (dibagi 5 untuk skala in-game 1–20).
   * `+0x1B0` s.d. `+0x1BD`: Familiaritas Posisi (1–20).
   * `+0xE8` (uint64 pointer): Alamat Nama Pemain (`[uint32 length][UTF-8 string]`).
4. **File Kamus Master UID**:
   * File `pre_players.gsl` (1,91 MB) memuat **478.947 UID** resmi database global FM24.

---

## 3. Rencana Implementasi Teknis (How We Implement)

### A. Struktur Flat Vector di RAM
Di dalam engine FM24, daftar pemain aktif dikelola dalam struktur *contiguous pointer buffer*:
$$\text{Vector Buffer Size} = N_{\text{players}} \times 8 \text{ bytes} \approx 54.274 \times 8 = 434.192 \text{ bytes} \ (\sim 424 \text{ KB})$$

Setiap 8 byte adalah pointer 64-bit langsung (`playerPtr`) menuju entitas pemain.

### B. Kode Ekstraksi Inti (Single-Read Buffer)
```typescript
// 1. Membaca seluruh 54.274 alamat pemain dalam 1 call Win32
const vectorBuffer = Buffer.alloc(totalPlayers * 8);
readProcessMemory(hProcess, masterPointerVectorBase, vectorBuffer, vectorBuffer.length, bytesRead);

// 2. Mengubah buffer menjadi array pointer 64-bit
const playerAddresses = new BigUint64Array(
  vectorBuffer.buffer,
  vectorBuffer.byteOffset,
  totalPlayers
);
```

### C. Pipeline Multithreading Worker Threads (8-Core Parallel)
Untuk membaca 54.274 struct pemain tanpa membekukan CPU atau GUI desktop:
1. Array 54.274 alamat dibagi rata ke dalam 8 *Worker Buckets* (~6.780 pemain per worker).
2. Masing-masing worker thread mengeksekusi *batch read* profil pemain via `ReadProcessMemory`.
3. Output diagregasi kembali ke *main thread* dalam format typed memory structure.
4. Total durasi eksekusi: **1,5 hingga 3,0 detik**.

---

## 4. Alur Kerja Operasional (Workflow)

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Manager
    participant App as FM Tools Desktop
    participant Worker as 8 Parallel Workers
    participant Game as fm.exe (RAM)
    
    User->>App: Klik "Sync Master Database"
    App->>Game: OpenProcess(PROCESS_VM_READ)
    App->>Game: Baca Base Address & Global Table
    App->>Game: Baca MasterPointerVectorBase (424 KB)
    Game-->>App: Return 54.274 Player Pointers
    App->>Worker: Distribusikan 6.780 pointer per worker
    Worker->>Game: Direct Read Struct Pemain (+0x0C, +0x28, +0x40, +0xE8)
    Worker-->>App: Kembalikan Objek Pemain Lengkap
    App->>App: Jalankan Algoritma Evaluasi & Role Fit Moneyball
    App-->>User: Tampilkan Dashboard Scouting & Skuad 54k Pemain
```

---

## 5. Riset Lanjutan yang Masih Harus Dikerjakan (The Missing Link: Form)

Plan 2 berhasil menarik profil atribut, CA, dan PA seluruh pemain. Namun, data statistik performa pertandingan (*Form*) belum masuk dan membutuhkan riset memori lanjutan:

### Fokus Riset Memori Form:
1. **Identifikasi Relasi `playerPtr` $\rightarrow$ `MatchStats / SeasonRecord`**:
   * Struct pemain (`0x458` bytes) memiliki beberapa pointer sekunder di offset `+0x278` dan `+0x368`. Perlu dibedah apakah salah satu pointer ini mengarah ke struct statistik performa musim berjalan.
2. **Struktur Data Form Rating 5 Laga Terakhir**:
   * Di UI game, form ditampilkan sebagai 5 angka rating pertandingan terakhir (misal: `7.2, 6.8, 7.5, 6.9, 7.1`).
   * Nilai ini disimpan dalam bentuk integer terkompresi atau `float/double` (skala 0.0 s.d. 10.0). Perlu dicari array riwayat pertandingan pemain.
3. **Penyelarasan Kompetisi (*Competition Filtering*)**:
   * FM24 memisahkan statistik performa berdasarkan kompetisi (Liga Domestik, Liga Champions/Piala Kontinental, dan Piala Domestik). Riset harus memastikan statistik yang diambil adalah statistik liga domestik (*League Stats*) sebagai standar evaluasi Moneyball.

---

## 6. Batas Implementasi Saat Ini (Current Limitations)

1. **Ketiadaan Data Form Otomatis via RAM**:
   * Saat ini modul memori baru dapat menyuplai data atribut dasar, CA/PA, posisi, kondisi fisik, dan nilai transfer. Data form pertandingan (gol, assist, rata-rata rating) belum bisa ditarik murni dari RAM tanpa riset relasi pointer di atas.
2. **Sensitivitas Update Game (Game Patch Dependency)**:
   * Alamat RVA Global Table terikat pada nomor build game (`0x1dda12` untuk FM 24.2.0, `0x1fc423` untuk FM 24.4.2). Jika game menerima update patch dari Steam/Epic, tabel RVA harus disesuaikan pada konfigurasi scanner.
3. **Pemain Non-Aktif Tanpa Penampilan**:
   * Pemain di liga yang disetel non-aktif tidak memiliki catatan penampilan pertandingan (*zero appearances*), sehingga penilaian Moneyball pada pemain tersebut harus bertumpu murni pada kapasitas atribut/PA.

---

## 7. Informasi Pelaksanaan Flow Menggunakan Sumber Alternatif (*Hybrid Source Flow*)

Sambil riset pointer form di RAM dituntaskan, sistem Moneyball dapat langsung dioperasikan 100% menggunakan **Jalur Alternatif In-Game Export View**:

### Alur Pelaksanaan (*In-Game View Integration*):

```mermaid
flowchart LR
    A["FM24 Game (In-Game Screen)"] -->|"Ctrl + P (Save as Web Page)"| B["File squad_stats.html / .csv"]
    B -->|"Import ke FM Tools"| C["HTML / CSV Parser"]
    D["Plan 2: Direct RAM Player Engine"] -->|"Atribut Murni + CA/PA"| E["Moneyball Matrix Fusion Engine"]
    C -->|"Stats: Menit, xG, KeyPass, Rating"| E
    E --> F["Tabel Evaluasi Moneyball Lengkap"]
```

1. **Persiapan di Game FM24**:
   * Buka menu *Squad* atau *Player Search*.
   * Terapkan template kolom Moneyball (tersedia di file repositori: `public/fmtools_squad_view_columns.csv`).
   * Template ini memuat seluruh metrik Moneyball:
     * *Appearances / Minutes Played*
     * *Average Rating & Last 5 Games Form*
     * *Goals, Assists, Expected Goals (xG)*
     * *Tackles Won / 90, Key Passes / 90, Dribbles / 90*
     * *Pass Completion %, Header Won %*
2. **Ekspor Satu Detik**:
   * Tekan `Ctrl + P` pada keyboard in-game.
   * Pilih opsi **Web Page (.html)** atau **Text (.csv)**, lalu simpan ke folder project.
3. **Penggabungan Data (*Fusion Engine*)**:
   * Modul `csvParser` / `htmlParser` desktop membaca file tersebut untuk mengambil statistik pertandingan.
   * Modul Plan 2 (Direct RAM Engine) menyuplai 45 atribut teknis dan CA/PA asli via UID matching.
   * **Hasil**: Analisis Moneyball (Kapasitas Atribut + Performa Nyata Lapangan) dapat berjalan 100% sempurna tanpa menunggu riset pointer form selesai.
