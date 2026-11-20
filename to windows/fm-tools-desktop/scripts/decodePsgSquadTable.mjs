import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 23912;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

// Darwin is at 0xcd25a2ac - 0x2b = 0xcd25a281 (or near 0xcd25a270)
const psgTableStart = 0xcd259500n;
const buf = readMemory(psgTableStart, 8 * 1024);

console.log('--- Scanning PSG Squad & Lineup Table at 0xcd259500 ---\n');

let offset = 0;
let psgPlayers = [];

while (offset < buf.length - 32) {
  const marker = buf[offset + 8];
  const uid1 = buf.readUInt32LE(offset);
  const uid2 = buf.readUInt32LE(offset + 4);

  if (uid1 > 10000 && uid1 < 1000000000 && uid1 === uid2 && marker === 0x09) {
    const len1 = buf.readUInt32LE(offset + 9);
    if (len1 >= 2 && len1 <= 20) {
      const name1 = buf.subarray(offset + 13, offset + 13 + len1).toString('utf8');
      const len2 = buf.readUInt32LE(offset + 13 + len1);
      if (len2 >= 2 && len2 <= 25) {
        const name2 = buf.subarray(offset + 13 + len1 + 4, offset + 13 + len1 + 4 + len2).toString('utf8');
        const nextPlayerSearchStart = offset + 13 + len1 + 4 + len2;

        let nextPlayerOffset = -1;
        for (let k = nextPlayerSearchStart; k < Math.min(buf.length - 8, offset + 140); k++) {
          const nu1 = buf.readUInt32LE(k);
          const nu2 = buf.readUInt32LE(k + 4);
          const nm = buf[k + 8];
          if (nu1 > 10000 && nu1 < 1000000000 && nu1 === nu2 && nm === 0x09) {
            nextPlayerOffset = k;
            break;
          }
        }

        const slotEnd = nextPlayerOffset !== -1 ? nextPlayerOffset : offset + 80;
        const statsChunk = buf.subarray(nextPlayerSearchStart, slotEnd);

        // Read all u16 and floats
        let u16s = [];
        let flts = [];
        for (let j = 0; j < statsChunk.length - 2; j += 2) {
          const val = statsChunk.readUInt16LE(j);
          if (val > 0 && val < 6000) u16s.push(`+0x${j.toString(16)}:${val}`);
        }
        for (let j = 0; j < statsChunk.length - 4; j += 4) {
          const f = statsChunk.readFloatLE(j);
          if (f > 0.05 && f < 10.0 && !Number.isNaN(f)) flts.push(`+0x${j.toString(16)}:${f.toFixed(2)}`);
        }

        psgPlayers.push({
          uid: uid1,
          name: `${name1} ${name2}`,
          u16s,
          flts,
          slotAddr: '0x' + (psgTableStart + BigInt(offset)).toString(16)
        });

        if (nextPlayerOffset !== -1) {
          offset = nextPlayerOffset;
          continue;
        }
      }
    }
  }
  offset += 1;
}

console.log(`Total PSG Players Decoded: ${psgPlayers.length}\n`);
for (let i = 0; i < psgPlayers.length; i++) {
  const p = psgPlayers[i];
  console.log(`[#${String(i+1).padStart(2)}] ${p.name.padEnd(28)} | UID: ${String(p.uid).padEnd(10)} | ${p.slotAddr}`);
  console.log(`     U16: ${p.u16s.join(', ')}`);
  console.log(`     Flt: ${p.flts.join(', ')}`);
}

closeHandle(hProcess);
