import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');
const str = buf.toString('latin1');

let idx = str.indexOf('TFMPlayerp');
if (idx === -1) idx = str.indexOf('TFMPlayer.');
if (idx === -1) idx = str.indexOf('TFMPlayer');

const slice = buf.subarray(idx, idx + 2500);
const text = slice.toString('latin1').replace(/[^\x20-\x7E]/g, '.');

const matches = text.match(/\bF[A-Za-z0-9_]*Club[A-Za-z0-9_]*\b|\b[A-Za-z0-9_]*Club[A-Za-z0-9_]*\b/g) || [];
console.log('Club fields in TFMPlayer:', [...new Set(matches)]);
