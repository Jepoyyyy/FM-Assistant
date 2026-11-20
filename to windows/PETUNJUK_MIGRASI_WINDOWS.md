# Panduan Migrasi Lengkap ke Windows

Folder ini (`to windows`) berisi seluruh data, kode program, memori AI, dan bukti (evidence) pengujian dari sesi pengembangan **FM24 Live Memory Reader & Tactical Workbench**.

---

## Isi Folder & Struktur

```
📂 to windows/
│
├── 📂 fm-tools-desktop/       # Source code project siap pakai (sudah diekstrak)
├── 📂 project_zip/            # File zip project mandiri (fm-tools-desktop.zip)
├── 📂 omp_memory/             # Ingatan AI (MEMORY.md, skills, session context)
├── 📂 evidence/               # Bukti dump memori, screenshot, & log (v0.5, v0.4, v3, v2)
├── 📂 genie_scout_tools/      # Binary reverse engineering Genie Scout 24 (x64 proxy & main)
└── 📄 PETUNJUK_MIGRASI_WINDOWS.md  # File panduan ini
```

---

## 1. Menjalankan Project di Windows

Kamu bisa langsung memakai folder `fm-tools-desktop/` atau mengekstrak `project_zip/fm-tools-desktop.zip`:

1. Buka **PowerShell sebagai Administrator** di dalam folder `fm-tools-desktop`.
2. Jalankan:
   ```powershell
   bun install
   ```
3. Pastikan game **Football Manager 2024** sedang berjalan dan save game klubmu sudah di-load.
4. **Uji baca RAM & analisis taktik:**
   ```powershell
   bun run scripts/syncFullTacticalLab.mjs
   ```
5. **Jalankan aplikasi desktop:**
   ```powershell
   bun run desktop
   ```

---

## 2. Memindahkan "Ingatan" AI ke Windows

Agar AI Assistant (OMP / Claude / Cursor / Codex) di Windows langsung mewarisi seluruh ingatan teknis sesi ini:

### A. Untuk CLI `omp` di Windows:
Salin file dari folder `omp_memory/` ke direktori user Windows:
- File: `omp_memory/MEMORY.md`
- Letakkan di: `C:\Users\<UsernameKamu>\.omp\agent\memories\--tmp--\MEMORY.md`

*(Jika foldernya belum ada di Windows, cukup buat folder `.omp\agent\memories\--tmp--\` di bawah direktori akun Windows kamu).*

### B. Untuk Agent / Editor Lainnya (Cursor, Claude Code, VS Code):
Di dalam folder project `fm-tools-desktop/` sudah terdapat file resmi:
- **`AGENTS.md` & `CLAUDE.md`**: Otomatis dibaca oleh agent saat pertama kali dibuka.
- **`docs/FM24_LIVE_MEMORY_SPECIFICATION.md`**: Spesifikasi lengkap seluruh memory offset, tabel RVA, dan format struct FM24.
AI apa pun yang dibuka di folder tersebut akan langsung paham 100% arsitektur tanpa perlu diajari ulang dari awal.

---

## 3. Data Bukti (Evidence)
Folder `evidence/` memuat seluruh riwayat dump memori:
- **`v0.5/`**: Log terminal eksekusi, screenshot aplikasi, dan `full_tactical_lab_dump.json` (hasil Player Lab & scouting live).
- **`v0.4/`**: Log awal penemuan 3 vector taktik in-game di RAM.
- **`v3/` & `v2/`**: Raw hex memory dump dan probe hasil dereference pointer.
- **`evidence.txt` & `fm_memory_dump.json`**: Dump awal sebelum perbaikan pointer vector.
