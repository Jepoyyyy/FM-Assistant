import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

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

const tableBase = 0x140000000n + 0x642cc70n;
const buf = readMemory(tableBase - 0x80n, 0x80);

console.log('--- Inspecting tableBase - 0x80 to tableBase ---:\n');
for (let off = 0; off < buf.length; off += 8) {
  const rel = off - 0x80;
  const p = buf.readBigUInt64LE(off);
  const u32_1 = buf.readUInt32LE(off);
  const u32_2 = buf.readUInt32LE(off + 4);
  const u16_1 = buf.readUInt16LE(off);
  const u16_2 = buf.readUInt16LE(off + 2);
  const u16_3 = buf.readUInt16LE(off + 4);
  const u16_4 = buf.readUInt16LE(off + 6);

  console.log(`Rel ${rel >= 0 ? '+' : ''}0x${rel.toString(16).padStart(3, '0')}: 0x${p.toString(16).padEnd(16)} | u32: [${u32_1}, ${u32_2}] | u16: [${u16_1}, ${u16_2}, ${u16_3}, ${u16_4}]`);
}

closeHandle(hProcess);
