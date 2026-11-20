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
  { name: 'Ernest Nuamah', base: 0xbacee2c0n },
  { name: 'Julien Duranville', base: 0xbacf0db8n },
  { name: 'Enzo Le Fée', base: 0xbc871b60n },
  { name: 'Rome-Jayden Owusu-Oduro', base: 0xbbafcd78n },
  { name: 'Darwin Núñez', base: 0xbbe5dea8n }
];

console.log('================================================================================');
console.log('   PEMERIKSAAN MATCH HISTORY & FORM POINTER (+0x100) PADA 5 PEMAIN              ');
console.log('================================================================================\n');

for (const p of players) {
  const pBuf = readMemory(p.base, 0x458);
  if (!pBuf) continue;

  const ptr100 = pBuf.readBigUInt64LE(0x100);
  console.log(`[${p.name}] Base: 0x${p.base.toString(16)} | Pointer +0x100: 0x${ptr100.toString(16)}`);

  if (ptr100 > 0x10000000n && ptr100 < 0x200000000n && (ptr100 & 3n) === 0n) {
    const mBuf = readMemory(ptr100, 120);
    if (mBuf) {
      console.log(`   Hex Dump Awal 48B: ${mBuf.subarray(0, 48).toString('hex').match(/../g).join(' ')}`);
      // Parse match entries (each 24 bytes)
      const ratings = [];
      for (let i = 0; i < 5; i++) {
        const entryOff = i * 24;
        if (entryOff + 24 > mBuf.length) break;
        const mPtr = mBuf.readBigUInt64LE(entryOff);
        const mId = mBuf.readUInt32LE(entryOff + 8);
        const u1 = mBuf.readUInt16LE(entryOff + 16);
        const u2 = mBuf.readUInt16LE(entryOff + 18);
        if (mId > 0 && mId < 5000000) {
          ratings.push(`Match #${mId} (u1:${u1}, u2:${u2})`);
        }
      }
      console.log(`   Matches Found: [${ratings.join(' | ')}]`);
    }
  }
  console.log('');
}

closeHandle(hProcess);
