import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');
const peOffset = buf.readUInt32LE(0x3c);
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

const fileOffset = rvaToFileOffset(0x91d54c - 0x400000);
console.log('File offset: 0x' + fileOffset.toString(16));
const code = buf.subarray(fileOffset, fileOffset + 1500);

// Search for calls to TFMDate.LoadFromMemory (VA 0x0082557c or 0x008255c4)
// In relative call: target - (fromVa + 5)
// Let's search for calls inside this function
const targetVa1 = 0x0082557c;
const targetVa2 = 0x008255c4;

for (let i = 0; i < code.length - 5; i++) {
  if (code[i] === 0xe8) {
    const rel32 = code.readInt32LE(i + 1);
    const fromVa = 0x91d54c + i + 5;
    const destVa = fromVa + rel32;
    if (destVa === targetVa1 || destVa === targetVa2) {
      console.log(`🎯 FOUND CALL to TFMDate.LoadFromMemory at offset +0x${i.toString(16)} (from VA 0x${(fromVa - 5).toString(16)})!`);
      // Dump 50 bytes before call
      const pre = code.subarray(Math.max(0, i - 40), i + 10);
      console.log(pre.toString('hex').match(/../g).join(' '));
    }
  }
}
