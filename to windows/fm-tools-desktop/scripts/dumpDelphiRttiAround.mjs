import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');

const slice = buf.subarray(0x410170, 0x410260);
for (let i = 0; i < slice.length; i += 16) {
  const chunk = slice.subarray(i, i + 16);
  console.log(`+0x${(0x410170 + i).toString(16)}: ${chunk.toString('hex').match(/../g).join(' ')} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
}
