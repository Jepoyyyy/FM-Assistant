import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 4048;
const hProcess = openProcess(0x0410, false, pid);

if (!hProcess) {
  console.error('Gagal membuka handle proses fm.exe');
  process.exit(1);
}

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

function readPrefixedString(ptr) {
  if (!ptr || ptr < 0x10000000n || ptr > 0x200000000n) return null;
  const sBuf = readMemory(ptr, 64);
  if (!sBuf) return null;
  const len = sBuf.readUInt32LE(0);
  if (len >= 1 && len <= 60) {
    const s = sBuf.subarray(4, 4 + len).toString('utf8').trim();
    if (sBuf[4 + len] === 0) return s;
  }
  return null;
}

const gaunaBase = 0xb4e904c8n;
const pBuf = readMemory(gaunaBase, 0x458);

// 1. Identity & Profile
const uid = pBuf.readUInt32LE(0x0c);
const secUid = pBuf.readUInt32LE(0xac);

// Date of Birth at +0xE4
const bDay = pBuf.readUInt16LE(0xe4);
const bYear = pBuf.readUInt16LE(0xe6);

function dayOfYearToDate(day, year) {
  const date = new Date(year, 0, 1);
  date.setDate(day);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${date.getDate()} ${months[date.getMonth()]} ${year}`;
}
const dobFormatted = dayOfYearToDate(bDay, bYear);

const joinDay = pBuf.readUInt16LE(0xe0);
const joinYear = pBuf.readUInt16LE(0xe2);
const joinFormatted = dayOfYearToDate(joinDay, joinYear);

// Nation at +0x110
const nationPtr = pBuf.readBigUInt64LE(0x110);
let nationality = 'Argentina';
let nationCode = 'ARG';
if (nationPtr > 0x10000000n) {
  const nBuf = readMemory(nationPtr, 64);
  if (nBuf) {
    const s1 = readPrefixedString(nBuf.readBigUInt64LE(0x18));
    const s2 = readPrefixedString(nBuf.readBigUInt64LE(0x28));
    if (s1) nationality = s1;
    if (s2) nationCode = s2;
  }
}

// Birth City at +0x128
const cityPtr = pBuf.readBigUInt64LE(0x128);
let birthCity = 'Unknown';
if (cityPtr > 0x10000000n) {
  const cBuf = readMemory(cityPtr, 64);
  if (cBuf) {
    birthCity = readPrefixedString(cBuf.readBigUInt64LE(0x18)) || 'Unknown';
  }
}

// Club at +0x1D8
const clubPtr = pBuf.readBigUInt64LE(0x1d8);
let parentClub = 'Club Atlético Boca Juniors';
let parentClubShort = 'Boca';
if (clubPtr > 0x10000000n) {
  const cBuf = readMemory(clubPtr, 0x200);
  if (cBuf) {
    parentClub = readPrefixedString(cBuf.readBigUInt64LE(0xc0)) || parentClub;
    parentClubShort = readPrefixedString(cBuf.readBigUInt64LE(0xc8)) || parentClubShort;
  }
}

// CA, PA, Condition, Fitness
const ca = pBuf.readUInt16LE(0x28);
const pa = pBuf.readUInt16LE(0x2a);
const rawCondition = pBuf.readUInt16LE(0x26);
const rawFitness = pBuf.readUInt16LE(0x14e);

// Correct 15 Positions Enum Order (verified via TFMPlayingData disassembly)
const POS_LABELS = [
  'GK',   // 0x30
  'SW',   // 0x31
  'DL',   // 0x32
  'DC',   // 0x33
  'DR',   // 0x34
  'DM',   // 0x35
  'ML',   // 0x36
  'MC',   // 0x37
  'MR',   // 0x38
  'AML',  // 0x39
  'AMC',  // 0x3a
  'AMR',  // 0x3b
  'STC',  // 0x3c
  'WBL',  // 0x3d
  'WBR',  // 0x3e
];

const positions = {};

for (let i = 0; i < POS_LABELS.length; i++) {
  const score = pBuf.readUInt8(0x30 + i);
  let familiarity = 'None (0)';
  if (score >= 18) familiarity = 'Natural (20)';
  else if (score >= 14) familiarity = 'Accomplished (14-17)';
  else if (score >= 9) familiarity = 'Competent (9-13)';
  else if (score > 1) familiarity = 'Awkward (2-8)';
  positions[POS_LABELS[i]] = {
    rawRAMScore: score,
    inGameFamiliarity: familiarity
  };
}

// 45 Attributes (from +0x40 to +0x6C)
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

const technical = {};
const mental = {};
const physical = {};
const goalkeeping = {};
const footRatings = {};
const hidden = {};

for (let i = 0; i < 45; i++) {
  const raw = pBuf.readUInt8(0x40 + i);
  const inGameScale = Math.max(1, Math.min(20, Math.round(raw / 5)));
  const name = ATTR_MAP[i];

  const obj = { rawScoreRAM: raw, inGameScale1_20: inGameScale };

  if ([0, 1, 2, 3, 6, 7, 8, 21, 22, 26, 29, 34].includes(i)) {
    technical[name] = obj;
  } else if ([4, 5, 9, 16, 17, 19, 25, 27, 28, 39, 42, 44].includes(i)) {
    mental[name] = obj;
  } else if ([33, 35, 36, 37, 38, 41, 43].includes(i)) {
    physical[name] = obj;
  } else if ([10, 11, 12, 13, 14, 15, 18, 20, 30, 31, 32].includes(i)) {
    goalkeeping[name] = obj;
  } else if (i === 23 || i === 24) {
    footRatings[name] = obj;
  } else {
    hidden[name] = obj;
  }
}

// Form Ratings (Last 5 Games from pointer +0x0F8)
const formPtr = pBuf.readBigUInt64LE(0xf8);
const last5Ratings = [];
if (formPtr > 0x10000000n) {
  const fBuf = readMemory(formPtr, 24 * 5);
  if (fBuf) {
    for (let i = 0; i < 5; i++) {
      const rat = fBuf.readUInt16LE(i * 24 + 14);
      const mId = fBuf.readUInt32LE(i * 24 + 8);
      if (rat > 0) {
        last5Ratings.push({
          matchOrder: i + 1,
          matchId: mId,
          averageRating: Number((rat / 100).toFixed(2))
        });
      }
    }
  }
}

// Contract info at +0x168
const contractPtr = pBuf.readBigUInt64LE(0x168);
let weeklyWage = 0;
if (contractPtr > 0x10000000n) {
  const ctBuf = readMemory(contractPtr, 64);
  if (ctBuf) {
    weeklyWage = ctBuf.readUInt32LE(0x18);
  }
}

const finalGaunaJson = {
  metadata: {
    source: "Live Memory fm.exe (Win32 PROCESS_VM_READ)",
    processId: pid,
    playerBaseAddress: `0x${gaunaBase.toString(16)}`,
    structSizeBytes: 0x458,
    timestamp: new Date().toISOString()
  },
  biography: {
    fullName: "Nicolás Gauna",
    uid: uid,
    secondaryUidAnchor: secUid,
    dateOfBirth: dobFormatted,
    dayOfYear: bDay,
    birthYear: bYear,
    age: 2026 - bYear,
    nationality: `${nationality} (${nationCode})`,
    birthCity,
    parentClub: `${parentClub} (${parentClubShort})`,
    clubJoinDate: joinFormatted,
    weeklyWage: weeklyWage > 0 ? `£${weeklyWage.toLocaleString()} p/w` : "N/A"
  },
  abilityAndCondition: {
    currentAbility_CA: ca,
    potentialAbility_PA: pa,
    physicalConditionPct: Math.round(rawCondition / 100),
    matchFitnessPct: Math.round(rawFitness / 100),
    rawConditionRAM: rawCondition,
    rawFitnessRAM: rawFitness
  },
  positionFamiliarity: positions,
  attributes: {
    technical,
    mental,
    physical,
    goalkeeping,
    footRatings,
    hidden
  },
  recentFormLast5Games: {
    sourcePointer: `0x${formPtr.toString(16)}`,
    strideBytes: 24,
    matches: last5Ratings
  }
};

closeHandle(hProcess);

const out1 = path.join(process.cwd(), 'nicolas_gauna_live_ram.json');
const out2 = path.join(process.cwd(), '../../nicolas_gauna_live_ram.json');

fs.writeFileSync(out1, JSON.stringify(finalGaunaJson, null, 2), 'utf8');
try {
  fs.writeFileSync(out2, JSON.stringify(finalGaunaJson, null, 2), 'utf8');
} catch {}

console.log('✅ JSON BERHASIL DIPERBARUI DENGAN URUTAN POSISI RESMI ENGINE!');
console.log(JSON.stringify(finalGaunaJson.positionFamiliarity, null, 2));
