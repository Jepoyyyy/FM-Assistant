import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ENTITIES_PER_CHUNK = 5000;
const OUTPUT_DIR = path.join(process.cwd(), 'raw_snapshot_chunks');

// ============================================================================
// WORKER THREAD: PARALLEL BINARY-TO-RAW INGESTION (LEAN MEMORY)
// ============================================================================
if (!isMainThread) {
  const { pid, regions, workerId } = workerData;

  const kernel32 = koffi.load('kernel32.dll');
  const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
  const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
  const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

  const hProcess = openProcess(0x0410, false, pid);

  function readPrefixedString(ptr) {
    if (!ptr || ptr < 0x10000000n || ptr > 0x200000000n) return null;
    const sBuf = Buffer.alloc(64);
    const r = [0];
    if (!readProcessMemory(hProcess, BigInt(ptr), sBuf, 64, r)) return null;
    const len = sBuf.readUInt32LE(0);
    if (len >= 2 && len <= 55) {
      const s = sBuf.subarray(4, 4 + len).toString('utf8').trim();
      if (sBuf[4 + len] === 0 && /^[\p{L}\s.'\-()\/&]+$/u.test(s) && !s.includes('/')) return s;
    }
    return null;
  }

  const extracted = [];
  const seenAddresses = new Set();
  const chunkBuf = Buffer.alloc(2 * 1024 * 1024);
  const pBuf = Buffer.alloc(0x458);
  const rCount = [0];

  for (const reg of regions) {
    const baseAddr = BigInt(reg.baseAddr);
    const size = reg.size;

    for (let cOff = 0; cOff < size; cOff += 2 * 1024 * 1024) {
      const curSize = Math.min(2 * 1024 * 1024, size - cOff);
      if (!readProcessMemory(hProcess, baseAddr + BigInt(cOff), chunkBuf, curSize, rCount)) continue;

      for (let i = 0; i < curSize - 8; i += 8) {
        const ptr = chunkBuf.readBigUInt64LE(i);
        if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 7n) === 0n) {
          for (const personBase of [ptr, ptr - 0xa0n]) {
            const addrKey = '0x' + personBase.toString(16);
            if (seenAddresses.has(addrKey)) continue;

            if (!readProcessMemory(hProcess, personBase, pBuf, 0x458, rCount)) continue;

            const ca = pBuf.readUInt16LE(0x28);
            const pa = pBuf.readUInt16LE(0x2a);
            let uid = pBuf.readUInt32LE(0xac);
            if (uid === 0 || uid > 2147483647) uid = pBuf.readUInt32LE(0x0c);

            // Check if valid entity with a name string pointer at +0xe8 or +0x48 or +0x38 or +0x00
            let name = null;
            for (const off of [0xe8, 0x48, 0x38, 0x00]) {
              const nPtr = pBuf.readBigUInt64LE(off);
              if (nPtr > 0x10000000n && nPtr < 0x200000000n) {
                const s = readPrefixedString(nPtr);
                if (s) {
                  name = s;
                  break;
                }
              }
            }

            // Ingest if name is present OR if valid UID OR if valid CA/PA
            if (name || (ca > 0 && pa >= ca && pa <= 200) || (uid > 1000 && uid < 2100000000)) {
              seenAddresses.add(addrKey);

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

              // Raw position bytes (+0x30 s.d. +0x3E)
              const positionsRaw = [];
              for (let p = 0; p < 15; p++) {
                positionsRaw.push(pBuf.readUInt8(0x30 + p));
              }

              // Raw attribute bytes (+0x40 s.d. +0x6C)
              const attributesRaw = [];
              for (let a = 0; a < 45; a++) {
                attributesRaw.push(pBuf.readUInt8(0x40 + a));
              }

              extracted.push({
                addressHex: addrKey,
                nameVarchar: name || null,
                uid: uid > 0 && uid < 2100000000 ? uid : null,
                numericScalars: {
                  ca: ca > 0 && ca <= 200 ? ca : 0,
                  pa: pa > 0 && pa <= 200 ? pa : 0,
                  conditionRaw: condition,
                  fitnessRaw: fitness,
                  birthDay: bDay > 0 && bDay <= 366 ? bDay : null,
                  birthYear: bYear >= 1970 && bYear <= 2012 ? bYear : null,
                  joinDay: jDay > 0 && jDay <= 366 ? jDay : null,
                  joinYear: jYear >= 1990 && jYear <= 2030 ? jYear : null
                },
                pointersHex: {
                  nationPtr: nationPtr > 0x10000000n ? '0x' + nationPtr.toString(16) : null,
                  cityPtr: cityPtr > 0x10000000n ? '0x' + cityPtr.toString(16) : null,
                  clubPtr: clubPtr > 0x10000000n ? '0x' + clubPtr.toString(16) : null,
                  contractPtr: contractPtr > 0x10000000n ? '0x' + contractPtr.toString(16) : null,
                  formPtr: formPtr > 0x10000000n ? '0x' + formPtr.toString(16) : null,
                  matchPtr: matchPtr > 0x10000000n ? '0x' + matchPtr.toString(16) : null
                },
                positionsRaw,
                attributesRaw
              });
            }
          }
        }
      }
    }
  }

  closeHandle(hProcess);
  parentPort.postMessage({ workerId, entities: extracted });
  process.exit(0);
}

