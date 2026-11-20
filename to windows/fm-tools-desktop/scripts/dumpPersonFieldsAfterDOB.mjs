import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');
const str = buf.toString('latin1');

let idx = str.indexOf('DateOfBirth');
const slice = buf.subarray(idx, idx + 800);
console.log(slice.toString('latin1').replace(/[^\x20-\x7E]/g, '.'));
