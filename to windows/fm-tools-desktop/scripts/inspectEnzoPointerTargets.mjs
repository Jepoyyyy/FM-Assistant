import koffi from 'koffi';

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

const enzoBase = 0xbc871b60n;
const offsets = [
  0x0f0, 0x0f8, 0x100, 0x110, 0x120, 0x128, 0x168, 0x1d8, 0x1e0, 0x308, 0x310, 0x318, 0x348, 0x388
];

console.log('Inspecting targets of Enzo Le Fee pointers:\n');

for (const off of offsets) {
  const pBuf = readMemory(enzoBase + BigInt(off), 8);
  const ptr = pBuf.readBigUInt64LE(0);
  const objBuf = readMemory(ptr, 128);
  if (!objBuf) continue;

  console.log(`================================================================================`);
  console.log(`Pointer at +0x${off.toString(16).padStart(3, '0')} -> 0x${ptr.toString(16)}:`);
  console.log(`  Hex: ${objBuf.subarray(0, 32).toString('hex').match(/../g).join(' ')}`);
  console.log(`  Txt: ${objBuf.subarray(0, 32).toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);

  // Scan for year integers (2020..2030)
  const years = [];
  for (let j = 0; j < objBuf.length - 2; j += 2) {
    const y = objBuf.readUInt16LE(j);
    if (y >= 2020 && y <= 2030) years.push(`+0x${j.toString(16)}: ${y}`);
  }
  if (years.length > 0) console.log(`  🎯 Years found: ${years.join(', ')}`);

  // Scan for floats (0.1 .. 10.0)
  const floats = [];
  for (let j = 0; j < objBuf.length - 4; j += 4) {
    const f = objBuf.readFloatLE(j);
    if (f >= 0.1 && f <= 10.0 && !Number.isNaN(f)) {
      floats.push(`+0x${j.toString(16)}: ${f.toFixed(2)}`);
    }
  }
  if (floats.length > 0) console.log(`  📊 Floats found: ${floats.slice(0, 6).join(', ')}`);
}

closeHandle(hProcess);
