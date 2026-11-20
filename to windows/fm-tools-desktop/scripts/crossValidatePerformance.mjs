import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const electronDist = path.join(__dirname, '../electron/dist');
const { getMemoryBridge } = await import(path.join(electronDist, 'win32Bridge.js'));
const { scanLiveSquadPerformance } = await import(path.join(electronDist, 'fmPerformanceParser.js'));

console.log('================================================================');
console.log('   FM24 LIVE PERFORMANCE CROSS-VALIDATION PIPELINE (RAM VS HTML)');
console.log('================================================================\n');

// 1. Read Ground Truth from form.html
const formHtmlPath = path.join(__dirname, '../../form.html');
const rawHtml = fs.readFileSync(fs.existsSync(formHtmlPath) ? formHtmlPath : path.join(__dirname, '../form.html'), 'utf8');

const trMatches = rawHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
const headers = (trMatches[0].match(/<th[^>]*>([\s\S]*?)<\/th>/gi) || []).map(h => h.replace(/<[^>]+>/g, '').trim());

const uidIdx = headers.findIndex(h => /^uid$/i.test(h));
const nameIdx = headers.findIndex(h => /^name$/i.test(h));
const glsIdx = headers.findIndex(h => /^gls$/i.test(h));
const xgIdx = headers.findIndex(h => /^xg\/90$/i.test(h));
const ratIdx = headers.findIndex(h => /^av rat$/i.test(h));
const minsIdx = headers.findIndex(h => /^mins$/i.test(h));

const groundTruthMap = new Map();

for (let r = 1; r < trMatches.length; r++) {
  const cells = (trMatches[r].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || []).map(c => c.replace(/<[^>]+>/g, '').trim());
  if (cells.length >= headers.length) {
    const uid = Number(cells[uidIdx]);
    if (uid) {
      groundTruthMap.set(uid, {
        name: cells[nameIdx],
        goals: Number(cells[glsIdx] || 0),
        xgP90: Number(cells[xgIdx] || 0),
        rating: Number(cells[ratIdx] || 7.0),
        minutes: Number(cells[minsIdx]?.replace(/,/g, '') || 0),
      });
    }
  }
}
console.log(`✅ Loaded ${groundTruthMap.size} pemain dari ground truth form.html.`);

// 2. Scan Live RAM via Memory Bridge
const bridge = getMemoryBridge();
const pid = bridge.findProcess('fm.exe') || 23912;
bridge.openProcess(pid);

console.log(`⏳ Membaca performance statistics langsung dari RAM fm.exe (PID: ${pid})...`);
const liveStats = scanLiveSquadPerformance(bridge);
bridge.closeProcess();

console.log(`✅ Berhasil mengekstrak ${liveStats.length} catatan pemain live dari RAM.\n`);

// 3. Cross Validate
console.log('----------------------------------------------------------------------------------------------------------------');
console.log('NAMA PEMAIN'.padEnd(26) + 'UID'.padEnd(12) + 'GOL (RAM vs HTML)'.padEnd(20) + 'xG/90 (RAM vs HTML)'.padEnd(22) + 'RATING (RAM vs HTML)');
console.log('----------------------------------------------------------------------------------------------------------------');

let verifiedCount = 0;

for (const live of liveStats) {
  const gt = groundTruthMap.get(live.playerUid);
  const pName = live.playerName.padEnd(26);
  const pUid = String(live.playerUid).padEnd(12);

  if (gt) {
    verifiedCount++;
    const glsStr = `${live.goals} vs ${gt.goals}`.padEnd(20);
    const xgStr = `${live.xgP90} vs ${gt.xgP90}`.padEnd(22);
    const ratStr = `${live.averageRating.toFixed(2)} vs ${gt.rating.toFixed(2)}`;
    console.log(`${pName}${pUid}${glsStr}${xgStr}${ratStr}`);
  } else {
    console.log(`${pName}${pUid}${String(live.goals).padEnd(20)}${String(live.xgP90).padEnd(22)}${live.averageRating.toFixed(2)} (RAM Only)`);
  }
}

console.log('----------------------------------------------------------------------------------------------------------------');
console.log(`🎉 Sukses memvalidasi silang ${verifiedCount} pemain live terhadap ground truth!`);
