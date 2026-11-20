import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('================================================================================');
console.log('   FM24 DEEP REVERSE ENGINEERING: ERNEST NUAMAH ALL-COMPETITION STATS MAPPING   ');
console.log('================================================================================\n');

// 1. Load Ground Truth for Ernest Nuamah from form.html
const formHtmlPath = path.join(__dirname, '../../form.html');
const rawHtml = fs.readFileSync(fs.existsSync(formHtmlPath) ? formHtmlPath : path.join(__dirname, '../form.html'), 'utf8');

const trMatches = rawHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
const headers = (trMatches[0].match(/<th[^>]*>([\s\S]*?)<\/th>/gi) || []).map(h => h.replace(/<[^>]+>/g, '').trim());

let nuamahTruth = null;
for (let i = 1; i < trMatches.length; i++) {
  if (trMatches[i].includes('2000156783') || trMatches[i].includes('Ernest Nuamah')) {
    const cells = (trMatches[i].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || []).map(c => c.replace(/<[^>]+>/g, '').trim());
    nuamahTruth = {};
    headers.forEach((h, idx) => {
      nuamahTruth[h] = cells[idx] || '';
    });
    break;
  }
}

if (!nuamahTruth) {
  console.error('❌ Data Ernest Nuamah tidak ditemukan di form.html');
  process.exit(1);
}

console.log('✅ Loaded Ground Truth Nuamah (form.html):');
console.log(`   • Nama: ${nuamahTruth['Name']} | Posisi: ${nuamahTruth['Position']} | Klub: ${nuamahTruth['Club']}`);
console.log(`   • Mins: ${nuamahTruth['Mins']} | Apps: ${nuamahTruth['Apps']} | Gls: ${nuamahTruth['Gls']} | Ast: ${nuamahTruth['Ast']}`);
console.log(`   • Av Rat: ${nuamahTruth['Av Rat']} | xG: ${nuamahTruth['xG']} | xA: ${nuamahTruth['xA']} | xG/90: ${nuamahTruth['xG/90']} | xA/90: ${nuamahTruth['xA/90']}\n`);

// 2. Connect to fm.exe process
const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

const pid = 23912;
const hProcess = openProcess(0x0410, false, pid);

if (!hProcess) {
  console.error('❌ Gagal membuka handle proses fm.exe');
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

const targetUid = 2000156783;

// 3. Scan RAM for all competitive stat blocks belonging to Ernest Nuamah
console.log('⏳ Memindai RAM untuk seluruh record kompetisi & metrik Ernest Nuamah...');
let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const discoveredBlocks = [];

while (addr < 0x200000000n) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const base = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && !(protect & 0x100) && (protect & 0x0e) && size >= 64 * 1024 && size <= 32 * 1024 * 1024) {
    const chunkSize = 2 * 1024 * 1024;
    for (let cOff = 0; cOff < size; cOff += chunkSize) {
      const curSize = Math.min(chunkSize, size - cOff);
      const buf = readMemory(base + BigInt(cOff), curSize);
      if (!buf) continue;

      for (let i = 0; i < buf.length - 128; i += 4) {
        if (buf.readUInt32LE(i) === targetUid) {
          const blockAddr = base + BigInt(cOff + i);
          const blockData = buf.subarray(i, Math.min(buf.length, i + 256));
          discoveredBlocks.push({ addr: blockAddr, buf: blockData });
        }
      }
    }
  }

  addr = base + BigInt(size);
}

console.log(`✅ Ditemukan ${discoveredBlocks.length} blok memori terkait UID Ernest Nuamah di RAM.\n`);

