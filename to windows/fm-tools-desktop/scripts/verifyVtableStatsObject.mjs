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

const players = [
  { name: 'Enzo Le Fée', base: 0xbc871b60n },
  { name: 'Julien Duranville', base: 0xbacf0db8n },
  { name: 'Rome-Jayden Owusu-Oduro', base: 0xbbafcd78n },
  { name: 'Darwin Núñez', base: 0xbbe5dea8n },
  { name: 'Ernest Nuamah', base: 0xa8987cbcn }
];

console.log('Searching for Stats Object Vtable (0x145a6c858) across all 5 players:\n');

for (const p of players) {
  const pBuf = readMemory(p.base, 0x458);
  if (!pBuf) continue;

  let found = false;
  for (let off = 0; off < 0x458 - 8; off += 4) {
    const ptr = pBuf.readBigUInt64LE(off);
    if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
      const objBuf = readMemory(ptr, 16);
      if (objBuf) {
        const vtable = objBuf.readBigUInt64LE(0);
        if (vtable === 0x145a6c858n) {
          console.log(`🎯 ${p.name.padEnd(25)}: Found at struct offset +0x${off.toString(16).padStart(3, '0')} -> Stats Object at 0x${ptr.toString(16)} (vtable 0x145a6c858)`);
          found = true;
          break;
        }
      }
    }
  }
  if (!found) {
    console.log(`❌ ${p.name.padEnd(25)}: Vtable 0x145a6c858 not found directly in struct.`);
  }
}

closeHandle(hProcess);
