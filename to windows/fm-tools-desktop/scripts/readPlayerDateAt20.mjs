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

const darwinBase = 0xb0d9ae30n;
const nuamahBase = 0xb21c4638n;

for (const [name, pBase] of [['Darwin', darwinBase], ['Nuamah', nuamahBase]]) {
  const b = readMemory(pBase + 0x18n, 24);
  console.log(`--- ${name} (0x${pBase.toString(16)}) ---`);
  for (let off = 0; off < b.length; off += 2) {
    const u16 = b.readUInt16LE(off);
    const rel = off + 0x18;
    console.log(`  +0x${rel.toString(16)}: u16=${u16} (hex: 0x${b.subarray(off, off + 2).toString('hex')})`);
  }
}

closeHandle(hProcess);
