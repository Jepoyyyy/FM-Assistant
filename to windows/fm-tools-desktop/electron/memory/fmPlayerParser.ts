import { Player, Position, PositionalFamiliarity } from '../../src/types';

export interface ParsedLivePlayer extends Player {
  ca: number;
  pa: number;
  fitness: number;
  condition: number;
  reputation?: number;
}

export interface PlayerIdentitySeed {
  id: string;
  name: string;
  club?: string;
  nationality?: string;
  age?: number;
}

const MODERN_BUILDS = new Set<number>([
  0x1fc423, // 24.4.2
  0x1f8140, // 24.4.1
  0x1f8141, // 24.4.1
  0x1e071b, // 24.3.0
  0x1e071c, // 24.3.0
  0x1dda12, // 24.2.0
  0x1dda13, // 24.2.0
]);

const POSITION_OFFSETS: Record<number, Position> = {
  0x1b0: 'STC',
  0x1b1: 'AML',
  0x1b2: 'AMR',
  0x1b3: 'AMC',
  0x1b4: 'ML',
  0x1b5: 'MR',
  0x1b6: 'MC',
  0x1b7: 'DM',
  0x1b8: 'WBL',
  0x1b9: 'WBR',
  0x1ba: 'DL',
  0x1bb: 'DR',
  0x1bc: 'DC',
  0x1bd: 'GK',
};

const ATTRIBUTE_OFFSETS: Record<number, string> = {
  // Technical
  0x210: 'Crossing',
  0x211: 'Dribbling',
  0x212: 'Finishing',
  0x213: 'Heading',
  0x214: 'Long Shots',
  0x215: 'Marking',
  0x216: 'Off The Ball',
  0x217: 'Passing',
  0x218: 'Penalty Taking',
  0x219: 'Tackling',
  0x21a: 'Technique',
  0x21b: 'First Touch',
  0x21c: 'Corners',
  0x21d: 'Free Kick Taking',
  0x21e: 'Long Throws',

  // Mental
  0x220: 'Anticipation',
  0x221: 'Bravery',
  0x222: 'Composure',
  0x223: 'Concentration',
  0x224: 'Decisions',
  0x225: 'Vision',
  0x226: 'Determination',
  0x227: 'Flair',
  0x228: 'Work Rate',
  0x229: 'Teamwork',
  0x22a: 'Leadership',
  0x22b: 'Aggression',
  0x22c: 'Positioning',

  // Physical
  0x230: 'Acceleration',
  0x231: 'Pace',
  0x232: 'Stamina',
  0x233: 'Strength',
  0x234: 'Agility',
  0x235: 'Balance',
  0x236: 'Jumping Reach',
  0x237: 'Natural Fitness',

  // Goalkeeping
  0x240: 'Reflexes',
  0x241: 'Handling',
  0x242: 'One On Ones',
  0x243: 'Aerial Reach',
  0x244: 'Command Of Area',
  0x245: 'Communication',
  0x246: 'Kicking',
  0x247: 'Throwing',
  0x248: 'Eccentricity',
  0x249: 'Punching',
  0x24a: 'Rushing Out',
};
export const VERIFIED_SLOT_ATTRIBUTES: Record<number, string> = {
  0: 'Dribbling',         // Slot [1]
  1: 'Finishing',         // Slot [2]
  2: 'Heading',           // Slot [3]
  3: 'Long Shots',        // Slot [4]
  4: 'Marking',           // Slot [5]
  5: 'Off The Ball',      // Slot [6]
  6: 'Passing',           // Slot [7]
  7: 'Penalty Taking',    // Slot [8]
  8: 'Tackling',          // Slot [9]
  9: 'Vision',            // Slot [10]
  10: 'Handling',         // Slot [11] (GK - Confirmed Alisson 16, Courtois 16)
  11: 'Aerial Reach',     // Slot [12] (GK - Confirmed Alisson 15, Courtois 20)
  12: 'Command Of Area',  // Slot [13] (GK - Confirmed Alisson 13, Courtois 16)
  13: 'Communication',    // Slot [14] (GK - Confirmed Alisson 14, Courtois 14)
  14: 'Kicking',          // Slot [15] (GK)
  15: 'Throwing',         // Slot [16] (GK)
  16: 'Anticipation',     // Slot [17]
  17: 'Decisions',        // Slot [18]
  18: 'One On Ones',      // Slot [19] (GK)
  19: 'Positioning',      // Slot [20]
  20: 'Reflexes',         // Slot [21] (GK)
  21: 'First Touch',      // Slot [22]
  22: 'Technique',        // Slot [23]
  23: 'Left Foot',        // Slot [24]
  24: 'Right Foot',       // Slot [25]
  25: 'Flair',            // Slot [26]
  26: 'Corners',          // Slot [27]
  27: 'Teamwork',         // Slot [28]
  28: 'Work Rate',        // Slot [29]
  29: 'Long Throws',      // Slot [30]
  30: 'Eccentricity',     // Slot [31]
  31: 'Rushing Out',      // Slot [32]
  32: 'Tendency To Punch',// Slot [33]
  33: 'Natural Fitness',  // Slot [34]
  34: 'Free Kick Taking', // Slot [35]
  35: 'Strength',         // Slot [36]
  36: 'Stamina',          // Slot [37]
  37: 'Pace',             // Slot [38]
  38: 'Jumping Reach',    // Slot [39]
  39: 'Leadership',       // Slot [40]
  40: 'Dirtiness',        // Slot [41]
  41: 'Agility',          // Slot [42]
  42: 'Bravery',          // Slot [43] (Confirmed Alisson 14, Courtois 15, Camavinga 15)
  43: 'Balance',          // Slot [44]
  44: 'Aggression',       // Slot [45]
};

