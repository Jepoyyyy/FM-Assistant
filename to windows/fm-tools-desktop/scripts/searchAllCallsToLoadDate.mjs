import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');
const peOffset = buf.readUInt32LE(0x3c);
const numSections = buf.readUInt16LE(peOffset + 0x06);
const optHeaderSize = buf.readUInt16LE(peOffset + 0x14);
const secHeaderStart = peOffset + 0x18 + optHeaderSize;

const textSec = secHeaderStart; // first section is usually .text / CODE
const vSize = buf.readUInt32LE(textSec + 8);
const vAddr = buf.readUInt32LE(textSec + 12);
const rSize = buf.readUInt32LE(textSec + 16);
const rAddr = buf.readUInt32LE(textSec + 20);

console.log(`CODE Section: rAddr 0x${rAddr.toString(16)}, rSize 0x${rSize.toString(16)}, vAddr 0x${vAddr.toString(16)}`);

const targetVa1 = 0x0082557c;
const targetVa2 = 0x008255c4;

for (let i = rAddr; i < rAddr + rSize - 5; i++) {
  if (buf[i] === 0xe8) {
    const rel32 = buf.readInt32LE(i + 1);
    const fromVa = 0x400000 + vAddr + (i - rAddr) + 5;
    const destVa = fromVa + rel32;
    if (destVa === targetVa1 || destVa === targetVa2) {
      console.log(`🎯 Call to LoadFromMemory at file offset 0x${i.toString(16)} (VA: 0x${(fromVa - 5).toString(16)})`);
      const pre = buf.subarray(Math.max(0, i - 40), i + 10);
      console.log('   ' + pre.toString('hex').match(/../g).join(' '));
    }
  }
}
