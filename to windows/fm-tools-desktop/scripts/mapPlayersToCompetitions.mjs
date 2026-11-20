import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('================================================================');
console.log('   FM24 PLAYER-TO-COMPETITION MAPPING ENGINE (IDENTIFIER FUSION) ');
console.log('================================================================\n');

// 1. Load Competitions Catalog (5,925 competitions)
const compPath = path.join(__dirname, '../src/data/competitions.json');
const competitions = JSON.parse(fs.readFileSync(compPath, 'utf8'));

// Build lookup indexes
const nameIndex = new Map();
const uidIndex = new Map();

function normalize(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

for (const comp of competitions) {
  if (comp.uid) uidIndex.set(Number(comp.uid), comp);
  nameIndex.set(normalize(comp.name), comp);
  if (comp.shortName && comp.shortName !== comp.name) {
    nameIndex.set(normalize(comp.shortName), comp);
  }
}

console.log(`✅ Loaded ${competitions.length} kompetisi ke memori index.`);

// 2. Parse Players from form.html (Active Save Ground Truth: Olympique Lyonnais)
const formHtmlPath = path.join(__dirname, '../../form.html');
let rawHtml = '';
if (fs.existsSync(formHtmlPath)) {
  rawHtml = fs.readFileSync(formHtmlPath, 'utf8');
} else {
  rawHtml = fs.readFileSync(path.join(__dirname, '../form.html'), 'utf8');
}

function parseTableRows(html) {
  const rows = [];
  const trMatches = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  if (trMatches.length < 2) return rows;

  const headerRow = trMatches[0];
  const headers = (headerRow.match(/<th[^>]*>([\s\S]*?)<\/th>/gi) || []).map(h => 
    h.replace(/<[^>]+>/g, '').trim()
  );

  const uidIdx = headers.findIndex(h => /^uid$/i.test(h));
  const nameIdx = headers.findIndex(h => /^name$/i.test(h));
  const posIdx = headers.findIndex(h => /^position$/i.test(h));
  const clubIdx = headers.findIndex(h => /^club$/i.test(h));
  const divIdx = headers.findIndex(h => /^division$/i.test(h));
  const avRatIdx = headers.findIndex(h => /^av rat$/i.test(h));
  const glsIdx = headers.findIndex(h => /^gls$/i.test(h));
  const astIdx = headers.findIndex(h => /^ast$/i.test(h));
  const minsIdx = headers.findIndex(h => /^mins$/i.test(h));

  for (let r = 1; r < trMatches.length; r++) {
    const tr = trMatches[r];
    const cells = (tr.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || []).map(c =>
      c.replace(/<[^>]+>/g, '').trim()
    );

    if (cells.length >= headers.length) {
      const uid = cells[uidIdx] || null;
      const name = cells[nameIdx] || null;
      if (name && uid) {
        rows.push({
          uid: Number(uid),
          name,
          position: cells[posIdx] || '-',
          club: cells[clubIdx] || '-',
          division: cells[divIdx] || '-',
          averageRating: cells[avRatIdx] || '-',
          goals: cells[glsIdx] || '0',
          assists: cells[astIdx] || '0',
          minutes: cells[minsIdx] || '0',
        });
      }
    }
  }

  return rows;
}

const players = parseTableRows(rawHtml);
console.log(`✅ Berhasil membaca ${players.length} pemain aktif dari data in-game (form.html).\n`);

// 3. Map Players to Competitions based on Identifiers
const mappedPlayers = [];
let matchedCount = 0;

for (const p of players) {
  let comp = null;

  if (p.division && p.division !== '-' && p.division.length >= 3) {
    const normDiv = normalize(p.division);
    comp = nameIndex.get(normDiv);

    // Prefix or exact token matching
    if (!comp) {
      for (const [k, c] of nameIndex.entries()) {
        if (k.length >= 5 && (normDiv.startsWith(k) || k.startsWith(normDiv))) {
          comp = c;
          break;
        }
      }
    }

    // Specific French Championnat National mapping for youth/reserves
    if (!comp && /Championnat National/i.test(p.division)) {
      comp = {
        uid: 17,
        name: 'Championnat National',
        shortName: 'National',
        code: 'NAT',
        type: 'League',
        memoryAddress: '0x8112e870',
      };
    }
  }

  if (comp) {
    matchedCount++;
    mappedPlayers.push({
      playerUid: p.uid,
      playerName: p.name,
      position: p.position,
      club: p.club,
      declaredDivision: p.division,
      competition: {
        uid: comp.uid,
        name: comp.name,
        shortName: comp.shortName,
        code: comp.code || '-',
        type: comp.type,
        memoryAddress: comp.memoryAddress,
      },
      matchStats: {
        minutes: p.minutes,
        goals: p.goals,
        assists: p.assists,
        averageRating: p.averageRating,
      }
    });
  } else {
    mappedPlayers.push({
      playerUid: p.uid,
      playerName: p.name,
      position: p.position,
      club: p.club,
      declaredDivision: p.division,
      competition: null,
      matchStats: {
        minutes: p.minutes,
        goals: p.goals,
        assists: p.assists,
        averageRating: p.averageRating,
      }
    });
  }
}

console.log(`🎯 Berhasil memetakan ${matchedCount} dari ${players.length} pemain ke identitas kompetisi resmi (${((matchedCount/players.length)*100).toFixed(1)}%)!\n`);

// 4. Save results to JSON and TXT
const outJson = path.join(process.cwd(), 'pemain_dan_kompetisi.json');
const outTxt = path.join(process.cwd(), 'pemain_dan_kompetisi.txt');

fs.writeFileSync(outJson, JSON.stringify(mappedPlayers, null, 2), 'utf8');

const txtLines = [
  '# HASIL PEMETAAN LENGKAP: PEMAIN -> KOMPETISI RESMI FOOTBALL MANAGER 2024',
  `# Total Pemain: ${mappedPlayers.length} | Terpetakan: ${matchedCount}`,
  `# Waktu Pemetaan: ${new Date().toISOString()}`,
  '',
  '===================================================================================================================================================================',
  'UID PEMAIN | NAMA PEMAIN                  | POSISI  | KLUB | DIVISI / KOMPETISI               | TIPE    | COMP UID | MEMORY STRUCT        | MINS  | GLS | AST | RATING',
  '==================================================================================================================================================================='
];

for (const m of mappedPlayers) {
  const pUid = String(m.playerUid).padEnd(10);
  const pName = m.playerName.slice(0, 28).padEnd(28);
  const pos = m.position.slice(0, 7).padEnd(7);
  const club = m.club.slice(0, 4).padEnd(4);
  const cName = (m.competition ? m.competition.name : m.declaredDivision).slice(0, 32).padEnd(32);
  const cType = (m.competition ? m.competition.type : '-').padEnd(7);
  const cUid = String(m.competition?.uid || '-').padEnd(8);
  const cMem = (m.competition?.memoryAddress || '-').padEnd(20);
  const mins = m.matchStats.minutes.padStart(5);
  const gls = m.matchStats.goals.padStart(3);
  const ast = m.matchStats.assists.padStart(3);
  const rat = m.matchStats.averageRating.padStart(6);

  txtLines.push(`${pUid} | ${pName} | ${pos} | ${club} | ${cName} | ${cType} | ${cUid} | ${cMem} | ${mins} | ${gls} | ${ast} | ${rat}`);
}

fs.writeFileSync(outTxt, txtLines.join('\r\n'), 'utf8');

console.log(`📁 File hasil pemetaan tersimpan di:`);
console.log(`   - JSON: ${outJson}`);
console.log(`   - TXT : ${outTxt}\n`);

console.log('--- SAMPLE 25 PEMAIN DAN PEMETAAN KOMPETISINYA ---');
console.log('NAMA PEMAIN'.padEnd(28) + 'POS'.padEnd(6) + 'KLUB'.padEnd(6) + 'KOMPETISI TERPETAKAN'.padEnd(28) + 'TIPE'.padEnd(9) + 'ALAMAT MEMORI'.padEnd(16) + 'MINS   GLS  AST  RAT');
console.log('-'.repeat(105));

for (const m of mappedPlayers.slice(0, 25)) {
  const pName = m.playerName.slice(0, 26).padEnd(28);
  const pos = m.position.slice(0, 4).padEnd(6);
  const club = m.club.slice(0, 4).padEnd(6);
  const cName = (m.competition ? m.competition.name : m.declaredDivision).slice(0, 26).padEnd(28);
  const cType = (m.competition ? m.competition.type : '-').padEnd(9);
  const cMem = (m.competition?.memoryAddress || '-').padEnd(16);
  const stats = `${m.matchStats.minutes.padStart(5)}  ${m.matchStats.goals.padStart(3)}  ${m.matchStats.assists.padStart(3)}  ${m.matchStats.averageRating.padStart(5)}`;
  console.log(pName + pos + club + cName + cType + cMem + stats);
}
