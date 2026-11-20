import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

const pid = 23912;
const hProcess = openProcess(0x0410, false, pid);

if (!hProcess) {
  console.error('Gagal membuka handle proses fm.exe');
  process.exit(1);
}

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

const compPattern = /(?:League|Cup|Division|Championship|Serie|Bundesliga|Liga|Ligue|Premiership|Eredivisie|Allsvenskan|Pro League|Superettan|Veikkausliiga|Copa|Coupe|Pokal|Tournament|Trophy|Shield|Supercup|FA Cup|EFL|UEFA|FIFA|Conference|Premier|Trofeo)/i;
const excludePattern = /^(?:Scout|Coach|Manager|Physio|Analyst|Role|Attribute|Position|Tactics|Staff|Squad|Report|Lower Divisions|in the league|league goals|to higher division|path to cup|for bringing home)/i;

const competitionsMap = new Map();
const startTime = Date.now();

console.log('================================================================');
console.log('   FM24 LIVE MASTER COMPETITION DISCOVERY & EXTRACTION PIPELINE ');
console.log('================================================================\n');

// 1. Scan Master String Pool (0xbb2b0000 .. 0xbb450000)
console.log('1. Memindai Master String Pool Kompetisi (0xbb2b0000)...');
const poolBase = 0xbb2b0000n;
const poolSize = 2 * 1024 * 1024; // 2MB
const poolBuf = readMemory(poolBase, poolSize);

if (poolBuf) {
  for (let i = 0; i < poolBuf.length - 24; i += 4) {
    // Length prefix
    const len = poolBuf.readUInt32LE(i);
    if (len >= 3 && len <= 55) {
      const str = poolBuf.subarray(i + 4, i + 4 + len).toString('utf8');
      if (compPattern.test(str) && !excludePattern.test(str) && /^[A-Za-z0-9\s\.\-'\(\)\/]+$/.test(str)) {
        const strAddr = poolBase + BigInt(i);
        if (!competitionsMap.has(str)) {
          const isCup = /(?:Cup|Coupe|Pokal|Copa|Trophy|Shield|Supercup|Tournament|Trofeo|Vase)/i.test(str);
          competitionsMap.set(str, {
            name: str,
            type: isCup ? 'Cup' : 'League',
            stringAddress: '0x' + strAddr.toString(16),
            structAddress: null,
            uid: null
          });
        }
      }
    }
  }
}
console.log(`   Ditemukan ${competitionsMap.size} nama kompetisi resmi dari Master String Pool!`);

// 2. Scan Competition Struct Regions to link memory struct addresses & UIDs
console.log('\n2. Memetakan struct entitas & lokasi memori kompetisi di heap...');
let addr = 0n;
const mbiBuf = Buffer.alloc(48);

while (addr < 0x200000000n) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const base = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && !(protect & 0x100) && (protect & 0x0e) && size >= 64 * 1024 && size <= 32 * 1024 * 1024) {
    const chunkSize = 1024 * 1024;
    for (let cOff = 0; cOff < size; cOff += chunkSize) {
      const curSize = Math.min(chunkSize, size - cOff);
      const buf = readMemory(base + BigInt(cOff), curSize);
      if (!buf) continue;

      for (let i = 0; i < buf.length - 16; i += 8) {
        const ptr = buf.readBigUInt64LE(i);
        if (ptr >= 0xbb2b0000n && ptr <= 0xbb450000n) {
          const sBuf = readMemory(ptr, 64);
          if (sBuf) {
            const len = sBuf.readUInt32LE(0);
            if (len >= 3 && len <= 55) {
              const name = sBuf.subarray(4, 4 + len).toString('utf8');
              if (competitionsMap.has(name)) {
                const comp = competitionsMap.get(name);
                if (!comp.structAddress) {
                  const structAddr = base + BigInt(cOff + i);
                  comp.structAddress = '0x' + structAddr.toString(16);
                  // Read UID candidate from surrounding struct offsets
                  const u1 = buf.readUInt32LE(Math.max(0, i - 16));
                  const u2 = buf.readUInt32LE(Math.max(0, i - 12));
                  const u3 = buf.readUInt32LE(Math.max(0, i - 8));
                  if (u1 > 0 && u1 < 10000000) comp.uid = u1;
                  else if (u2 > 0 && u2 < 10000000) comp.uid = u2;
                  else if (u3 > 0 && u3 < 10000000) comp.uid = u3;
                }
              }
            }
          }
        }
      }
    }
  }

  addr = base + BigInt(size);
}

