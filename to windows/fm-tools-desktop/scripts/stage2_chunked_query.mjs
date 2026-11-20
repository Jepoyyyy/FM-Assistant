import fs from 'node:fs';
import path from 'node:path';

const CHUNKS_DIR = path.join(process.cwd(), 'raw_snapshot_chunks');
const manifestPath = path.join(CHUNKS_DIR, 'manifest.json');

if (!fs.existsSync(manifestPath)) {
  console.error('❌ Manifest tidak ditemukan di:', manifestPath);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const queryArg = process.argv.slice(2).join(' ').trim();

if (!queryArg) {
  console.log('================================================================');
  console.log(`   STAGE 2: CHUNKED SNAPSHOT QUERY ENGINE (OFFLINE)             `);
  console.log('================================================================');
  console.log(`📦 Total Database: ${manifest.metadata.totalEntities.toLocaleString()} entitas beku`);
  console.log(`📁 Total File Chunk: ${manifest.metadata.totalChunks} files (~5.4 MB / chunk)`);
  console.log('\nPenggunaan: bun run scripts/stage2_chunked_query.mjs <nama_atau_uid>');
  process.exit(0);
}

function dayOfYearToDate(day, year) {
  if (!day || !year || day > 366 || year < 1970 || year > 2015) return 'N/A';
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

const qLower = queryArg.toLowerCase();
const matches = [];

const searchStart = Date.now();
for (const chunkInfo of manifest.chunks) {
  const chunkFile = path.join(CHUNKS_DIR, chunkInfo.fileName);
  const chunkData = JSON.parse(fs.readFileSync(chunkFile, 'utf8'));

  for (const item of chunkData) {
    if (
      (item.nameVarchar && item.nameVarchar.toLowerCase().includes(qLower)) ||
      String(item.uid) === queryArg
    ) {
      matches.push({
        ...item,
        foundInChunk: chunkInfo.fileName
      });
    }
  }
}
const searchElapsed = ((Date.now() - searchStart) / 1000).toFixed(2);

console.log('================================================================');
console.log(`   STAGE 2: CHUNKED QUERY ENGINE ("${queryArg}")                `);
console.log(`   Ditemukan: ${matches.length} entitas | Waktu Pencarian: ${searchElapsed} detik`);
console.log(`   Total Database: ${manifest.metadata.totalEntities.toLocaleString()} entitas (${manifest.metadata.totalChunks} chunks)`);
console.log('================================================================\n');

for (const p of matches) {
  const num = p.numericScalars;
  const ptrs = p.pointersHex;

  // Format Positions (strictly clamped 1..20)
  const positions = {};
  for (let i = 0; i < POS_LABELS.length; i++) {
    const pName = POS_LABELS[i];
    let score = p.positionsRaw ? p.positionsRaw[i] : 1;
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

  // Format 45 Attributes
  const technical = {};
  const mental = {};
  const physical = {};
  const goalkeeping = {};
  const footRatings = {};

  for (let i = 0; i < 45; i++) {
    const raw = p.attributesRaw ? p.attributesRaw[i] : 50;
    const inGame = Math.max(1, Math.min(20, Math.round(raw / 5)));
    const aName = ATTR_MAP[i];
    const item = { rawScoreRAM: raw, inGameScale1_20: inGame };

    if ([0, 1, 2, 3, 6, 7, 8, 21, 22, 26, 29, 34].includes(i)) technical[aName] = item;
    else if ([4, 5, 9, 16, 17, 19, 25, 27, 28, 39, 42, 44].includes(i)) mental[aName] = item;
    else if ([33, 35, 36, 37, 38, 41, 43].includes(i)) physical[aName] = item;
    else if ([10, 11, 12, 13, 14, 15, 18, 20, 30, 31, 32].includes(i)) goalkeeping[aName] = item;
    else if (i === 23 || i === 24) footRatings[aName] = item;
  }

  const result = {
    identity: {
      fullName: p.nameVarchar,
      uid: p.uid,
      dateOfBirth: dayOfYearToDate(num.birthDay, num.birthYear),
      birthYear: num.birthYear,
      age: num.birthYear ? 2026 - num.birthYear : 'N/A',
      foundInChunk: p.foundInChunk,
      addressInRAM: p.addressHex,
      pointers: ptrs
    },
    capacity: {
      currentAbility_CA: num.ca,
      potentialAbility_PA: num.pa,
      conditionRaw: num.conditionRaw,
      fitnessRaw: num.fitnessRaw
    },
    positionFamiliarity: positions,
    attributes: {
      technical,
      mental,
      physical,
      goalkeeping,
      footRatings
    }
  };

  console.log(JSON.stringify(result, null, 2));
}