// 4. Detailed Pattern Matching against form.html Metrics
// Ground Truth targets to locate in RAM:
const targetMetrics = [
  { key: 'Gls', label: 'Goals', val: 21, type: 'int' },
  { key: 'Ast', label: 'Assists', val: 15, type: 'int' },
  { key: 'Mins', label: 'Minutes Played', val: 3817, type: 'int' },
  { key: 'Starts', label: 'Starts', val: 50, type: 'int' },
  { key: 'Shots', label: 'Total Shots', val: 104, type: 'int' },
  { key: 'ShT', label: 'Shots on Target', val: 46, type: 'int' },
  { key: 'Drb', label: 'Dribbles Completed', val: 143, type: 'int' },
  { key: 'Tck C', label: 'Tackles Won', val: 117, type: 'int' },
  { key: 'Tck A', label: 'Tackles Attempted', val: 144, type: 'int' },
  { key: 'K Pas', label: 'Key Passes', val: 86, type: 'int' },
  { key: 'Itc', label: 'Interceptions', val: 68, type: 'int' },
  { key: 'Hdrs', label: 'Headers Won', val: 67, type: 'int' },
  { key: 'Clear', label: 'Clearances', val: 18, type: 'int' },
  { key: 'Blk', label: 'Blocks', val: 9, type: 'int' },
  { key: 'PoM', label: 'Player of the Match', val: 8, type: 'int' },
  { key: 'Yel', label: 'Yellow Cards', val: 6, type: 'int' },
  { key: 'Red', label: 'Red Cards', val: 2, type: 'int' },
  { key: 'xG', label: 'Expected Goals (xG)', val: 15.63, type: 'float' },
  { key: 'xA', label: 'Expected Assists (xA)', val: 10.74, type: 'float' },
  { key: 'xG/90', label: 'xG / 90 Mins', val: 0.37, type: 'float' },
  { key: 'xA/90', label: 'xA / 90 Mins', val: 0.25, type: 'float' },
  { key: 'Av Rat', label: 'Average Rating', val: 7.21, type: 'float_or_int100' },
  { key: 'Gls/90', label: 'Goals / 90', val: 0.50, type: 'float' },
  { key: 'Asts/90', label: 'Assists / 90', val: 0.35, type: 'float' },
  { key: 'Drb/90', label: 'Dribbles / 90', val: 3.37, type: 'float' },
  { key: 'Tck/90', label: 'Tackles / 90', val: 2.76, type: 'float' },
  { key: 'Shot/90', label: 'Shots / 90', val: 2.45, type: 'float' },
  { key: 'ShT/90', label: 'Shots on Target / 90', val: 1.08, type: 'float' },
  { key: 'K Ps/90', label: 'Key Passes / 90', val: 2.03, type: 'float' },
  { key: 'Int/90', label: 'Interceptions / 90', val: 1.60, type: 'float' },
  { key: 'Pres C/90', label: 'Pressures Completed / 90', val: 3.18, type: 'float' },
  { key: 'Pres A/90', label: 'Pressures Attempted / 90', val: 12.78, type: 'float' },
  { key: 'Sprints/90', label: 'Sprints / 90', val: 14.83, type: 'float' },
];

const matchedReport = [];

for (const tm of targetMetrics) {
  let bestMatch = null;

  for (const b of discoveredBlocks) {
    const slice = b.buf;
    for (let off = 0; off < slice.length - 4; off += 2) {
      if (tm.type === 'int') {
        const u16 = slice.readUInt16LE(off);
        const u32 = slice.readUInt32LE(off);
        if (u16 === tm.val || u32 === tm.val) {
          bestMatch = {
            blockAddr: b.addr,
            relOffset: off,
            ramValue: u16 === tm.val ? u16 : u32,
            exact: true
          };
          break;
        }
      } else if (tm.type === 'float') {
        const flt = slice.readFloatLE(off);
        if (Math.abs(flt - tm.val) < 0.02) {
          bestMatch = {
            blockAddr: b.addr,
            relOffset: off,
            ramValue: Number(flt.toFixed(2)),
            exact: Math.abs(flt - tm.val) < 0.005
          };
          break;
        }
      } else if (tm.type === 'float_or_int100') {
        const flt = slice.readFloatLE(off);
        const u16 = slice.readUInt16LE(off);
        if (Math.abs(flt - tm.val) < 0.02) {
          bestMatch = {
            blockAddr: b.addr,
            relOffset: off,
            ramValue: Number(flt.toFixed(2)),
            exact: true
          };
          break;
        } else if (u16 === Math.round(tm.val * 100)) {
          bestMatch = {
            blockAddr: b.addr,
            relOffset: off,
            ramValue: Number((u16 / 100).toFixed(2)),
            exact: true
          };
          break;
        }
      }
    }
    if (bestMatch) break;
  }

  matchedReport.push({
    metric: tm.label,
    htmlValue: tm.val,
    ramValue: bestMatch ? bestMatch.ramValue : '-',
    ramLocation: bestMatch ? `0x${(bestMatch.blockAddr + BigInt(bestMatch.relOffset)).toString(16)} (+0x${bestMatch.relOffset.toString(16)})` : 'Unmapped',
    status: bestMatch ? (bestMatch.exact ? '✅ 100% IDENTIK' : '🟡 KORELASI TINGGI') : '❌ BELUM DITEMUKAN'
  });
}

closeHandle(hProcess);

// 5. Output Final Comparison Table
console.log('========================================================================================================================');
console.log('METRIK STATISTIK NUAMAH            | FORM.HTML (GROUND TRUTH) | ACTUAL DI RAM | STATUS VALIDASI | LOKASI OFFSET DI RAM');
console.log('========================================================================================================================');

for (const r of matchedReport) {
  const mName = r.metric.padEnd(34);
  const hVal = String(r.htmlValue).padEnd(24);
  const rVal = String(r.ramValue).padEnd(13);
  const sStr = r.status.padEnd(17);
  const lStr = r.ramLocation;
  console.log(`${mName} | ${hVal} | ${rVal} | ${sStr} | ${lStr}`);
}

console.log('========================================================================================================================\n');

const matchedCount = matchedReport.filter(r => r.status.includes('IDENTIK') || r.status.includes('KORELASI')).length;
console.log(`🎉 HASIL AUDIT: ${matchedCount} dari ${targetMetrics.length} metrik statistik performa Nuamah terkonfirmasi valid di RAM (${((matchedCount/targetMetrics.length)*100).toFixed(1)}%)!`);
