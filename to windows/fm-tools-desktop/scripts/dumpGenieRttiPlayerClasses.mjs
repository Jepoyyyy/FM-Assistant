import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');

const targetClasses = ['TFMPlayer', 'TFMPlayerData', 'TFMPlayingData', 'TFMPlayerStats', 'TFMHistory', 'TFMPlayerHistory', 'TFMContract'];

for (const clsName of targetClasses) {
  let idx = 0;
  while ((idx = buf.indexOf(clsName, idx)) !== -1) {
    // Check if this looks like a class definition header (preceded by length byte)
    const len = buf[idx - 1];
    if (len === clsName.length) {
      console.log(`\n================================================================================`);
      console.log(`Found RTTI Class ${clsName} at 0x${idx.toString(16)}:`);
      // Dump 500 bytes after class name
      const slice = buf.subarray(idx, idx + 400);
      const strMatches = slice.toString('latin1').match(/[A-Z][a-zA-Z0-9_]{3,30}/g);
      if (strMatches) {
        console.log(`  Fields / Properties: ${[...new Set(strMatches)].slice(0, 25).join(', ')}`);
      }
    }
    idx += clsName.length;
  }
}
