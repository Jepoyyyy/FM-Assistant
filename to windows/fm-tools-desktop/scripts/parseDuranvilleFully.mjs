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

const pid = 23952;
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

// 1. Read Ground Truth from form.html for Julien Duranville
const formHtmlPath = path.join(__dirname, '../../form.html');
const rawHtml = fs.readFileSync(fs.existsSync(formHtmlPath) ? formHtmlPath : path.join(__dirname, '../form.html'), 'utf8');

const trMatches = rawHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
const headers = (trMatches[0].match(/<th[^>]*>([\s\S]*?)<\/th>/gi) || []).map(h => h.replace(/<[^>]+>/g, '').trim());

let duranvilleTruth = {};
for (let i = 1; i < trMatches.length; i++) {
  if (trMatches[i].includes('2000155483') || trMatches[i].includes('Julien Duranville')) {
    const cells = (trMatches[i].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || []).map(c => c.replace(/<[^>]+>/g, '').trim());
    headers.forEach((h, idx) => {
      duranvilleTruth[h] = cells[idx] || '';
    });
    break;
  }
}

console.log('================================================================================');
console.log('   PARSED NESTED RECORD ARRAY: JULIEN DURANVILLE (UID: 2000155483)             ');
console.log('================================================================================\n');

console.log('GROUND TRUTH DARI FORM.HTML:');
console.log(`• Nama: ${duranvilleTruth['Name']} | Posisi: ${duranvilleTruth['Position']} | Klub: ${duranvilleTruth['Club']}`);
console.log(`• Menit: ${duranvilleTruth['Mins']} | Apps: ${duranvilleTruth['Apps']} (Starts: ${duranvilleTruth['Starts']})`);
console.log(`• Gol: ${duranvilleTruth['Gls']} | Assist: ${duranvilleTruth['Ast']} | Av Rat: ${duranvilleTruth['Av Rat']}`);
console.log(`• xG: ${duranvilleTruth['xG']} (xG/90: ${duranvilleTruth['xG/90']}) | xA: ${duranvilleTruth['xA']} (xA/90: ${duranvilleTruth['xA/90']})`);
console.log(`• Shots: ${duranvilleTruth['Shots']} (ShT: ${duranvilleTruth['ShT']}) | Dribbles: ${duranvilleTruth['Drb']} (Drb/90: ${duranvilleTruth['Drb/90']})`);
console.log(`• Tackles: ${duranvilleTruth['Tck C']}/${duranvilleTruth['Tck A']} | Key Passes: ${duranvilleTruth['K Pas']} | Interceptions: ${duranvilleTruth['Itc']}\n`);

// 2. Read RAM around 0x8eb99850
const targetUid = 2000155483; // 0x7737F35B
const arraySearchStart = 0x8eb99800n;
const bigBuf = readMemory(arraySearchStart, 4096);

if (!bigBuf) {
  console.error('Gagal membaca memori.');
  process.exit(1);
}

// Find all record boundaries of Duranville
const duranvilleRecords = [];
let offset = 0;

while (offset < bigBuf.length - 30) {
  const uid = bigBuf.readUInt32LE(offset);
  if (uid === targetUid) {
    const marker = bigBuf[offset + 4];
    if (marker === 0x09) {
      const len1 = bigBuf.readUInt32LE(offset + 5);
      if (len1 >= 2 && len1 <= 20) {
        const s1 = bigBuf.subarray(offset + 9, offset + 9 + len1).toString('utf8');
        const len2 = bigBuf.readUInt32LE(offset + 9 + len1);
        if (len2 >= 2 && len2 <= 25) {
          const s2 = bigBuf.subarray(offset + 9 + len1 + 4, offset + 9 + len1 + 4 + len2).toString('utf8');
          const headerEnd = offset + 9 + len1 + 4 + len2;

          // Find where this record ends (either next player or next record marker)
          let nextOffset = -1;
          for (let k = headerEnd; k < Math.min(bigBuf.length - 8, offset + 200); k++) {
            if (bigBuf[k + 4] === 0x09 && bigBuf.readUInt32LE(k + 5) >= 2 && bigBuf.readUInt32LE(k + 5) <= 25) {
              nextOffset = k;
              break;
            }
          }

          const slotSize = nextOffset !== -1 ? (nextOffset - offset) : 96;
          duranvilleRecords.push({
            index: duranvilleRecords.length + 1,
            startAddr: '0x' + (arraySearchStart + BigInt(offset)).toString(16),
            size: slotSize,
            fullName: `${s1} ${s2}`,
            uid,
            rawSlice: bigBuf.subarray(offset, offset + slotSize)
          });

          if (nextOffset !== -1) {
            offset = nextOffset;
            continue;
          }
        }
      }
    }
  }
  offset += 1;
}

closeHandle(hProcess);

console.log(`Ditemukan ${duranvilleRecords.length} sub-record dalam nested array Julien Duranville:\n`);

// 3. Print parsed fields of each record
for (const rec of duranvilleRecords) {
  console.log('================================================================================');
  console.log(`SUB-RECORD #${rec.index} | ALAMAT: ${rec.startAddr} | UKURAN: ${rec.size} BYTES`);
  console.log(`Pemain: ${rec.fullName} (UID: ${rec.uid})`);
  console.log(`Hex: ${rec.rawSlice.toString('hex').match(/../g).join(' ')}`);
  console.log('================================================================================');
  console.log('OFFSET | RAW HEX        | UINT16           | UINT32       | FLOAT32     | INTERPRETASI BINER');
  console.log('-------+----------------+------------------+--------------+-------------+-------------------');

  const s = rec.rawSlice;
  for (let j = 0; j < s.length; j += 4) {
    const offStr = `+0x${j.toString(16).padStart(2, '0')}`.padEnd(6);
    const hexStr = s.subarray(j, Math.min(s.length, j + 4)).toString('hex').match(/../g).join(' ').padEnd(14);

    let u16_1 = j + 2 <= s.length ? s.readUInt16LE(j) : '-';
    let u16_2 = j + 4 <= s.length ? s.readUInt16LE(j + 2) : '-';
    const u16Str = `${u16_1}, ${u16_2}`.padEnd(16);

    const u32Str = (j + 4 <= s.length ? String(s.readUInt32LE(j)) : '-').padEnd(12);

    let fltStr = '-'.padEnd(11);
    if (j + 4 <= s.length) {
      const flt = s.readFloatLE(j);
      if (!Number.isNaN(flt) && Math.abs(flt) >= 0.001 && Math.abs(flt) <= 10000) {
        fltStr = flt.toFixed(4).padEnd(11);
      }
    }

    const txt = s.subarray(j, Math.min(s.length, j + 4)).toString('latin1').replace(/[^\x20-\x7E]/g, '.');

    // Display row
    console.log(`${offStr} | ${hexStr} | ${u16Str} | ${u32Str} | ${fltStr} | "${txt}"`);
  }
  console.log('');
}

console.log('[BATAS AKHIR NESTED ARRAY JULIEN DURANVILLE TERCAPAI]');