// ============================================================================
// MAIN THREAD: CHUNKED WRITER & MANIFEST GENERATOR
// ============================================================================
console.log('================================================================');
console.log(' STAGE 1: SYSTEM-WIDE CHUNKED SNAPSHOT EXTRACTOR (FULL DATABASE)');
console.log('================================================================\n');

const pid = 4048;
const workerCount = 4;
console.log(`✅ Target: fm.exe (PID: ${pid})`);
console.log(`⚡ Mengaktifkan ${workerCount} Worker Threads Paralel...`);
console.log(`📦 Batas Chunking: ${ENTITIES_PER_CHUNK.toLocaleString()} entitas per file JSON.\n`);

if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

const hProcess = openProcess(0x0410, false, pid);
if (!hProcess) {
  console.error('❌ Gagal membuka handle proses fm.exe');
  process.exit(1);
}

console.log('⏳ Mengumpulkan seluruh peta alokasi heap dari RAM game...');
const regions = [];
let addr = 0x80000000n;
const mbiBuf = Buffer.alloc(48);

while (addr < 0xd5000000n) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const baseAddr = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && (protect & 0x0e) && !(protect & 0x100) && size >= 64 * 1024) {
    regions.push({
      baseAddr: baseAddr.toString(),
      size: Math.min(size, 4 * 1024 * 1024),
    });
  }
  addr = baseAddr + BigInt(size);
}

closeHandle(hProcess);
console.log(`✅ Terdata ${regions.length} blok heap aktif. Memulai ekstraksi paralel...\n`);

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
    let added = 0;
    for (const e of entities) {
      if (!masterEntitiesMap.has(e.addressHex)) {
        masterEntitiesMap.set(e.addressHex, e);
        added++;
      }
    }
    finishedWorkers++;
    console.log(`   [Worker #${workerId}] Selesai! (+${added} entitas unik). Total akumulasi: ${masterEntitiesMap.size.toLocaleString()} entitas.`);

    if (finishedWorkers === workerCount) {
      writeChunksAndManifest();
    }
  });

  worker.on('error', (err) => {
    console.error(`❌ Worker #${w + 1} error:`, err);
    finishedWorkers++;
    if (finishedWorkers === workerCount) {
      writeChunksAndManifest();
    }
  });
}

function writeChunksAndManifest() {
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  const allEntities = Array.from(masterEntitiesMap.values());
  console.log(`\n🎉 EKSTRAKSI SELESAI dalam ${elapsed} detik! Total entitas: ${allEntities.length.toLocaleString()}`);

  console.log(`\n⏳ Menulis data ke file JSON per chunk (${ENTITIES_PER_CHUNK} entitas/chunk)...`);

  const manifest = {
    metadata: {
      generator: 'FM24 Live Memory Chunked Ingestion Pipeline',
      pid,
      timestamp: new Date().toISOString(),
      extractionDurationSeconds: Number(elapsed),
      totalEntities: allEntities.length,
      entitiesPerChunk: ENTITIES_PER_CHUNK,
      totalChunks: Math.ceil(allEntities.length / ENTITIES_PER_CHUNK)
    },
    chunks: []
  };

  let chunkIndex = 1;
  for (let i = 0; i < allEntities.length; i += ENTITIES_PER_CHUNK) {
    const chunkSlice = allEntities.slice(i, i + ENTITIES_PER_CHUNK);
    const chunkFileName = `chunk_${String(chunkIndex).padStart(3, '0')}.json`;
    const chunkFilePath = path.join(OUTPUT_DIR, chunkFileName);

    fs.writeFileSync(chunkFilePath, JSON.stringify(chunkSlice, null, 2), 'utf8');

    const fileStat = fs.statSync(chunkFilePath);
    manifest.chunks.push({
      chunkNumber: chunkIndex,
      fileName: chunkFileName,
      entitiesCount: chunkSlice.length,
      fileSizeBytes: fileStat.size,
      fileSizeMB: Number((fileStat.size / (1024 * 1024)).toFixed(2)),
      startAddress: chunkSlice[0].addressHex,
      endAddress: chunkSlice[chunkSlice.length - 1].addressHex
    });

    console.log(`   ✅ Ditulis: ${chunkFileName} (${chunkSlice.length.toLocaleString()} entitas · ${(fileStat.size / (1024 * 1024)).toFixed(2)} MB)`);
    chunkIndex++;
  }

  const manifestPath = path.join(OUTPUT_DIR, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`\n📋 Manifest Index tersimpan di: ${manifestPath}`);

  try {
    const destDir = 'D:/FM/raw_snapshot_chunks';
    if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
    for (const c of manifest.chunks) {
      fs.copyFileSync(path.join(OUTPUT_DIR, c.fileName), path.join(destDir, c.fileName));
    }
    fs.copyFileSync(manifestPath, path.join(destDir, 'manifest.json'));
    console.log(`📁 Seluruh file chunk juga disalin ke: ${destDir}`);
  } catch {}

  console.log('\n================================================================');
  console.log('✅ STAGE 1 SELESAI PENUH! Database mentah telah beku per chunk.');
  console.log('================================================================');
}
