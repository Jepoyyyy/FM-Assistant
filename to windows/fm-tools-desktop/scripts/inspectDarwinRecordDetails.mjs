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

const recBase = 0xd14f0300n;
const buf = readMemory(recBase, 0x180);

console.log('Detailed dump of Darwin Nunez Match Stats Record at 0xd14f0300:\n');
for (let i = 0; i < buf.length; i += 16) {
  const chunk = buf.subarray(i, i + 16);
  const hex = chunk.toString('hex').match(/../g).join(' ');
  const txt = chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.');
  console.log('+' + i.toString(16).padStart(3, '0') + ': ' + hex.padEnd(48) + ' |' + txt + '|');
}

console.log('\n--- Decoded values (uint16, uint32, float32) ---');
for (let i = 0; i < buf.length - 4; i += 2) {
  const u16 = buf.readUInt16LE(i);
  const u32 = buf.readUInt32LE(i);
  const flt = buf.readFloatLE(i);

  if (u16 > 0 && u16 < 4000) {
    console.log(`  +0x${i.toString(16).padStart(2, '0')}: u16=${u16} (u32=${u32})`);
  }
  if (flt > 0.05 && flt < 10.0 && !Number.isNaN(flt) && (i % 4 === 0)) {
    console.log(`  +0x${i.toString(16).padStart(2, '0')} [FLOAT]: ${flt.toFixed(4)}`);
  }
}

closeHandle(hProcess);
