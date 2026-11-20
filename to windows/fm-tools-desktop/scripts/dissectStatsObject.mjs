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
  { name: 'Enzo Le Fée', addr: 0xa876dcf8n },
  { name: 'Julien Duranville', addr: 0xa876f318n },
  { name: 'Rome-Jayden Owusu-Oduro', addr: 0xa876c150n },
  { name: 'Darwin Núñez', addr: 0xa8767d18n }
];

console.log('================================================================================');
console.log('   PEMBEDAHAN MURNI STRUCT STATISTIK PEMAIN (VTABLE 0x145a6c858) DI RAM        ');
console.log('================================================================================\n');

for (const t of statsTargets) {
  const buf = readMemory(t.addr, 256);
  if (!buf) continue;

  console.log(`--------------------------------------------------------------------------------`);
  console.log(`Pemain: ${t.name} (Alamat Struct: 0x${t.addr.toString(16)})`);
  console.log(`--------------------------------------------------------------------------------`);

  console.log('Hex Dump (0x00 - 0x80):');
  for (let i = 0; i < 0x80; i += 16) {
    const chunk = buf.subarray(i, i + 16);
    console.log(`  +0x${i.toString(16).padStart(2, '0')}: ${chunk.toString('hex').match(/../g).join(' ')} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
  }

  // Check pointers inside this stats object (e.g., vectors, arrays)
  console.log('\nPointers di dalam Stats Object:');
  for (let off = 0x08; off < 0x80; off += 8) {
    const p = buf.readBigUInt64LE(off);
    if (p > 0x10000000n && p < 0x200000000n && (p & 3n) === 0n) {
      const targetBuf = readMemory(p, 32);
      if (targetBuf) {
        console.log(`  +0x${off.toString(16).padStart(2, '0')} -> 0x${p.toString(16)}: ${targetBuf.subarray(0, 16).toString('hex').match(/../g).join(' ')} | ${targetBuf.subarray(0, 16).toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
      }
    }
  }

  console.log('\nIntegers & Numbers:');
  const nums = [];
  for (let off = 0x08; off < 0x80; off += 2) {
    const u16 = buf.readUInt16LE(off);
    if (u16 > 0 && u16 < 5000) {
      nums.push(`+0x${off.toString(16)}:${u16}`);
    }
  }
  console.log(`  Non-zero uint16: ${nums.slice(0, 15).join(', ')}`);
  console.log('');
}

closeHandle(hProcess);
