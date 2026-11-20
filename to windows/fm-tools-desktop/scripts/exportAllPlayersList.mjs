import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

console.log('================================================================');
console.log('    FM24 ALL PLAYERS DIRECTORY EXPORTER · NAMA & LOKASI MEMORI  ');
console.log('================================================================\n');

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const MBI = koffi.struct('MEMORY_BASIC_INFORMATION', {
  BaseAddress: 'intptr',
  AllocationBase: 'intptr',
  AllocationProtect: 'uint32',
  Alignment1: 'uint16',
  RegionSize: 'size_t',
  State: 'uint32',
  Protect: 'uint32',
  Type: 'uint32',
  Alignment2: 'uint32',
});
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ MEMORY_BASIC_INFORMATION *', 'size_t']);

// 1. Deteksi PID fm.exe
let pid = null;
try {
  const stdout = execSync('tasklist /FI "IMAGENAME eq fm.exe" /FO CSV /NH', { encoding: 'utf8' });
  const line = stdout.split('\n')[0];
  if (line && line.includes('fm.exe')) {
    const parts = line.split(',');
    if (parts.length >= 2) {
      pid = parseInt(parts[1].replace(/"/g, '').trim(), 10);
    }
  }
} catch {
  // Ignore
}

if (!pid) {
  console.error('❌ FM24 TIDAK DITEMUKAN. Pastikan game FM24 sedang berjalan.');
  process.exit(1);
}

console.log(`✅ FM24 Terdeteksi! PID: ${pid}`);
const hProcess = openProcess(0x0410, false, pid);
if (!hProcess) {
  console.error('❌ Gagal membuka handle proses fm.exe');
  process.exit(1);
}

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const bytesRead = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, bytesRead)) {
    return buf;
  }
  return null;
}

console.log('⏳ Memindai seluruh memori heap FM24 untuk mengekstrak seluruh pemain...');
const startTime = Date.now();

const players = new Map();
let addr = 0n;

// Scan memory regions where FM24 heap allocations reside
while (addr < 0x200000000n) {
  const mbi = {};
  const res = virtualQueryEx(hProcess, addr, mbi, koffi.sizeof(MBI));
  if (!res) break;

  const baseAddr = BigInt(mbi.BaseAddress);
  const size = Number(mbi.RegionSize);

  // Scan committed heap memory
  if (mbi.State === 0x1000 && (mbi.Protect === 0x04 || mbi.Protect === 0x02) && size >= 4096 && size <= 25 * 1024 * 1024) {
    const buf = readMemory(baseAddr, Math.min(size, 8 * 1024 * 1024));
    if (buf) {
      for (let i = 0; i < buf.length - 8; i += 8) {
        const ptr = buf.readBigUInt64LE(i);
        // Range pointer entitas pemain FM24
        if (ptr > 0x80000000n && ptr < 0xe0000000n && (ptr & 0x7n) === 0n) {
          const personBase = ptr - 0xa0n;
          const key = personBase.toString();
          if (!players.has(key)) {
            const pBuf = readMemory(personBase, 0x100);
            if (pBuf) {
              const ca = pBuf.readUInt16LE(0x28);
              const pa = pBuf.readUInt16LE(0x2a);
              // Validasi CA/PA
              if (ca >= 30 && ca <= 200 && pa >= ca && pa <= 200) {
                const namePtr = pBuf.readBigUInt64LE(0xe8);
                if (namePtr > 0x10000000n && namePtr < 0x7fffffffffffn) {
                  const nBuf = readMemory(namePtr, 64);
                  if (nBuf) {
                    const nameLen = nBuf.readUInt32LE(0);
                    if (nameLen >= 3 && nameLen <= 50) {
                      const fullName = nBuf.subarray(4, 4 + nameLen).toString('utf8');
                      const trimmed = fullName.trim();
                      // Filter only genuine human names
                      if (trimmed.length >= 3 && /^[\p{L}\s.'-]+$/u.test(trimmed) && /\p{L}/u.test(trimmed)) {
                        players.set(key, {
                          name: trimmed,
                          address: `0x${personBase.toString(16)}`,
                          ca,
                          pa,
                        });

                        if (players.size % 2500 === 0) {
                          console.log(`   Sudah memparsing ${players.size} pemain (${((Date.now() - startTime)/1000).toFixed(1)}s)...`);
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  addr = baseAddr + BigInt(mbi.RegionSize);
}

closeHandle(hProcess);

const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
const playerList = Array.from(players.values()).sort((a, b) => a.name.localeCompare(b.name));
console.log(`\n🎉 SELESAI! Berhasil memparsing ${playerList.length} pemain dalam ${elapsed} detik.`);

// 1. Simpan ke format TXT (Sangat mudah dibuka di Notepad dan di-Ctrl+F)
const txtPath = path.join(process.cwd(), 'daftar_pemain_dan_lokasi.txt');
console.log(`\n⏳ Menulis ke ${txtPath}...`);
const writeStream = fs.createWriteStream(txtPath, { encoding: 'utf8' });

writeStream.write('========================================================================================\r\n');
writeStream.write(`  FM24 DIRECTORY SELURUH PEMAIN · TOTAL: ${playerList.length} PEMAIN\r\n`);
writeStream.write('  Format: NAMA PEMAIN | ALAMAT MEMORI (POINTER) | CA / PA\r\n');
writeStream.write('========================================================================================\r\n\r\n');

for (const p of playerList) {
  writeStream.write(`${p.name.padEnd(35)} | ${p.address.padEnd(14)} | CA: ${String(p.ca).padStart(3)} / PA: ${String(p.pa).padStart(3)}\r\n`);
}

writeStream.end(() => {
  console.log(`✅ File TXT berhasil dibuat: ${txtPath}`);
});

// 2. Simpan ke format JSON
const jsonPath = path.join(process.cwd(), 'daftar_pemain_dan_lokasi.json');
fs.writeFileSync(jsonPath, JSON.stringify(playerList, null, 2), 'utf8');
console.log(`✅ File JSON berhasil dibuat: ${jsonPath}`);

console.log('\n========================================================================================');
console.log('PETUNJUK PENGGUNAAN:');
console.log('1. Buka file "daftar_pemain_dan_lokasi.txt" di Notepad / VS Code.');
console.log('2. Tekan Ctrl + F, ketik nama pemain yang kamu cari (misal: Le Fée).');
console.log('3. Salin baris nama dan alamat memorinya (contoh: 0xb21fc598) dan kirimkan ke sini!');
console.log('========================================================================================\n');
