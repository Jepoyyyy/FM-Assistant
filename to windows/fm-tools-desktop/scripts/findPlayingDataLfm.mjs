import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');

const target = Buffer.from('TFMPlayingData');
let idx = 0;
while ((idx = buf.indexOf(target, idx)) !== -1) {
  console.log(`Found TFMPlayingData at 0x${idx.toString(16)}`);
  idx += target.length;
}

// Search for string 'LoadFromMemory' near 0x4101b7
const lfm = Buffer.from('LoadFromMemory');
let lIdx = 0x410000;
while ((lIdx = buf.indexOf(lfm, lIdx)) !== -1 && lIdx < 0x415000) {
  console.log(`Found LoadFromMemory at 0x${lIdx.toString(16)}`);
  lIdx += lfm.length;
}
