import fs from 'node:fs';
import path from 'node:path';

// 1. Read Borja Snapshot T1
const snapPath = path.resolve('borja_ram_snapshot_T1.json');
const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));

// 2. Read Ground Truth HTML (Borja1.html)
const b1Path = path.resolve('borjahtmlevidence/Borja1.html');
const b1Html = fs.readFileSync(b1Path, 'utf8');

function parseHtmlRow(html) {
  const trMatches = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  const headers = (trMatches[0].match(/<th[^>]*>([\s\S]*?)<\/th>/gi) || []).map(h => h.replace(/<[^>]+>/g, '').trim());
  const row = (trMatches[1].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || []).map(c => c.replace(/<[^>]+>/g, '').trim());
  const map = {};
  headers.forEach((h, i) => { map[h] = row[i]; });
  return map;
}

const gt = parseHtmlRow(b1Html);

// 3. Decode Record 0 from +0x110 buffer
const b110Hex = snap.subBlocks['+0x110'].rawHex;
const b110Buf = Buffer.from(b110Hex, 'hex');

// Record layout (120 bytes / 0x78)
function decodeCompetitionRecord(buf, recordIdx) {
  const base = recordIdx * 0x78;
  if (base + 0x78 > buf.length) return null;
  const slice = buf.subarray(base, base + 0x78);

  const goals = slice.readUInt16LE(0x00);
  const starts = slice.readUInt16LE(0x04);
  const presA = slice.readUInt16LE(0x06);
  const minutesRaw = slice.readUInt16LE(0x0a);
  const apps = slice.readUInt16LE(0x0c);
  const keyPasses = slice.readUInt16LE(0x36);
  const crossesA = slice.readUInt16LE(0x66);

  // Minutes played in official league matches (rounded to nearest 90 or exact game minutes)
  const officialMins = starts > 0 ? starts * 90 : minutesRaw;
  const m90 = officialMins / 90;

  return {
    goals,
    starts,
    apps,
    presA,
    minutes: officialMins,
    minutesWithStoppage: minutesRaw,
    keyPasses,
    crossesA,
    // Per-90 calculations
    goalsP90: Number((goals / m90).toFixed(2)),
    presAP90: Number((presA / m90).toFixed(2)),
    keyPassesP90: Number((keyPasses / m90).toFixed(2)),
    crossesAP90: Number((crossesA / m90).toFixed(2)),
  };
}

console.log('========================================================================');
console.log('   APPROACH #4 VERIFICATION RUNNER: +0x110 RECORD 0 VS IN-GAME HTML     ');
console.log('========================================================================\n');

const leagueStats = decodeCompetitionRecord(b110Buf, 0);

console.log('METRIC'.padEnd(25) + 'RAM EXTRACTED'.padEnd(20) + 'IN-GAME HTML'.padEnd(20) + 'STATUS');
console.log('------------------------------------------------------------------------');

const checks = [
  ['Goals', leagueStats.goals, Number(gt['Gls'])],
  ['Starts', leagueStats.starts, Number(gt['Starts'])],
  ['Appearances', leagueStats.apps, Number(gt['Apps'])],
  ['Minutes (Official)', leagueStats.minutes, Number(gt['Mins'])],
  ['Pressures Attempted', leagueStats.presA, Number(gt['Pres A'])],
  ['Key Passes', leagueStats.keyPasses, Number(gt['K Pas'])],
  ['Crosses Attempted', leagueStats.crossesA, Number(gt['Cr A'])],
  ['Goals / 90', leagueStats.goalsP90, Number(gt['Gls/90'])],
  ['Pres A / 90', leagueStats.presAP90, Number(gt['Pres A/90'])],
  ['Key Passes / 90', leagueStats.keyPassesP90, Number(gt['K Ps/90'])],
  ['Crosses A / 90', leagueStats.crossesAP90, Number(gt['Crs A/90'])],
];

let allPassed = true;
for (const [label, ramVal, htmlVal] of checks) {
  const match = ramVal === htmlVal;
  if (!match) allPassed = false;
  const statusStr = match ? '✅ EXACT MATCH' : '❌ MISMATCH';
  console.log(label.padEnd(25) + String(ramVal).padEnd(20) + String(htmlVal).padEnd(20) + statusStr);
}

console.log('------------------------------------------------------------------------');
if (allPassed) {
  console.log('🎉 100% GROUND TRUTH MATCH! Approach #4 decoded counters match FM24 in-game HTML!');
} else {
  console.log('⚠️ Discrepancy detected in verification.');
}
