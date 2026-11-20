import koffi from 'koffi';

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

const tableStart = 0x7d7d1e00n;
const tableBuf = readMemory(tableStart, 16 * 1024); // 16 KB

console.log('--- Decoding Serialized Squad Performance Table ---\n');
let offset = 0;
let parsedCount = 0;

while (offset < tableBuf.length - 32 && parsedCount < 40) {
  const uid1 = tableBuf.readUInt32LE(offset);
  const uid2 = tableBuf.readUInt32LE(offset + 4);
  const marker = tableBuf[offset + 8];

  if (uid1 > 10000 && uid1 < 1000000000 && uid1 === uid2 && marker === 0x09) {
    const len1 = tableBuf.readUInt32LE(offset + 9);
    if (len1 >= 2 && len1 <= 25) {
      const name1 = tableBuf.subarray(offset + 13, offset + 13 + len1).toString('utf8');
      const len2 = tableBuf.readUInt32LE(offset + 13 + len1);
      if (len2 >= 2 && len2 <= 25) {
        const name2 = tableBuf.subarray(offset + 13 + len1 + 4, offset + 13 + len1 + 4 + len2).toString('utf8');
        const nextPlayerSearchStart = offset + 13 + len1 + 4 + len2;

        let nextPlayerOffset = -1;
        for (let k = nextPlayerSearchStart; k < Math.min(tableBuf.length - 8, offset + 140); k++) {
          const nu1 = tableBuf.readUInt32LE(k);
          const nu2 = tableBuf.readUInt32LE(k + 4);
          const nm = tableBuf[k + 8];
          if (nu1 > 10000 && nu1 < 1000000000 && nu1 === nu2 && nm === 0x09) {
            nextPlayerOffset = k;
            break;
          }
        }

        const slotEnd = nextPlayerOffset !== -1 ? nextPlayerOffset : offset + 80;
        const statsChunk = tableBuf.subarray(nextPlayerSearchStart, slotEnd);

        let flts = [];
        for (let j = 0; j < statsChunk.length - 4; j += 4) {
          const flt = statsChunk.readFloatLE(j);
          if (flt >= 0.05 && flt <= 10.0 && !Number.isNaN(flt)) {
            flts.push(flt.toFixed(2));
          }
        }

        parsedCount++;
        const pNum = String(parsedCount).padStart(2);
        const pUid = String(uid1).padEnd(10);
        const pName = (name1 + ' ' + name2).padEnd(28);
        const pSize = String(slotEnd - offset).padStart(3);
        const pFlts = flts.join(', ');

        console.log(`[#${pNum}] UID: ${pUid} | ${pName} | Size: ${pSize}B | Floats: [${pFlts}]`);

        if (nextPlayerOffset !== -1) {
          offset = nextPlayerOffset;
          continue;
        }
      }
    }
  }
  offset += 1;
}

closeHandle(hProcess);
