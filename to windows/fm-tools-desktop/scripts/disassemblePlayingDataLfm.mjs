import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');
const targetOffset = 0x496338;
const code = buf.subarray(targetOffset, targetOffset + 350);

console.log(`Disassembling TFMPlayingData.LoadFromMemory at file offset 0x${targetOffset.toString(16)}:\n`);

for (let i = 0; i < code.length; i += 16) {
  const chunk = code.subarray(i, i + 16);
  console.log(`+0x${i.toString(16).padStart(3, '0')}: ${chunk.toString('hex').match(/../g).join(' ')} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
}
