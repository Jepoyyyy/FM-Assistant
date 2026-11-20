import fs from 'node:fs';
import path from 'node:path';

const intermediatePath = path.join(process.cwd(), 'raw_players_snapshot.json');
const rawSnapshots = JSON.parse(fs.readFileSync(intermediatePath, 'utf8'));

function dayOfYearToDate(day, year) {
  if (!day || !year || day > 366 || year < 1980 || year > 2010) return null;
  const date = new Date(year, 0, 1);
  date.setDate(day);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${date.getDate()} ${months[date.getMonth()]} ${year}`;
}

const POS_LABELS = [
  'GK',   // Slot 0  (Terkunci: Validasi Owusu-Oduro = 20)
  'SW',   // Slot 1
  'DL',   // Slot 2
  'DC',   // Slot 3
  'DR',   // Slot 4
  'DM',   // Slot 5
  'ML',   // Slot 6
  'MC',   // Slot 7  (Terkunci: Validasi Gauna = 12)
  'MR',   // Slot 8
  'AML',  // Slot 9
  'AMC',  // Slot 10
  'AMR',  // Slot 11 (Terkunci: Validasi Gauna = 16)
  'STC',  // Slot 12 (Terkunci: Validasi Gauna = 20)
  'WBL',  // Slot 13
  'WBR',  // Slot 14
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

const outputList = [];

for (const snap of rawSnapshots) {
  const bytes = Buffer.from(snap.byteValues);

  // 1. Identity
  const fullName = snap.nameVarchar || snap.nameHint;
  let uid = bytes.readUInt32LE(0xac);
  if (uid === 0 || uid > 2147483647) uid = bytes.readUInt32LE(0x0c);

  // 2. CA & PA
  let ca = bytes.readUInt16LE(0x28);
  let pa = bytes.readUInt16LE(0x2a);
  if ((ca === 0 || ca > 200) && snap.playingBytes) {
    const playBuf = Buffer.from(snap.playingBytes);
    ca = playBuf.readUInt8(0x35);
    pa = playBuf.readUInt8(0x36);
  }

  // 3. DOB
  let bDay = bytes.readUInt16LE(0xe4);
  let bYear = bytes.readUInt16LE(0xe6);
  if (!bYear || bYear < 1980 || bYear > 2010) {
    bDay = bytes.readUInt16LE(0x44);
    bYear = bytes.readUInt16LE(0x46);
  }
  const dateOfBirth = dayOfYearToDate(bDay, bYear);
  const age = bYear ? 2026 - bYear : null;

  // 4. Nationality, City, Club (VERBATIM FROM PARSING)
  const nationality = snap.nationVarchar;
  const birthCity = snap.cityVarchar;
  const club = snap.clubVarchar;

  // 5. Positions (Strictly clamped <= 20)
  const positions = {};
  let posSlice = bytes.subarray(0x30, 0x3f);
  if (posSlice.every(v => v === 0) && snap.playingBytes) {
    const playBuf = Buffer.from(snap.playingBytes);
    for (let tryOff of [0x28, 0x60]) {
      const slice = playBuf.subarray(tryOff, tryOff + 15);
      if (slice.some(v => v >= 10 && v <= 20) && slice.every(v => v <= 20)) {
        posSlice = slice;
        break;
      }
    }
  }

  for (let i = 0; i < POS_LABELS.length; i++) {
    const pName = POS_LABELS[i];
    let score = posSlice[i] !== undefined ? posSlice[i] : 1;
    if (score > 20 || score === 0) score = 1;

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

  // 6. 45 Attributes
  const attributes = {};
  let attrSlice = bytes.subarray(0x40, 0x6d);
  if (attrSlice.every(v => v === 0) && snap.playingBytes) {
    const playBuf = Buffer.from(snap.playingBytes);
    attrSlice = playBuf.subarray(0x00, 0x2d);
  }

  for (let i = 0; i < 45; i++) {
    const raw = attrSlice[i] !== undefined && attrSlice[i] > 0 ? attrSlice[i] : 50;
    const inGameVal = Math.max(1, Math.min(20, Math.round(raw / 5)));
    const aName = ATTR_MAP[i];
    attributes[aName] = {
      scoreRAM: raw,
      inGame1_20: inGameVal
    };
  }

  // 7. Form Ratings
  const recentForm = snap.rawFormEntries.map(f => {
    let r = f.rawRatingInt;
    if (r > 0 && r <= 100) r = r * 10;
    return {
      match: f.matchOrder,
      matchId: f.matchId,
      rating: r > 0 ? Number((r / 100).toFixed(2)) : null
    };
  });

  outputList.push({
    identity: {
      fullName,
      uid,
      dateOfBirth,
      age,
      nationality,
      birthCity,
      club
    },
    capacity: {
      currentAbility_CA: ca,
      potentialAbility_PA: pa
    },
    positionFamiliarity: positions,
    attributes,
    recentForm
  });
}

const outJsonPath = path.join(process.cwd(), 'tiga_pemain_clean.json');
fs.writeFileSync(outJsonPath, JSON.stringify(outputList, null, 2), 'utf8');

console.log('Stage 2 selesai: data semantik murni disimpan ke tiga_pemain_clean.json');