export const VERIFIED_POS_NAMES: Position[] = [
  'GK', 'DC', 'DL', 'DC', 'DR', 'DM', 'ML', 'MC', 'MR', 'AML', 'AMC', 'AMR', 'STC', 'WBL', 'WBR'
];

export const GENIE_POSITION_SLOTS_15: Array<Position | 'SW'> = [
  'GK', 'SW', 'DL', 'DC', 'DR', 'DM', 'ML', 'MC', 'MR', 'AML', 'AMC', 'AMR', 'STC', 'WBL', 'WBR',
];

/**
 * Exact 54-byte attribute map from TFMPlayingData.LoadFromMemory (0x896338) & RTTI (0x80F424)
 * Starts at PlayerDataBase + 0x208 + 0x0F (= PlayerDataBase + 0x217, or SubObj_1D8 + 0x3F).
 */
export const GENIE_ATTRIBUTE_SLOTS_54: readonly string[] = [
  'crossing',         // +0x0F (+0x217)
  'dribbling',        // +0x10 (+0x218)
  'finishing',        // +0x11 (+0x219)
  'heading',          // +0x12 (+0x21A)
  'longShots',        // +0x13 (+0x21B)
  'marking',          // +0x14 (+0x21C)
  'offTheBall',       // +0x15 (+0x21D)
  'passing',          // +0x16 (+0x21E)
  'penaltyTaking',    // +0x17 (+0x21F)
  'tackling',         // +0x18 (+0x220)
  'vision',           // +0x19 (+0x221)
  'handling',         // +0x1A (+0x222)
  'aerialReach',      // +0x1B (+0x223)
  'commandOfArea',    // +0x1C (+0x224)
  'communication',    // +0x1D (+0x225)
  'kicking',          // +0x1E (+0x226)
  'throwing',         // +0x1F (+0x227)
  'anticipation',     // +0x20 (+0x228)
  'decisions',        // +0x21 (+0x229)
  'oneOnOnes',        // +0x22 (+0x22A)
  'positioning',      // +0x23 (+0x22B)
  'reflexes',         // +0x24 (+0x22C)
  'firstTouch',       // +0x25 (+0x22D)
  'technique',        // +0x26 (+0x22E)
  'leftFoot',         // +0x27 (+0x22F)
  'rightFoot',        // +0x28 (+0x230)
  'flair',            // +0x29 (+0x231)
  'corners',          // +0x2A (+0x232)
  'teamwork',         // +0x2B (+0x233)
  'workRate',         // +0x2C (+0x234)
  'longThrows',       // +0x2D (+0x235)
  'eccentricity',     // +0x2E (+0x236)
  'rushingOut',       // +0x2F (+0x237)
  'tendencyToPunch',  // +0x30 (+0x238)
  'acceleration',     // +0x31 (+0x239)
  'freeKickTaking',   // +0x32 (+0x23A)
  'strength',         // +0x33 (+0x23B)
  'stamina',          // +0x34 (+0x23C)
  'pace',             // +0x35 (+0x23D)
  'jumpingReach',     // +0x36 (+0x23E)
  'leadership',       // +0x37 (+0x23F)
  'dirtiness',        // +0x38 (+0x240)
  'balance',          // +0x39 (+0x241)
  'bravery',          // +0x3A (+0x242)
  'consistency',      // +0x3B (+0x243)
  'aggression',       // +0x3C (+0x244)
  'agility',          // +0x3D (+0x245)
  'importantMatches', // +0x3E (+0x246)
  'injuryProneness',  // +0x3F (+0x247)
  'versatility',      // +0x40 (+0x248)
  'naturalFitness',   // +0x41 (+0x249)
  'determination',    // +0x42 (+0x24A)
  'composure',        // +0x43 (+0x24B)
  'concentration',    // +0x44 (+0x24C)
] as const;

