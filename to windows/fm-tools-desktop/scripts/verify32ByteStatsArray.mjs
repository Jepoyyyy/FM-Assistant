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

const arrayBase = 0x5b99e018n;
const buf = readMemory(arrayBase, 1024);

console.log('================================================================================');
console.log('   ARRAY STATISTIK PERTANDINGAN 32-BYTE (STRIDE 0x20) MURNI DARI RAM           ');
console.log('   Alamat Base: 0x' + arrayBase.toString(16) + ' | Vtable: 0x145a79878           ');
console.log('================================================================================\n');

for (let i = 0; i < 25; i++) {
  const off = i * 0x20;
  const uid = buf.readUInt32LE(off);
  const teamPtr = buf.readBigUInt64LE(off + 8);
  const statVal1 = buf.readUInt32LE(off + 0x10);
  const apps = buf.readUInt32LE(off + 0x14);
  const vtable = buf.readBigUInt64LE(off + 0x18);

  if (vtable !== 0x145a79878n && vtable !== 0x145a79848n) {
    if (uid === 0) break;
  }

  console.log(`[Record #${(i + 1).toString().padStart(2)}] UID: ${uid.toString().padEnd(10)} | Apps: ${apps.toString().padStart(2)} | Metric Val: ${statVal1.toString().padStart(8)} | Vtable: 0x${vtable.toString(16)} | Addr: 0x${(arrayBase + BigInt(off)).toString(16)}`);
}

closeHandle(hProcess);
