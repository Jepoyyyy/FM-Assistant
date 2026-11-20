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
  { name: 'Ernest Nuamah', base: 0xa8987cbcn },
  { name: 'Julien Duranville', base: 0xbacf0db8n },
  { name: 'Rome-Jayden Owusu-Oduro', base: 0xbbafcd78n },
  { name: 'Darwin Núñez', base: 0xbbe5dea8n },
  { name: 'Enzo Le Fée', base: 0xbc871b60n }
];

console.log('Comparing all 64-bit pointer offsets across 5 players:\n');

const validOffsets = [];

for (let off = 0; off < 0x458 - 8; off += 8) {
  let allValid = true;
  let ptrValues = [];

  for (const p of players) {
    const buf = readMemory(p.base + BigInt(off), 8);
    if (!buf) { allValid = false; break; }
    const ptr = buf.readBigUInt64LE(0);
    if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
      ptrValues.push('0x' + ptr.toString(16));
    } else {
      allValid = false;
      break;
    }
  }

  if (allValid) {
    console.log(`🎯 Universal Pointer at +0x${off.toString(16).padStart(3, '0')}: [${ptrValues.slice(0, 3).join(', ')}, ...]`);
    validOffsets.push(off);
  }
}

console.log(`\nTotal Universal Pointer Offsets Found: ${validOffsets.length}`);

closeHandle(hProcess);