export interface GeniePlayerExtraMetadata {
  fullName: string;
  legalFullName?: string;
  nationality?: string;
  nationCode?: string;
  birthCity?: string;
  club?: string;
  division?: string;
  wagePerWeek?: number;
  contractExpiry?: string;
  shirtNumber?: number;
  isOnLoan?: boolean;
  inGameYear?: number;
}

export function formatFmDayAndYear(dayOfYear: number, year: number): string | undefined {
  if (!dayOfYear || dayOfYear <= 0 || dayOfYear > 366 || !year || year < 1900 || year > 2100) {
    return undefined;
  }
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const monthDays = isLeap
    ? [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let rem = dayOfYear;
  let month = 1;
  for (const md of monthDays) {
    if (rem <= md) break;
    rem -= md;
    month++;
  }
  return `${String(year).padStart(4, '0')}-${String(Math.min(12, month)).padStart(2, '0')}-${String(Math.max(1, rem)).padStart(2, '0')}`;
}

/**
 * Parses a complete player entity from TFMPerson buffer (0x16C bytes at PersonBase)
 * and TFMPlayerData/TFMPlayingData buffer (0x458 bytes at PlayerDataBase).
 */
export function parseGeniePersonAndPlayer(
  personBuf: Buffer,
  playerBuf: Buffer,
  personBase: bigint,
  personType: 2 | 3 = 2,
  playingDataOffset = 0x208,
  extra: GeniePlayerExtraMetadata
): ParsedLivePlayer {
  const uid = personBuf.readUInt32LE(0x0c);
  const birthDay = personBuf.readUInt16LE(0x44) & 0x01ff;
  const birthYear = personBuf.readUInt16LE(0x46);
  const inGameYear = extra.inGameYear ?? 2026;
  const age = birthYear >= 1950 && birthYear <= inGameYear ? inGameYear - birthYear : 24;
  const dateOfBirth = formatFmDayAndYear(birthDay, birthYear);

  const intCaps = personBuf[0x164];
  const intGoals = personBuf[0x165];

  const personality = {
    adaptability: personBuf[0x78],
    ambition: personBuf[0x79],
    loyalty: personBuf[0x7a],
    pressure: personBuf[0x7b],
    professionalism: personBuf[0x7c],
    sportsmanship: personBuf[0x7d],
    temperament: personBuf[0x7e],
    controversy: personBuf[0x7f],
  };

  const weightKg = playerBuf.readUInt16LE(0x14c);
  const heightCm = playerBuf.readUInt16LE(0x14e);
  const displayValue = playerBuf.readInt32LE(0x1d0);
  const rawMatchSharpness = playerBuf.readInt16LE(0x1f4);
  const jadedness = playerBuf.readInt16LE(0x1f6);
  const rawCondition = playerBuf.readInt16LE(0x1f8);
  const homeReputation = playerBuf.readInt16LE(0x1fa);
  const currentReputation = playerBuf.readInt16LE(0x1fc);
  const worldReputation = playerBuf.readInt16LE(0x1fe);
  const ca = playerBuf.readUInt16LE(0x200);
  const pa = playerBuf.readUInt16LE(0x202);

  const condition = Math.max(0, Math.min(100, Math.round(Math.max(0, rawCondition) / 100)));
  const fitness = Math.max(0, Math.min(100, Math.round(Math.max(0, rawMatchSharpness) / 100)));

  // Parse 15 Positions at playingDataOffset (+0x208..+0x216)
  const posMap = new Map<Position, { position: Position; familiarity: PositionalFamiliarity; rawScore: number }>();
  let bestPos: { position: Position; score: number } = { position: 'MC', score: 0 };

  for (let i = 0; i < GENIE_POSITION_SLOTS_15.length; i++) {
    const rawPos = GENIE_POSITION_SLOTS_15[i];
    const pos: Position = rawPos === 'SW' ? 'DC' : rawPos;
    const score = playerBuf[playingDataOffset + i] ?? 1;
    if (score > bestPos.score) {
      bestPos = { position: pos, score };
    }
    if (score >= 10) {
      const existing = posMap.get(pos);
      if (!existing || score > existing.rawScore) {
        posMap.set(pos, {
          position: pos,
          familiarity: scoreToFamiliarity(score),
          rawScore: score,
        });
      }
    }
  }

  const positions = Array.from(posMap.values()).sort((a, b) => b.rawScore - a.rawScore);
  if (positions.length === 0) {
    positions.push({
      position: bestPos.position,
      familiarity: scoreToFamiliarity(Math.max(14, bestPos.score)),
      rawScore: bestPos.score,
    });
  }

  // Parse 54 Attributes at playingDataOffset + 0x0F (+0x217..+0x24C)
  const attrStart = playingDataOffset + 0x0f;
  const attributes: Record<string, number> = {};
  for (let i = 0; i < GENIE_ATTRIBUTE_SLOTS_54.length; i++) {
    const key = GENIE_ATTRIBUTE_SLOTS_54[i];
    const raw = playerBuf[attrStart + i] ?? 50;
    const scaled = Math.max(1, Math.min(20, Math.round(raw / 5)));
    attributes[key] = scaled;
  }
  // UI alias compatibility for PlayerAttributesModal.tsx
  if (attributes.freeKickTaking !== undefined) attributes.freeKicks = attributes.freeKickTaking;
  if (attributes.tendencyToPunch !== undefined) attributes.punching = attributes.tendencyToPunch;

  const hiddenPlaying = {
    consistency: attributes.consistency ?? 10,
    importantMatches: attributes.importantMatches ?? 10,
    injuryProneness: attributes.injuryProneness ?? 10,
    versatility: attributes.versatility ?? 10,
    dirtiness: attributes.dirtiness ?? 10,
  };

  const normalizedName = extra.fullName
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

  return {
    id: uid > 0 ? `fm-uid-${uid}` : `fm-ram-${personBase.toString(16)}`,
    uid,
    name: extra.fullName,
    legalFullName: extra.legalFullName,
    age,
    dateOfBirth,
    birthCity: extra.birthCity,
    club: extra.club,
    division: extra.division,
    nationality: extra.nationality,
    nationCode: extra.nationCode,
    ca,
    pa,
    condition,
    fitness,
    jadedness,
    heightCm,
    weightKg,
    displayValue,
    wagePerWeek: extra.wagePerWeek,
    contractExpiry: extra.contractExpiry,
    shirtNumber: extra.shirtNumber,
    isOnLoan: extra.isOnLoan,
    reputation: currentReputation,
    homeReputation,
    currentReputation,
    worldReputation,
    leftFoot: attributes.leftFoot,
    rightFoot: attributes.rightFoot,
    intCaps,
    intGoals,
    memoryAddress: `0x${personBase.toString(16)}`,
    positions,
    attributes,
    hiddenPlaying,
    personality,
    importedIdentity: uid > 0 ? { uid: String(uid), normalizedName, sourceRow: 0 } : undefined,
  };
}

export function parseVerifiedLivePersonBuffer(
  pBuf: Buffer,
  personBase: bigint,
  name: string
): ParsedLivePlayer {
  const ca = pBuf.readUInt16LE(0x28);
  const pa = pBuf.readUInt16LE(0x2a);
  const rawCondition = pBuf.readUInt16LE(0x26);
  const condition = Math.round(rawCondition / 100);

  const positions: Array<{ position: Position; familiarity: PositionalFamiliarity }> = [];
  for (let p = 0; p < Math.min(GENIE_POSITION_SLOTS_15.length, 15); p++) {
    const rawPos = GENIE_POSITION_SLOTS_15[p];
    const pos: Position = rawPos === 'SW' ? 'DC' : rawPos;
    const famScore = pBuf.readUInt8(0x30 + p);
    if (famScore >= 18) {
      positions.push({ position: pos, familiarity: 'Natural' });
    } else if (famScore >= 14) {
      positions.push({ position: pos, familiarity: 'Accomplished' });
    }
  }

  const attributes: Record<string, number> = {};
  for (let i = 0; i < Math.min(GENIE_ATTRIBUTE_SLOTS_54.length, pBuf.length - 0x3f); i++) {
    const attrName = GENIE_ATTRIBUTE_SLOTS_54[i];
    if (attrName) {
      const raw = pBuf[0x3f + i];
      const val = Math.max(1, Math.min(20, Math.round(raw / 5)));
      attributes[attrName] = val;
    }
  }

  return {
    id: `fm-ram-${personBase.toString(16)}`,
    name,
    age: 24,
    ca,
    pa,
    condition,
    fitness: 95,
    positions: positions.length > 0 ? positions : [{ position: 'MC', familiarity: 'Natural' }],
    attributes,
  };
}

function scoreToFamiliarity(score: number): PositionalFamiliarity {
  if (score >= 18) return 'Natural';
  if (score >= 14) return 'Accomplished';
  if (score >= 10) return 'Unconvincing';
  return 'Awkward';
}

/**
 * Parses a raw 0x458 (1112 bytes) player struct buffer from FM24 memory.
 */
export function parseRawPlayerBuffer(
  buffer: Buffer,
  buildId: number,
  identitySeed: PlayerIdentitySeed
): ParsedLivePlayer {
  if (buffer.length < 0x250) {
    throw new Error(`Buffer too short for player struct: ${buffer.length} bytes (expected at least 0x250)`);
  }

  // 1. Condition and Fitness
  const rawCondition = buffer.readUInt16LE(0x14c);
  const rawFitness = buffer.readUInt16LE(0x14e);
  const condition = Math.round(rawCondition / 100);
  const fitness = Math.round(rawFitness / 100);

  // 2. Reputation
  const reputation = buffer.readUInt32LE(0x1d0);

  // 3. Ability (CA / PA) with alignment shift
  const alignmentShift = MODERN_BUILDS.has(buildId) ? 4 : 0;
  const caOffset = 0x1f0 + alignmentShift;
  const paOffset = 0x1f2 + alignmentShift;

  const ca = buffer.readUInt16LE(caOffset);
  const pa = buffer.readUInt16LE(paOffset);

  // 4. Positions & Familiarity
  const positions: Array<{ position: Position; familiarity: PositionalFamiliarity }> = [];
  for (const [offsetStr, pos] of Object.entries(POSITION_OFFSETS)) {
    const offset = Number(offsetStr);
    if (offset < buffer.length) {
      const score = buffer.readUInt8(offset);
      if (score > 0) {
        positions.push({
          position: pos,
          familiarity: scoreToFamiliarity(score),
        });
      }
    }
  }

  // 5. Attributes (prefer verified slot array if present, fallback to legacy fixture offsets)
  const attributes: Record<string, number> = {};
  if (buffer.length >= 0x75 && buffer[0x40] > 0) {
    for (let i = 0; i < 45; i++) {
      const attrName = VERIFIED_SLOT_ATTRIBUTES[i];
      if (attrName) {
        const raw = buffer[0x40 + i];
        attributes[attrName] = Math.max(1, Math.min(20, Math.round(raw / 5)));
      }
    }
  }

  if (Object.keys(attributes).length === 0) {
    for (const [offsetStr, name] of Object.entries(ATTRIBUTE_OFFSETS)) {
      const offset = Number(offsetStr);
      if (offset < buffer.length) {
        const val = buffer.readUInt8(offset);
        if (val > 0) {
          attributes[name] = val;
        }
      }
    }
  }

  return {
    id: identitySeed.id,
    name: identitySeed.name,
    age: identitySeed.age ?? 24,
    club: identitySeed.club,
    nationality: identitySeed.nationality,
    positions,
    attributes,
    ca,
    pa,
    fitness,
    condition,
    reputation,
  };
}
