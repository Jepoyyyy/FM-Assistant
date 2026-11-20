import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';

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

const tableStart = 0x7f000780n;
const stride = 0xb0;

console.log('--- Probing 0xB0 Stride from 0x7f000780 ---\n');

for (let i = 0; i < 20; i++) {
  const addr = tableStart + BigInt(i * stride);
  const b = readMemory(addr, stride);
  if (!b) break;
  const uid = b.readUInt32LE(0);
  const flt1 = b.readFloatLE(0x18);
  const flt2 = b.readFloatLE(0x20);
  const u16_1 = b.readUInt16LE(4);
  const u16_2 = b.readUInt16LE(6);
  
  const numStr = String(i + 1).padStart(2);
  const addrStr = '0x' + addr.toString(16);
  const uidStr = String(uid).padEnd(10);
  const flt1Str = flt1.toFixed(2).padStart(6);
  const flt2Str = flt2.toFixed(2).padStart(6);

  console.log(`[#${numStr}] ${addrStr} | UID: ${uidStr} | flt1: ${flt1Str} | flt2: ${flt2Str} | u16: ${u16_1}, ${u16_2}`);
}

closeHandle(hProcess);
