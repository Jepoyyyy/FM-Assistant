import koffi from 'koffi';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

const pid = 4048;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) return buf;
  return null;
}

const targetUids = [
  { name: 'Erling Haaland (STC)', uid: 29179240 },
  { name: 'Thibaut Courtois (GK)', uid: 18024220 },
  { name: 'Virgil van Dijk (DC)', uid: 37020088 },
  { name: 'Kevin De Bruyne (MC, AMC)', uid: 18004457 },
  { name: 'Eduardo Camavinga (DM, MC, DL)', uid: 85139947 }
];

let addr = 0x90000000n;
const mbiBuf = Buffer.alloc(48);
const results = [];

while (addr < 0xd0000000n && results.length < targetUids.length) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const base = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && !(protect & 0x100) && (protect & 0x0e) && size >= 64 * 1024) {
    const chunkSize = 2 * 1024 * 1024;
    for (let cOff = 0; cOff < size; cOff += chunkSize) {
      const curSize = Math.min(chunkSize, size - cOff);
      const buf = readMemory(base + BigInt(cOff), curSize);
      if (!buf) continue;

      for (let i = 0; i < buf.length - 0x100; i += 4) {
        const u = buf.readUInt32LE(i);
        for (const tu of targetUids) {
          if (u === tu.uid) {
            const candBase = base + BigInt(cOff + i - 0xac);
            const pBuf = readMemory(candBase, 0x100);
            if (pBuf) {
              const ca = pBuf.readUInt16LE(0x28);
              const pa = pBuf.readUInt16LE(0x2a);
              if (ca >= 150 && ca <= 200 && pa >= ca && pa <= 200) {
                if (!results.some(r => r.uid === tu.uid)) {
                  results.push({ name: tu.name, uid: tu.uid, base: candBase, posBuf: pBuf.subarray(0x30, 0x3f) });
                }
              }
            }
          }
        }
      }
    }
  }
  addr = base + BigInt(size);
}

closeHandle(hProcess);

for (const r of results) {
  console.log(r.name + ':');
  const arr = [];
  for (let j = 0; j < 15; j++) {
    arr.push(`[${j}]: ${r.posBuf[j]}`);
  }
  console.log('  ' + arr.join(', '));
}
