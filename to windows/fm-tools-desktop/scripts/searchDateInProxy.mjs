import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');
const str = buf.toString('latin1');

// Search for 'GameDateOffset' in RTTI or text
let idx = 0;
while ((idx = str.indexOf('GameDateOffset', idx)) !== -1) {
  console.log('Found GameDateOffset at', idx);
  idx += 'GameDateOffset'.length;
}

// In FMGenieScoutProxy_x64.exe, search for where 2024..2030 or Date is read
const proxyBuf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScoutProxy_x64.exe');
const pStr = proxyBuf.toString('latin1');

console.log('Searching Proxy for Date methods:');
let pIdx = 0;
while ((pIdx = pStr.indexOf('Date', pIdx)) !== -1) {
  const slice = pStr.substring(Math.max(0, pIdx - 30), Math.min(pStr.length, pIdx + 30));
  if (/Game|Date|Time|Current/i.test(slice)) {
    console.log('  Proxy hit:', slice.replace(/[^\x20-\x7E]/g, '.'));
  }
  pIdx += 4;
}
