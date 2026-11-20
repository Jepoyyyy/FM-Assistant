import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 23952;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

const tableStart = 0x8eb99000n;
const buf = readMemory(tableStart, 4096);

console.log('--- Scanning 4KB block around 0x8eb99800 for all records ---\n');

let parsed = [];
for (let i = 0; i < buf.length - 64; i += 4) {
  const marker = buf[i + 4];
  if (marker === 0x09) {
    const len1 = buf.readUInt32LE(i + 5);
    if (len1 >= 2 && len1 <= 20 && i + 9 + len1 + 4 < buf.length) {
      const s1 = buf.subarray(i + 9, i + 9 + len1).toString('utf8');
      const len2 = buf.readUInt32LE(i + 9 + len1);
      if (len2 >= 2 && len2 <= 25 && i + 9 + len1 + 4 + len2 < buf.length) {
        const s2 = buf.subarray(i + 9 + len1 + 4, i + 9 + len1 + 4 + len2).toString('utf8');
        if (/^[A-Za-z\u00C0-\u017F\s\.\-']+$/.test(s1) && /^[A-Za-z\u00C0-\u017F\s\.\-']+$/.test(s2)) {
          const uid = buf.readUInt32LE(i);
          parsed.push({
            rel: i,
            absAddr: '0x' + (tableStart + BigInt(i)).toString(16),
            uid,
            name: `${s1} ${s2}`
          });
          i += 9 + len1 + 4 + len2;
        }
      }
    }
  }
}

console.log(`Total valid records parsed in this block: ${parsed.length}`);
for (let idx = 0; idx < parsed.length; idx++) {
  const p = parsed[idx];
  const nextRel = idx + 1 < parsed.length ? parsed[idx + 1].rel : p.rel + 80;
  console.log(`[#${idx+1}] Rel +0x${p.rel.toString(16).padStart(3, '0')} (${p.absAddr}) | UID: ${String(p.uid).padEnd(10)} | ${p.name.padEnd(26)} | SlotSize: ${nextRel - p.rel}B`);
}

closeHandle(hProcess);
