import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScoutProxy_x64.exe');
const str = buf.toString('latin1');

let idx = str.indexOf('ReadDate');
console.log('Found ReadDate at', idx);
const slice = buf.subarray(idx - 16, idx + 40);
console.log('Hex around ReadDate:', slice.toString('hex'));
