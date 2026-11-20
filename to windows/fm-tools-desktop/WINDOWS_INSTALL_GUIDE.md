# Panduan Instalasi & Menjalankan di Windows (FM24 Tactical Workbench)

Aplikasi ini sudah berhasil di-build dan siap digunakan di sistem operasi **Windows 10 / Windows 11 (64-bit)** secara 100% offline dan mandiri.

Terdapat 2 cara mudah untuk menjalankannya di Windows:

---

## CARA 1: Langsung Pakai Tanpa Perlu Install Coding / Node.js (Paling Mudah & Cepat) ⚡

File build Windows sudah selesai dibuat dan berada di folder `dist/`:

📁 **File Siap Pakai:**
`FM TOOLS DESKTOP/dist/FM24 Tactical Workbench-1.0.0-win.zip` (atau folder `dist/win-unpacked/`)

### Langkah-langkah di Windows:
1. **Salin file**:
   Pindahkan file `FM24 Tactical Workbench-1.0.0-win.zip` ke PC/laptop Windows kamu (bisa via Flashdisk, Google Drive, OneDrive, atau local network).
2. **Ekstrak**:
   Klik kanan file `.zip` tersebut -> pilih **Extract All...** (Ekstrak Semua). Kamu bisa letakkan di folder mana saja (contoh: `C:\Program Files\FM24 Workbench\` atau `D:\FM Tools\`).
3. **Jalankan Aplikasi**:
   Buka folder hasil ekstrak, lalu klik dua kali pada file:
   👉 **`FM24 Tactical Workbench.exe`**
4. **Buat Shortcut Desktop (Opsional)**:
   Klik kanan pada file `FM24 Tactical Workbench.exe` -> pilih **Show more options** -> **Send to** -> **Desktop (create shortcut)**. Sekarang aplikasi bisa dibuka langsung dari icon layar desktop Windows kamu kapan saja!

---

## CARA 2: Build Installer Resmi (.exe Setup Wizard) Langsung di Windows 🛠️

Jika kamu ingin membuat file installer resmi seperti aplikasi Windows pada umumnya (ada wizard "Next -> Next -> Install", auto shortcut di Start Menu, dan bisa di-uninstall via Control Panel):

### Prasyarat di Windows:
1. Install **Node.js** (versi 18 ke atas) dari website resmi: [https://nodejs.org/](https://nodejs.org/) (download versi LTS, ikuti wizard instalasi default).
2. (Opsional jika memakai Bun): Install Bun dari [https://bun.sh/](https://bun.sh/).

### Langkah-langkah:
1. Salin seluruh folder **`FM TOOLS DESKTOP`** ke PC Windows kamu.
2. Buka folder tersebut di Windows Explorer.
3. Klik kanan di area kosong folder -> pilih **Open in Terminal** (atau buka Command Prompt / PowerShell lalu `cd` ke folder tersebut).
4. Jalankan perintah instalasi dependensi:
   ```cmd
   npm install
   ```
5. Buat file installer Windows:
   ```cmd
   npm run package:win
   ```
6. Setelah selesai, buka folder **`dist/`**. Kamu akan menemukan file:
   👉 **`FM24 Tactical Workbench Setup 1.0.0.exe`**
7. Klik dua kali file setup tersebut untuk menginstallnya secara permanen ke Windows!

---

## CARA 3: Mode Development di Windows (Untuk Eksperimen / Modifikasi) 💻

Jika kamu sedang membuka kode di Windows (misal via VS Code) dan ingin menjalankan aplikasi desktop sambil mengedit fitur taktik:

```cmd
# 1. Jalankan Next.js dev server & Electron bersamaan
npm run dev

# 2. Atau build ulang dan buka aplikasi desktop lokal
npm run desktop:start
```

---

## Catatan Fungsionalitas di Windows
- **100% Offline**: Aplikasi tidak memerlukan koneksi internet untuk menjalankan analisis taktik, simulasi 24 skenario Monte Carlo, atau kalkulasi player capacity.
- **Penyimpanan Lokal**: Data pemain dan taktik yang kamu impor akan tersimpan aman di local storage Windows kamu.
- **Import Skuad**: Fitur import HTML / CSV / TSV dari Football Manager 2024 bekerja normal seperti di browser.
