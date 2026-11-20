import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// WORKER THREAD (STAGE 1: BINARY EXTRACTOR)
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

  function readPrefixedString(ptr) {
    if (!ptr || ptr < 0x10000000n || ptr > 0x200000000n) return null;
    const sBuf = readMemory(ptr, 64);
    if (!sBuf) return null;
    const len = sBuf.readUInt32LE(0);
    if (len >= 2 && len <= 50) {
      const s = sBuf.subarray(4, 4 + len).toString('utf8').trim();
      if (sBuf[4 + len] === 0) return s;
    }
    return null;
  }

  const validNameRegex = /^[\p{L}\s.'-]+$/u;
  const extractedEntities = [];

  for (const reg of regions) {
    const baseAddr = BigInt(reg.baseAddr);
    const size = reg.size;
    const buf = readMemory(baseAddr, size);
    if (!buf) continue;

    for (let i = 0; i < buf.length - 8; i += 8) {
      const ptr = buf.readBigUInt64LE(i);
      if (ptr > 0xa0000000n && ptr < 0xd0000000n && (ptr & 7n) === 0n) {
        for (const personBase of [ptr, ptr - 0xa0n]) {
          const pBuf = readMemory(personBase, 0x458);
          if (!pBuf) continue;

          const ca = pBuf.readUInt16LE(0x28);
          const pa = pBuf.readUInt16LE(0x2a);

          if (ca > 0 && ca <= 200 && pa >= ca && pa <= 200) {
            const namePtr = pBuf.readBigUInt64LE(0xe8);
            if (namePtr > 0x10000000n && namePtr < 0x200000000n) {
              const name = readPrefixedString(namePtr);
              if (name && name.length >= 3 && validNameRegex.test(name)) {
                const uid = pBuf.readUInt32LE(0xac);
                const condition = pBuf.readUInt16LE(0x26);
                const fitness = pBuf.readUInt16LE(0x14e);
                const bDay = pBuf.readUInt16LE(0xe4);
                const bYear = pBuf.readUInt16LE(0xe6);
                const jDay = pBuf.readUInt16LE(0xe0);
                const jYear = pBuf.readUInt16LE(0xe2);

                const nationPtr = pBuf.readBigUInt64LE(0x110);
                const cityPtr = pBuf.readBigUInt64LE(0x128);
                const clubPtr = pBuf.readBigUInt64LE(0x1d8);
                const contractPtr = pBuf.readBigUInt64LE(0x168);
                const formPtr = pBuf.readBigUInt64LE(0xf8);
                const matchPtr = pBuf.readBigUInt64LE(0x100);

                // Raw positions (15 bytes at +0x30)
                const positionsRaw = [];
                for (let p = 0; p < 15; p++) {
                  positionsRaw.push(pBuf.readUInt8(0x30 + p));
                }

                // Raw attributes (45 bytes at +0x40)
                const attributesRaw = [];
                for (let a = 0; a < 45; a++) {
                  attributesRaw.push(pBuf.readUInt8(0x40 + a));
                }

                extractedEntities.push({
                  name,
                  uid,
                  ca,
                  pa,
                  condition,
                  fitness,
                  birthDay: bDay,
                  birthYear: bYear,
                  joinDay: jDay,
                  joinYear: jYear,
                  addressHex: '0x' + personBase.toString(16),
                  nationPtrHex: nationPtr > 0x10000000n ? '0x' + nationPtr.toString(16) : null,
                  cityPtrHex: cityPtr > 0x10000000n ? '0x' + cityPtr.toString(16) : null,
                  clubPtrHex: clubPtr > 0x10000000n ? '0x' + clubPtr.toString(16) : null,
                  contractPtrHex: contractPtr > 0x10000000n ? '0x' + contractPtr.toString(16) : null,
                  formPtrHex: formPtr > 0x10000000n ? '0x' + formPtr.toString(16) : null,
                  matchPtrHex: matchPtr > 0x10000000n ? '0x' + matchPtr.toString(16) : null,
                  positionsRaw,
                  attributesRaw
                });
              }
            }
          }
        }
      }
    }
  }

  closeHandle(hProcess);
  parentPort.postMessage({ workerId, entities: extractedEntities });
  process.exit(0);
}

