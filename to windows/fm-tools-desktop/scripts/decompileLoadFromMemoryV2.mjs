import koffi from 'koffi';
import fs from 'node:fs';

const fsBuf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');
const peOffset = fsBuf.readUInt32LE(0x3c);
const numSections = fsBuf.readUInt16LE(peOffset + 0x06);
const optHeaderSize = fsBuf.readUInt16LE(peOffset + 0x14);
const secHeaderStart = peOffset + 0x18 + optHeaderSize;

function rvaToFileOffset(rva) {
  for (let i = 0; i < numSections; i++) {
    const sec = secHeaderStart + i * 40;
    const vSize = fsBuf.readUInt32LE(sec + 8);
    const vAddr = fsBuf.readUInt32LE(sec + 12);
    const rSize = fsBuf.readUInt32LE(sec + 16);
    const rAddr = fsBuf.readUInt32LE(sec + 20);
    if (rva >= vAddr && rva < vAddr + vSize) {
      return rAddr + (rva - vAddr);
    }
  }
  return null;
}

const fileOffset = rvaToFileOffset(0x8255c4 - 0x400000);
console.log('File offset of TFMDate.LoadFromMemoryV2: 0x' + fileOffset.toString(16));
const code = fsBuf.subarray(fileOffset, fileOffset + 120);
console.log('Hex code:');
console.log(code.toString('hex').match(/../g).join(' '));
