import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

const pid = 23912;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

const darwinUid = 78090138;

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const hits = [];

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
        if (buf.readUInt32LE(i) === darwinUid) {
          const recAddr = base + BigInt(cOff + i);
          const slice = buf.subarray(i, Math.min(buf.length, i + 256));
          hits.push({ addr: recAddr, buf: slice });
        }
      }
    }
  }
  addr = base + BigInt(size);
}

console.log(`Inspecting ${hits.length} records for Darwin Nunez:\n`);

for (let idx = 0; idx < hits.length; idx++) {
  const h = hits[idx];
  const slice = h.buf;

  // Look for text (name or club or comp)
  let strings = [];
  for (let j = 0; j < slice.length - 8; j++) {
    const len = slice.readUInt32LE(j);
    if (len >= 3 && len <= 35) {
      const str = slice.subarray(j + 4, j + 4 + len).toString('utf8');
      if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && slice[j + 4 + len] === 0) {
        strings.push(str);
        j += 4 + len - 1;
      }
    }
  }

  // Look for floats & ints
  let ints = [];
  let flts = [];
  for (let j = 0; j < slice.length - 4; j += 4) {
    const u32 = slice.readUInt32LE(j);
    const flt = slice.readFloatLE(j);
    if (u32 > 0 && u32 < 5000 && (u32 !== darwinUid)) ints.push(`+0x${j.toString(16)}:${u32}`);
    if (flt > 0.05 && flt < 10.0 && !Number.isNaN(flt)) flts.push(`+0x${j.toString(16)}:${flt.toFixed(2)}`);
  }

  if (strings.length > 0 || flts.length > 0) {
    console.log(`Record #${idx + 1} at 0x${h.addr.toString(16)}:`);
    if (strings.length > 0) console.log(`   Strings: ${strings.join(' | ')}`);
    if (flts.length > 0) console.log(`   Floats : ${flts.slice(0, 10).join(' | ')}`);
    if (ints.length > 0) console.log(`   Ints   : ${ints.slice(0, 10).join(' | ')}`);
    console.log('');
  }
}

closeHandle(hProcess);
