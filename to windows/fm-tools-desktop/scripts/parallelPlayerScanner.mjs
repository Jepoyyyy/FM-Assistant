import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// WORKER THREAD LOGIC
// ============================================================================
if (!isMainThread) {
  const { pid, regions, workerId } = workerData;

  const kernel32 = koffi.load('kernel32.dll');
  const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
  const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
  const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

  const hProcess = openProcess(0x0410, false, pid);

  function readMemory(addr, size) {
    const buf = Buffer.alloc(size);
    const bytesRead = [0];
    if (readProcessMemory(hProcess, BigInt(addr), buf, size, bytesRead)) {
      return buf;
    }
    return null;
  }

  const validNameRegex = /^[\p{L}\s.'-]+$/u;
  const foundInWorker = [];

  for (const reg of regions) {
    const baseAddr = BigInt(reg.baseAddr);
    const size = reg.size;

    // Baca buffer blok memori (maksimal 8MB per chunk)
    const buf = readMemory(baseAddr, size);
    if (!buf) continue;

    for (let i = 0; i < buf.length - 8; i += 8) {
      const ptr = buf.readBigUInt64LE(i);
      // Full 64-bit memory range check (tanpa batasan buatan)
      if (ptr > 0x10000000n && ptr < 0x300000000n && (ptr & 0x7n) === 0n) {
        // Periksa kedua kemungkinan: pointer langsung (personBase = ptr) dan pointer offset (personBase = ptr - 0xa0)
        for (const personBase of [ptr, ptr - 0xa0n]) {
          const pBuf = readMemory(personBase, 0x100);
          if (pBuf) {
            const ca = pBuf.readUInt16LE(0x28);
            const pa = pBuf.readUInt16LE(0x2a);

            // Buka seluruh range CA/PA (termasuk pemain muda / akademi tanpa batas bawah)
            if (ca > 0 && ca <= 200 && pa >= ca && pa <= 200) {
              const namePtr = pBuf.readBigUInt64LE(0xe8);
              if (namePtr > 0x10000000n && namePtr < 0x300000000n) {
                const nBuf = readMemory(namePtr, 64);
                if (nBuf) {
                  const nameLen = nBuf.readUInt32LE(0);
                  if (nameLen >= 3 && nameLen <= 50) {
                    const fullName = nBuf.subarray(4, 4 + nameLen).toString('utf8');
                    const trimmed = fullName.trim();
                    if (trimmed.length >= 3 && validNameRegex.test(trimmed) && /\p{L}/u.test(trimmed)) {
                      foundInWorker.push({
                        name: trimmed,
                        address: `0x${personBase.toString(16)}`,
                        ca,
                        pa,
                      });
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

  closeHandle(hProcess);
  parentPort.postMessage({ workerId, players: foundInWorker });
  process.exit(0);
}

// ============================================================================
// MAIN THREAD (PRODUCER & AGGREGATOR)
// ============================================================================
console.log('================================================================');
console.log('    FM24 PARALLEL MULTI-CORE MEMORY SCANNER (WORKER PIPELINE)   ');
console.log('================================================================\n');

// 1. Dapatkan PID fm.exe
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

const totalCores = os.cpus().length;
const workerCount = Math.min(8, Math.max(2, Math.floor(totalCores / 2)));
console.log(`✅ FM24 Terdeteksi! PID: ${pid}`);
console.log(`⚡ Mengaktifkan ${workerCount} Worker Threads Paralel (dari total ${totalCores} logical cores)\n`);

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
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

const hProcess = openProcess(0x0410, false, pid);
if (!hProcess) {
  console.error('❌ Gagal membuka handle proses fm.exe');
  process.exit(1);
}

console.log('⏳ Mengumpulkan seluruh peta alokasi heap aktif di RAM game...');
const regions = [];
let addr = 0n;

while (addr < 0x300000000n) {
  const mbi = {};
  const res = virtualQueryEx(hProcess, addr, mbi, koffi.sizeof(MBI));
  if (!res) break;

  const baseAddr = BigInt(mbi.BaseAddress);
  const size = Number(mbi.RegionSize);

  if (mbi.State === 0x1000 && (mbi.Protect === 0x04 || mbi.Protect === 0x02) && size >= 4096 && size <= 25 * 1024 * 1024) {
    regions.push({
      baseAddr: baseAddr.toString(),
      size: Math.min(size, 8 * 1024 * 1024),
    });
  }

  addr = baseAddr + BigInt(mbi.RegionSize);
}

closeHandle(hProcess);
console.log(`✅ Terdata ${regions.length} blok heap aktif. Membagi tugas ke ${workerCount} worker threads...\n`);

const startTime = Date.now();
const workerBuckets = Array.from({ length: workerCount }, () => []);

// Distribusikan region secara merata (round-robin)
for (let i = 0; i < regions.length; i++) {
  workerBuckets[i % workerCount].push(regions[i]);
}

const allPlayersMap = new Map();
let finishedWorkers = 0;

for (let w = 0; w < workerCount; w++) {
  const worker = new Worker(__filename, {
    workerData: {
      pid,
      regions: workerBuckets[w],
      workerId: w + 1,
    },
  });

  worker.on('message', ({ workerId, players }) => {
    let newUnique = 0;
    for (const p of players) {
      if (!allPlayersMap.has(p.address)) {
        allPlayersMap.set(p.address, p);
        newUnique++;
      }
    }
    finishedWorkers++;
    console.log(`   [Worker #${workerId}] Selesai! Menyumbang ${players.length} kandidat (+${newUnique} unik). Total terkumpul: ${allPlayersMap.size} pemain.`);

    if (finishedWorkers === workerCount) {
      finalizeExport();
    }
  });

  worker.on('error', (err) => {
    console.error(`❌ Worker #${w + 1} error:`, err);
    finishedWorkers++;
    if (finishedWorkers === workerCount) {
      finalizeExport();
    }
  });
}

function finalizeExport() {
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  const playerList = Array.from(allPlayersMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  console.log(`\n🎉 PIPELINE SELESAI! Total ${playerList.length} pemain unik berhasil diparsing dalam ${elapsed} detik.`);

  // 1. Simpan TXT
  const txtPath = path.join(process.cwd(), 'daftar_pemain_dan_lokasi.txt');
  console.log(`\n⏳ Menyimpan ke file TXT: ${txtPath}...`);
  const writeStream = fs.createWriteStream(txtPath, { encoding: 'utf8' });
  writeStream.write('========================================================================================\r\n');
  writeStream.write(`  FM24 DIRECTORY SELURUH PEMAIN · TOTAL: ${playerList.length} PEMAIN\r\n`);
  writeStream.write('  Format: NAMA PEMAIN | ALAMAT MEMORI (POINTER) | CA / PA\r\n');
  writeStream.write('========================================================================================\r\n\r\n');

  for (const p of playerList) {
    writeStream.write(`${p.name.padEnd(35)} | ${p.address.padEnd(14)} | CA: ${String(p.ca).padStart(3)} / PA: ${String(p.pa).padStart(3)}\r\n`);
  }

  writeStream.end(() => {
    console.log(`✅ File TXT siap dibuka di Notepad: ${txtPath}`);
  });

  // 2. Simpan JSON
  const jsonPath = path.join(process.cwd(), 'daftar_pemain_dan_lokasi.json');
  fs.writeFileSync(jsonPath, JSON.stringify(playerList, null, 2), 'utf8');
  console.log(`✅ File JSON siap dibaca programmatic: ${jsonPath}`);

  console.log('\n========================================================================================');
  console.log('PETUNJUK:');
  console.log('1. Buka file "daftar_pemain_dan_lokasi.txt" di Notepad.');
  console.log('2. Tekan Ctrl + F, cari "Le Fée" atau nama pemain kamu.');
  console.log('3. Berikan baris alamatnya (0x...) ke sini agar langsung kita bedah performanya!');
  console.log('========================================================================================\n');
}