closeHandle(hProcess);

const allList = Array.from(competitionsMap.values()).sort((a, b) => a.name.localeCompare(b.name));
const leagues = allList.filter(c => c.type === 'League');
const cups = allList.filter(c => c.type === 'Cup');

const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
console.log(`\n🎉 SELESAI dalam ${elapsed} detik!`);
console.log(`📊 Total Seluruh Kompetisi Terdata: ${allList.length}`);
console.log(`   🏆 Liga (Leagues): ${leagues.length}`);
console.log(`   🥇 Piala (Cups)  : ${cups.length}`);

// Simpan ke JSON dan TXT
const outJson = path.join(process.cwd(), 'daftar_semua_kompetisi.json');
const outTxt = path.join(process.cwd(), 'daftar_semua_kompetisi.txt');

fs.writeFileSync(outJson, JSON.stringify(allList, null, 2), 'utf8');

const txtLines = [
  '# DAFTAR LENGKAP SEMUA KOMPETISI (LIGA & CUP) FOOTBALL MANAGER 2024',
  `# Total Kompetisi: ${allList.length} (Liga: ${leagues.length}, Piala: ${cups.length})`,
  `# Waktu Ekstraksi: ${new Date().toISOString()}`,
  '',
  '========================================================================================================================',
  'TIPE    | NAMA KOMPETISI                                   | ALAMAT MEMORI STRUCT | ALAMAT STRING POOL  | UID KANDIDAT',
  '========================================================================================================================'
];

for (const c of allList) {
  const typeStr = c.type.padEnd(7);
  const nameStr = c.name.padEnd(48);
  const structStr = (c.structAddress || '-').padEnd(20);
  const poolStr = c.stringAddress.padEnd(19);
  const uidStr = c.uid ? String(c.uid) : '-';
  txtLines.push(`${typeStr} | ${nameStr} | ${structStr} | ${poolStr} | ${uidStr}`);
}

fs.writeFileSync(outTxt, txtLines.join('\r\n'), 'utf8');

console.log(`\n📁 File tersimpan di:`);
console.log(`   - JSON: ${outJson}`);
console.log(`   - TXT : ${outTxt}`);

console.log('\n--- SAMPLE 20 LIGA TOP DUNIA ---');
const topLeagues = leagues.filter(l => /(?:Premier|Ligue 1|Ligue 2|LaLiga|Serie A|Bundesliga|Eredivisie|Liga Portugal|Championship|UEFA Champions|UEFA Europa)/i.test(l.name));
for (const l of topLeagues.slice(0, 20)) {
  console.log(`  [LIGA]  ${l.name.padEnd(35)} | Struct: ${(l.structAddress || '-').padEnd(16)} | Pool: ${l.stringAddress}`);
}

console.log('\n--- SAMPLE 20 PIALA / CUP TERNAMA ---');
const topCups = cups.filter(c => /(?:FA Cup|Coupe de France|Copa del Rey|DFB-Pokal|Coppa Italia|EFL Cup|UEFA Super Cup|FIFA Club|Champions League|Europa League|Conference)/i.test(c.name));
for (const c of topCups.slice(0, 20)) {
  console.log(`  [PIALA] ${c.name.padEnd(35)} | Struct: ${(c.structAddress || '-').padEnd(16)} | Pool: ${c.stringAddress}`);
}
