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

const targets = [
  { name: 'Ernest Nuamah', addr: 0xa9481848n },
  { name: 'Enzo Le Fée', addr: 0xa91094f0n }
];

console.log('================================================================================');
console.log('   PEMBEDAHAN STRUCT DI OFFSET +0x100 (KANDIDAT FORM & STATS AKTIF)             ');
console.log('================================================================================\n');

for (const t of targets) {
  console.log(`Pemain: ${t.name} (Alamat: 0x${t.addr.toString(16)}):`);
  const buf = readMemory(t.addr, 128);
  if (!buf) continue;

  console.log(`  Hex: ${buf.subarray(0, 64).toString('hex').match(/../g).join(' ')}`);
  console.log(`  Txt: ${buf.subarray(0, 64).toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);

  // Decode uint16
  const u16s = [];
  for (let j = 0; j < 64; j += 2) {
    const val = buf.readUInt16LE(j);
    if (val > 0) u16s.push(`+0x${j.toString(16)}:${val}`);
  }
  console.log(`  Uint16s: ${u16s.join(', ')}\n`);
}

closeHandle(hProcess);
