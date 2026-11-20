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

const darwinStatAddr = 0x932db208n;
const buf = readMemory(darwinStatAddr, 0x40);

console.log('--- Decoding Darwin Nunez Performance Struct (0x932db208) ---\n');
for (let off = 0; off < buf.length; off += 2) {
  const u16 = buf.readUInt16LE(off);
  const u8_1 = buf[off];
  const u8_2 = buf[off + 1];
  console.log(`+0x${off.toString(16).padStart(2, '0')}: u16=${String(u16).padEnd(6)} | bytes: [${u8_1}, ${u8_2}]`);
}

closeHandle(hProcess);