// ============================================================================
// MAIN THREAD: COORDINATOR & SNAPSHOT SAVER
// ============================================================================
console.log('================================================================');
console.log('   STAGE 1: SYSTEM-WIDE SNAPSHOT EXTRACTOR (FULL LIVE DATABASE) ');
console.log('================================================================\n');

const pid = 4048;
const totalCores = os.cpus().length;
const workerCount = Math.min(8, Math.max(2, Math.floor(totalCores / 2)));
console.log(`✅ Target: fm.exe (PID: ${pid})`);
console.log(`⚡ Mengaktifkan ${workerCount} Worker Threads Paralel...\n`);

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

const hProcess = openProcess(0x0410, false, pid);
if (!hProcess) {
  console.error('❌ Gagal membuka handle proses fm.exe');
  process.exit(1);
}

console.log('⏳ Mengumpulkan peta alokasi heap dari RAM game...');
const regions = [];
let addr = 0n;
const mbiBuf = Buffer.alloc(48);

while (addr < 0x200000000n) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const baseAddr = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && (protect & 0x0e) && !(protect & 0x100) && size >= 64 * 1024 && size <= 32 * 1024 * 1024) {
    regions.push({
      baseAddr: baseAddr.toString(),
      size: Math.min(size, 8 * 1024 * 1024),
    });
  }
  addr = baseAddr + BigInt(size);
}

closeHandle(hProcess);
console.log(`✅ Terdata ${regions.length} blok heap aktif. Membagi tugas ke worker threads...\n`);

const startTime = Date.now();
const workerBuckets = Array.from({ length: workerCount }, () => []);

for (let i = 0; i < regions.length; i++) {
  workerBuckets[i % workerCount].push(regions[i]);
}

const masterEntitiesMap = new Map();
let finishedWorkers = 0;

for (let w = 0; w < workerCount; w++) {
  const worker = new Worker(__filename, {
    workerData: {
      pid,
      workerId: w + 1,
      regions: workerBuckets[w],
    },
  });

  worker.on('message', ({ workerId, entities }) => {
    let newCount = 0;
    for (const e of entities) {
      if (!masterEntitiesMap.has(e.addressHex)) {
        masterEntitiesMap.set(e.addressHex, e);
        newCount++;
      }
    }
    finishedWorkers++;
    console.log(`   [Worker #${workerId}] Selesai! (+${newCount} entitas unik). Total terkumpul: ${masterEntitiesMap.size} pemain.`);

    if (finishedWorkers === workerCount) {
      finalizeSnapshot();
    }
  });

  worker.on('error', (err) => {
    console.error(`❌ Worker #${w + 1} error:`, err);
    finishedWorkers++;
    if (finishedWorkers === workerCount) {
      finalizeSnapshot();
    }
  });
}

function finalizeSnapshot() {
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  const allEntities = Array.from(masterEntitiesMap.values());
  console.log(`\n🎉 STAGE 1 SELESAI dalam ${elapsed} detik! Total entitas tersnapshot: ${allEntities.length} pemain.`);

  const snapshotFile = path.join(process.cwd(), 'master_system_snapshot_raw.json');
  fs.writeFileSync(snapshotFile, JSON.stringify(allEntities, null, 2), 'utf8');

  console.log(`📁 File Master Snapshot Raw/Varchar tersimpan di:`);
  console.log(`   ${snapshotFile}`);
  console.log(`\nSekarang data sudah beku dan aman! Kamu bisa menjalankan Script 2 (stage2_system_query.mjs) kapan saja tanpa perlu menyentuh RAM game lagi.`);
}
