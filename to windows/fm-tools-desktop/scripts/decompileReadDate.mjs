import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScoutProxy_x64.exe');
const peOffset = buf.readUInt32LE(0x3c);
const imageBase = buf.readBigUInt64LE(peOffset + 0x30);
const numSections = buf.readUInt16LE(peOffset + 0x06);
const optHeaderSize = buf.readUInt16LE(peOffset + 0x14);
const secHeaderStart = peOffset + 0x18 + optHeaderSize;

function rvaToFileOffset(rva) {
  for (let i = 0; i < numSections; i++) {
    const sec = secHeaderStart + i * 40;
    const vSize = buf.readUInt32LE(sec + 8);
    const vAddr = buf.readUInt32LE(sec + 12);
    const rSize = buf.readUInt32LE(sec + 16);
    const rAddr = buf.readUInt32LE(sec + 20);
    if (rva >= vAddr && rva < vAddr + vSize) {
      return rAddr + (rva - vAddr);
    }
  }
  return null;
}

const fileOffset = rvaToFileOffset(Number(0x514470n - imageBase));
console.log('File offset of ReadDate: 0x' + fileOffset.toString(16));
const code = buf.subarray(fileOffset, fileOffset + 120);
console.log('Hex code:');
console.log(code.toString('hex').match(/../g).join(' '));
