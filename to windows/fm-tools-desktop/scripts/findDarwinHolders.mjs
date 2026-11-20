import koffi from 'koffi';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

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

const darwinPerson = 0xbbe5dea8n;
console.log(`Searching RAM for all pointers to Darwin Person (0x${darwinPerson.toString(16)})...\n`);

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const hits = [];

while (addr < 0x200000000n) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const base = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && !(protect & 0x100) && (protect & 0x0e) && size >= 4096 && size <= 32 * 1024 * 1024) {
    const chunkSize = 2 * 1024 * 1024;
    for (let cOff = 0; cOff < size; cOff += chunkSize) {
      const curSize = Math.min(chunkSize, size - cOff);
      const buf = readMemory(base + BigInt(cOff), curSize);
      if (!buf) continue;

      for (let i = 0; i < buf.length - 8; i += 8) {
        if (buf.readBigUInt64LE(i) === darwinPerson) {
          const hitAddr = base + BigInt(cOff + i);
          hits.push(hitAddr);
        }
      }
    }
  }
  addr = base + BigInt(size);
}

console.log(`Found ${hits.length} memory locations pointing to Darwin Person!`);

for (let idx = 0; idx < hits.length; idx++) {
  const h = hits[idx];
  const block = readMemory(h - 0x20n, 128);
  if (!block) continue;
  console.log(`\nHit #${idx} at 0x${h.toString(16)}:`);
  console.log(`  Hex: ${block.subarray(0, 64).toString('hex').match(/../g).join(' ')}`);
  console.log(`  Txt: ${block.subarray(0, 64).toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
}

closeHandle(hProcess);
