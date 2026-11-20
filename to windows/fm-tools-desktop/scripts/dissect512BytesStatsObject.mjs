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

const statsTargets = [
  { name: 'Darwin Núñez', addr: 0xa8767d18n },
  { name: 'Enzo Le Fée', addr: 0xa876dcf8n },
  { name: 'Julien Duranville', addr: 0xa876f318n }
];

console.log('================================================================================');
console.log('   PEMBEDAHAN MURNI 512 BYTES STATS OBJECT (VTABLE 0x145a6c858) DI RAM          ');
console.log('================================================================================\n');

for (const t of statsTargets) {
  const buf = readMemory(t.addr, 512);
  if (!buf) continue;

  console.log(`================================================================================`);
  console.log(`Pemain: ${t.name} (Alamat: 0x${t.addr.toString(16)})`);
  console.log(`================================================================================`);

  for (let i = 0x80; i < 0x200; i += 16) {
    const chunk = buf.subarray(i, i + 16);
    console.log(`  +0x${i.toString(16).padStart(3, '0')}: ${chunk.toString('hex').match(/../g).join(' ')} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
  }

  // Cari semua float valid (0.01 - 100.0)
  const floats = [];
  for (let off = 0; off < 0x200 - 4; off += 4) {
    const f = buf.readFloatLE(off);
    if (!Number.isNaN(f) && f > 0.05 && f <= 100.0) {
      floats.push(`+0x${off.toString(16)}:${f.toFixed(2)}`);
    }
  }
  console.log(`\n  Floats (0.05 - 100.0): ${floats.join(', ')}`);

  // Cari semua integer uint16 (1 - 500)
  const u16s = [];
  for (let off = 0; off < 0x200 - 2; off += 2) {
    const u = buf.readUInt16LE(off);
    if (u > 0 && u <= 100) {
      u16s.push(`+0x${off.toString(16)}:${u}`);
    }
  }
  console.log(`\n  Integers uint16 (1 - 100): ${u16s.join(', ')}`);
  console.log('');
}

closeHandle(hProcess);
