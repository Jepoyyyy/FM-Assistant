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

const addresses = [0x48150edcn, 0x5b99e018n, 0x57fb0044n];

console.log('================================================================================');
console.log('   PEMBEDAHAN BLOK STATISTIK PERTANDINGAN MURNI DI RAM                          ');
console.log('================================================================================\n');

for (const a of addresses) {
  console.log(`--------------------------------------------------------------------------------`);
  console.log(`Alamat: 0x${a.toString(16)} (Membaca 256 Bytes):`);
  console.log(`--------------------------------------------------------------------------------`);
  const buf = readMemory(a, 256);
  if (!buf) continue;

  for (let i = 0; i < buf.length; i += 16) {
    const chunk = buf.subarray(i, i + 16);
    console.log(`+0x${i.toString(16).padStart(3, '0')}: ${chunk.toString('hex').match(/../g).join(' ')} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
  }

  // Scan for floats (xG, ratings)
  const floats = [];
  for (let j = 0; j < buf.length - 4; j += 4) {
    const f = buf.readFloatLE(j);
    if (!Number.isNaN(f) && f >= 0.05 && f <= 50.0) {
      floats.push(`+0x${j.toString(16)}:${f.toFixed(2)}`);
    }
  }
  console.log(`\nFloats: ${floats.join(', ')}`);

  // Scan for integers
  const u16s = [];
  for (let j = 0; j < buf.length - 2; j += 2) {
    const u = buf.readUInt16LE(j);
    if (u > 0 && u <= 5000) {
      u16s.push(`+0x${j.toString(16)}:${u}`);
    }
  }
  console.log(`Integers: ${u16s.slice(0, 20).join(', ')}\n`);
}

closeHandle(hProcess);
