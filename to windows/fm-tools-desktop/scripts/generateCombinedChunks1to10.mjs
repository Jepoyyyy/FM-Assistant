import fs from 'node:fs';
import path from 'node:path';

console.log('================================================================');
console.log('   PENGGABUNGAN & PARSING DEDUP CHUNK 001 - 010 (50.000 ENTITAS)');
console.log('================================================================\n');

const chunkDir = path.join(process.cwd(), 'raw_snapshot_chunks');
const allRawEntities = [];

console.log('⏳ Membaca 10 file chunk (chunk_001.json s.d. chunk_010.json)...');
for (let i = 1; i <= 10; i++) {
  const fName = 'chunk_' + String(i).padStart(3, '0') + '.json';
  const fPath = path.join(chunkDir, fName);
  const data = JSON.parse(fs.readFileSync(fPath, 'utf8'));
  for (const item of data) {
    allRawEntities.push({
      ...item,
      originChunk: fName
    });
  }
}

console.log(`✅ Sukses memuat ${allRawEntities.length.toLocaleString()} entitas mentah dari 10 chunk.\n`);

function dayOfYearToDate(day, year) {
  if (!day || !year || day > 366 || year < 1970 || year > 2015) return null;
  const date = new Date(year, 0, 1);
  date.setDate(day);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${date.getDate()} ${months[date.getMonth()]} ${year}`;
}

const POS_LABELS = [
  'GK', 'SW', 'DL', 'DC', 'DR', 'DM', 'ML', 'MC', 'MR', 'AML', 'AMC', 'AMR', 'STC', 'WBL', 'WBR'
];

const ATTR_MAP = {
  0: 'Dribbling', 1: 'Finishing', 2: 'Heading', 3: 'Long Shots', 4: 'Marking',
  5: 'Off The Ball', 6: 'Passing', 7: 'Penalty Taking', 8: 'Tackling', 9: 'Vision',
  10: 'Handling (GK)', 11: 'Aerial Reach (GK)', 12: 'Command Of Area (GK)', 13: 'Communication (GK)',
  14: 'Kicking (GK)', 15: 'Throwing (GK)', 16: 'Anticipation', 17: 'Decisions', 18: 'One On Ones (GK)',
  19: 'Positioning', 20: 'Reflexes (GK)', 21: 'First Touch', 22: 'Technique', 23: 'Left Foot Rating',
  24: 'Right Foot Rating', 25: 'Flair', 26: 'Corners', 27: 'Teamwork', 28: 'Work Rate', 29: 'Long Throws',
  30: 'Eccentricity (GK)', 31: 'Rushing Out (GK)', 32: 'Tendency To Punch (GK)', 33: 'Natural Fitness',
  34: 'Free Kick Taking', 35: 'Strength', 36: 'Stamina', 37: 'Pace', 38: 'Jumping Reach',
  39: 'Leadership', 40: 'Dirtiness / Hidden', 41: 'Agility', 42: 'Bravery', 43: 'Balance',
  44: 'Aggression'
};

// 1. Audit Duplikasi & Deduplikasi Pintar (0xA0 pair resolution)
console.log('⏳ Menjalankan algoritma deduplikasi alamat dan sub-objek 0xA0...');
const addressMap = new Map();
const uidGroups = new Map();

for (const e of allRawEntities) {
  addressMap.set(e.addressHex, e);
  if (e.uid && e.uid > 1000) {
    if (!uidGroups.has(e.uid)) uidGroups.set(e.uid, []);
    uidGroups.get(e.uid).push(e);
  }
}

let pairA0Resolved = 0;
const discardedAddresses = new Set();

for (const [uid, items] of uidGroups.entries()) {
  if (items.length >= 2) {
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a1 = items[i];
        const a2 = items[j];
        const diff = BigInt(a2.addressHex) - BigInt(a1.addressHex);
        if (diff === 0xa0n || diff === -0xa0n) {
          pairA0Resolved++;
          // Retain the one with primary data (CA > 0 or base address)
          if (a1.numericScalars && a1.numericScalars.ca > 0) {
            discardedAddresses.add(a2.addressHex);
          } else if (a2.numericScalars && a2.numericScalars.ca > 0) {
            discardedAddresses.add(a1.addressHex);
          } else {
            // Drop the +0xA0 sub-object (higher address)
            const higher = diff > 0n ? a2.addressHex : a1.addressHex;
            discardedAddresses.add(higher);
          }
        }
      }
    }
  }
}

console.log(`✅ Berhasil mendeteksi & menggabungkan ${pairA0Resolved.toLocaleString()} pasang duplikat sub-objek 0xA0.`);

// 2. Klasifikasi & Transformasi Semantik
console.log('⏳ Mengklasifikasikan entitas bersih ke dalam model semantik...');
const parsedResults = [];

let catPlayers = 0;
let catStaff = 0;
let catClubs = 0;
let catCompetitions = 0;
let catUiTokens = 0;
let catOther = 0;

for (const e of allRawEntities) {
  if (discardedAddresses.has(e.addressHex)) continue;

  const name = e.nameVarchar || 'Unknown';
  const num = e.numericScalars || {};
  const ptrs = e.pointersHex || {};
  const ca = num.ca || 0;
  const pa = num.pa || 0;
  const uid = e.uid;

  // Determine entity category
  let category = 'Unclassified / Other';
  if (ca > 0 && uid && uid > 1000) {
    category = 'Player';
    catPlayers++;
  } else if (/Coach|Manager|Scout|Physio|Director|Assistant|Analyst|Doctor|Physiotherapist|Chairman|President/i.test(name)) {
    category = 'Staff';
    catStaff++;
  } else if (/League|Division|Championship|Cup|Coupe|Pokal|Copa|Trophy|Shield|Supercup|Serie|Bundesliga|Eredivisie|Allsvenskan/i.test(name)) {
    category = 'Competition';
    catCompetitions++;
  } else if (/Club|FC|CF|AC|Esporte|United|City|Town|Rovers|Wanderers|Sporting|Real|Atlético|Dinamo|Lokomotiv/i.test(name)) {
    category = 'Club';
    catClubs++;
  } else if (name === 'true' || name === 'false' || name.length <= 4 || /panel|overview|button|inbox|report|view|dialog|menu|widget|screen/i.test(name)) {
    category = 'UI / Token';
    catUiTokens++;
  } else {
    catOther++;
  }

  // Format Positions (strictly clamped 1..20)
  let positions = null;
  if (category === 'Player') {
    positions = {};
    for (let i = 0; i < POS_LABELS.length; i++) {
      const pName = POS_LABELS[i];
      let score = e.positionsRaw ? e.positionsRaw[i] : 1;
      if (score > 20 || score <= 0) score = 1;

      let fam = 'None (0)';
      if (score >= 18) fam = 'Natural (20)';
      else if (score >= 14) fam = 'Accomplished (14-17)';
      else if (score >= 9) fam = 'Competent (9-13)';
      else if (score > 1) fam = 'Awkward (2-8)';

      positions[pName] = {
        scoreRAM: score,
        familiarity: fam
      };
    }
  }

  // Format Attributes
  let attributes = null;
  if (category === 'Player') {
    attributes = {};
    for (let i = 0; i < 45; i++) {
      const raw = e.attributesRaw ? e.attributesRaw[i] : 50;
      const inGame = Math.max(1, Math.min(20, Math.round(raw / 5)));
      attributes[ATTR_MAP[i]] = {
        scoreRAM: raw,
        inGameScale1_20: inGame
      };
    }
  }

  parsedResults.push({
    category,
    identity: {
      fullName: name,
      uid: uid || null,
      dateOfBirth: dayOfYearToDate(num.birthDay, num.birthYear),
      birthYear: num.birthYear || null,
      age: num.birthYear ? 2026 - num.birthYear : null,
      addressHex: e.addressHex,
      originChunk: e.originChunk,
      pointers: ptrs
    },
    capacity: category === 'Player' ? {
      currentAbility_CA: ca,
      potentialAbility_PA: pa,
      conditionRaw: num.conditionRaw,
      fitnessRaw: num.fitnessRaw
    } : undefined,
    positionFamiliarity: positions || undefined,
    attributes: attributes || undefined
  });
}

console.log('\n================================================================');
console.log('   STATISTIK PENGELOMPOKKAN ENTITAS BERSIH (CHUNKS 001 - 010)   ');
console.log('================================================================');
console.log(`• Total Input Mentah (Chunks 1-10)       : ${allRawEntities.length.toLocaleString()} entitas`);
console.log(`• Pasangan Duplikat 0xA0 Dieliminasi     : ${discardedAddresses.size.toLocaleString()} entitas`);
console.log(`• Total Entitas Bersih Tersimpan         : ${parsedResults.length.toLocaleString()} entitas`);
console.log('----------------------------------------------------------------');
console.log(`  1. Pemain Aktif (CA > 0 & UID Valid)   : ${catPlayers.toLocaleString()} pemain`);
console.log(`  2. Staf / Pelatih / Scout              : ${catStaff.toLocaleString()} staf`);
console.log(`  3. Kompetisi & Turnamen Dunia          : ${catCompetitions.toLocaleString()} turnamen`);
console.log(`  4. Klub Sepak Bola                     : ${catClubs.toLocaleString()} klub`);
console.log(`  5. Token UI / Tombol / Layout          : ${catUiTokens.toLocaleString()} token`);
console.log(`  6. Entitas Lain (Stadion, Geografi)    : ${catOther.toLocaleString()} entitas`);
console.log('================================================================\n');

const outPath1 = path.join(process.cwd(), 'parsed_chunks_001_to_010.json');
const outPath2 = 'D:/FM/parsed_chunks_001_to_010.json';

console.log(`⏳ Menulis file hasil parsing ke: ${outPath1}...`);
fs.writeFileSync(outPath1, JSON.stringify(parsedResults, null, 2), 'utf8');

try {
  fs.writeFileSync(outPath2, JSON.stringify(parsedResults, null, 2), 'utf8');
} catch {}

const stat = fs.statSync(outPath1);
console.log(`✅ File berhasil ditulis (${parsedResults.length.toLocaleString()} entitas · ${(stat.size / (1024 * 1024)).toFixed(2)} MB)!`);
console.log(`📁 Lokasi File: ${outPath1}`);
