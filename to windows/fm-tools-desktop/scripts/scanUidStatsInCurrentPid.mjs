import koffi from 'koffi';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

const pid = 23952;
const hProcess = openProcess(0x0410, false, pid);

if (!hProcess) {
  console.error('Gagal membuka handle proses fm.exe');
  process.exit(1);
}

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

const targets = [
  { name: 'Ernest Nuamah', uid: 2000156783 },
  { name: 'Julien Duranville', uid: 2000155483 },
  { name: 'Enzo Le Fée', uid: 49040114 },
  { name: 'Rome-Jayden Owusu-Oduro', uid: 2000014080 }
];

console.log('================================================================================');
console.log('   PEMINDAIAN BLOK STATISTIK BERDASARKAN UID PEMAIN DI RAM (PID ' + pid + ')     ');
console.log('================================================================================\n');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const hits = new Map();
targets.forEach(t => hits.set(t.uid, []));

while (addr < 0x200000000n) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const base = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && !(protect & 0x100) && (protect & 0x0e) && size >= 64 * 1024 && size <= 32 * 1024 * 1024) {
    const chunkSize = 2 * 1024 * 1024;
    for (let cOff = 0; cOff < size; cOff += chunkSize) {
      const curSize = Math.min(chunkSize, size - cOff);
      const buf = readMemory(base + BigInt(cOff), curSize);
      if (!buf) continue;

      for (let i = 0; i < buf.length - 128; i += 4) {
        const u = buf.readUInt32LE(i);
        if (hits.has(u)) {
          const blockAddr = base + BigInt(cOff + i);
          // Check if this block has stats characteristics (not Person struct where CA is at +0x28)
          // In Person struct, UID is at +0xAC (so u is at +0xAC). But in Stats block, UID is at +0x00!
          hits.get(u).push({ addr: blockAddr, buf: buf.subarray(i, Math.min(buf.length, i + 128)) });
        }
      }
    }
  }
  addr = base + BigInt(size);
}

for (const t of targets) {
  const list = hits.get(t.uid);
  console.log(`\n--------------------------------------------------------------------------------`);
  console.log(`Pemain: ${t.name} (UID: ${t.uid}) -> Ditemukan ${list.length} lokasi UID di RAM:`);
  console.log(`--------------------------------------------------------------------------------`);

  for (let idx = 0; idx < list.length; idx++) {
    const h = list[idx];
    console.log(`[Hit #${idx + 1}] Alamat: 0x${h.addr.toString(16)}`);
    console.log(`   Hex (0x00 - 0x40): ${h.buf.subarray(0, 64).toString('hex').match(/../g).join(' ')}`);
    console.log(`   Txt (0x00 - 0x40): ${h.buf.subarray(0, 64).toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);

    // Decode candidate integers
    const u16s = [];
    for (let off = 0; off < 64; off += 2) {
      const val = h.buf.readUInt16LE(off);
      if (val > 0 && val < 500) u16s.push(`+0x${off.toString(16)}:${val}`);
    }
    console.log(`   uint16: ${u16s.slice(0, 10).join(', ')}`);
  }
}

closeHandle(hProcess);
