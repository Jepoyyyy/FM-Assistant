// electron/memory/fmPlayerParser.ts
var MODERN_BUILDS = new Set([
  2081827,
  2064704,
  2064705,
  1967899,
  1967900,
  1956370,
  1956371
]);
var POSITION_OFFSETS = {
  432: "STC",
  433: "AML",
  434: "AMR",
  435: "AMC",
  436: "ML",
  437: "MR",
  438: "MC",
  439: "DM",
  440: "WBL",
  441: "WBR",
  442: "DL",
  443: "DR",
  444: "DC",
  445: "GK"
};
var ATTRIBUTE_OFFSETS = {
  528: "Crossing",
  529: "Dribbling",
  530: "Finishing",
  531: "Heading",
  532: "Long Shots",
  533: "Marking",
  534: "Off The Ball",
  535: "Passing",
  536: "Penalty Taking",
  537: "Tackling",
  538: "Technique",
  539: "First Touch",
  540: "Corners",
  541: "Free Kick Taking",
  542: "Long Throws",
  544: "Anticipation",
  545: "Bravery",
  546: "Composure",
  547: "Concentration",
  548: "Decisions",
  549: "Vision",
  550: "Determination",
  551: "Flair",
  552: "Work Rate",
  553: "Teamwork",
  554: "Leadership",
  555: "Aggression",
  556: "Positioning",
  560: "Acceleration",
  561: "Pace",
  562: "Stamina",
  563: "Strength",
  564: "Agility",
  565: "Balance",
  566: "Jumping Reach",
  567: "Natural Fitness",
  576: "Reflexes",
  577: "Handling",
  578: "One On Ones",
  579: "Aerial Reach",
  580: "Command Of Area",
  581: "Communication",
  582: "Kicking",
  583: "Throwing",
  584: "Eccentricity",
  585: "Punching",
  586: "Rushing Out"
};
var VERIFIED_SLOT_ATTRIBUTES = {
  0: "Dribbling",
  1: "Finishing",
  2: "Heading",
  3: "Long Shots",
  4: "Marking",
  5: "Off The Ball",
  6: "Passing",
  7: "Penalty Taking",
  8: "Tackling",
  9: "Vision",
  10: "Handling",
  11: "Aerial Reach",
  12: "Command Of Area",
  13: "Communication",
  14: "Kicking",
  15: "Throwing",
  16: "Anticipation",
  17: "Decisions",
  18: "One On Ones",
  19: "Positioning",
  20: "Reflexes",
  21: "First Touch",
  22: "Technique",
  23: "Left Foot",
  24: "Right Foot",
  25: "Flair",
  26: "Corners",
  27: "Teamwork",
  28: "Work Rate",
  29: "Long Throws",
  30: "Eccentricity",
  31: "Rushing Out",
  32: "Tendency To Punch",
  33: "Natural Fitness",
  34: "Free Kick Taking",
  35: "Strength",
  36: "Stamina",
  37: "Pace",
  38: "Jumping Reach",
  39: "Leadership",
  40: "Dirtiness",
  41: "Agility",
  42: "Bravery",
  43: "Balance",
  44: "Aggression"
};
var VERIFIED_POS_NAMES = [
  "GK",
  "DC",
  "DL",
  "DC",
  "DR",
  "DM",
  "ML",
  "MC",
  "MR",
  "AML",
  "AMC",
  "AMR",
  "STC",
  "WBL",
  "WBR"
];
var GENIE_POSITION_SLOTS_15 = [
  "GK",
  "SW",
  "DL",
  "DC",
  "DR",
  "DM",
  "ML",
  "MC",
  "MR",
  "AML",
  "AMC",
  "AMR",
  "STC",
  "WBL",
  "WBR"
];
var GENIE_ATTRIBUTE_SLOTS_54 = [
  "crossing",
  "dribbling",
  "finishing",
  "heading",
  "longShots",
  "marking",
  "offTheBall",
  "passing",
  "penaltyTaking",
  "tackling",
  "vision",
  "handling",
  "aerialReach",
  "commandOfArea",
  "communication",
  "kicking",
  "throwing",
  "anticipation",
  "decisions",
  "oneOnOnes",
  "positioning",
  "reflexes",
  "firstTouch",
  "technique",
  "leftFoot",
  "rightFoot",
  "flair",
  "corners",
  "teamwork",
  "workRate",
  "longThrows",
  "eccentricity",
  "rushingOut",
  "tendencyToPunch",
  "acceleration",
  "freeKickTaking",
  "strength",
  "stamina",
  "pace",
  "jumpingReach",
  "leadership",
  "dirtiness",
  "balance",
  "bravery",
  "consistency",
  "aggression",
  "agility",
  "importantMatches",
  "injuryProneness",
  "versatility",
  "naturalFitness",
  "determination",
  "composure",
  "concentration"
];
function formatFmDayAndYear(dayOfYear, year) {
  if (!dayOfYear || dayOfYear <= 0 || dayOfYear > 366 || !year || year < 1900 || year > 2100) {
    return;
  }
  const isLeap = year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
  const monthDays = isLeap ? [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let rem = dayOfYear;
  let month = 1;
  for (const md of monthDays) {
    if (rem <= md)
      break;
    rem -= md;
    month++;
  }
  return `${String(year).padStart(4, "0")}-${String(Math.min(12, month)).padStart(2, "0")}-${String(Math.max(1, rem)).padStart(2, "0")}`;
}
function parseGeniePersonAndPlayer(personBuf, playerBuf, personBase, personType = 2, playingDataOffset = 520, extra) {
  const uid = personBuf.readUInt32LE(12);
  const birthDay = personBuf.readUInt16LE(68) & 511;
  const birthYear = personBuf.readUInt16LE(70);
  const inGameYear = extra.inGameYear ?? 2026;
  const age = birthYear >= 1950 && birthYear <= inGameYear ? inGameYear - birthYear : 24;
  const dateOfBirth = formatFmDayAndYear(birthDay, birthYear);
  const intCaps = personBuf[356];
  const intGoals = personBuf[357];
  const personality = {
    adaptability: personBuf[120],
    ambition: personBuf[121],
    loyalty: personBuf[122],
    pressure: personBuf[123],
    professionalism: personBuf[124],
    sportsmanship: personBuf[125],
    temperament: personBuf[126],
    controversy: personBuf[127]
  };
  const weightKg = playerBuf.readUInt16LE(332);
  const heightCm = playerBuf.readUInt16LE(334);
  const displayValue = playerBuf.readInt32LE(464);
  const rawMatchSharpness = playerBuf.readInt16LE(500);
  const jadedness = playerBuf.readInt16LE(502);
  const rawCondition = playerBuf.readInt16LE(504);
  const homeReputation = playerBuf.readInt16LE(506);
  const currentReputation = playerBuf.readInt16LE(508);
  const worldReputation = playerBuf.readInt16LE(510);
  const ca = playerBuf.readUInt16LE(512);
  const pa = playerBuf.readUInt16LE(514);
  const condition = Math.max(0, Math.min(100, Math.round(Math.max(0, rawCondition) / 100)));
  const fitness = Math.max(0, Math.min(100, Math.round(Math.max(0, rawMatchSharpness) / 100)));
  const posMap = new Map;
  let bestPos = { position: "MC", score: 0 };
  for (let i = 0;i < GENIE_POSITION_SLOTS_15.length; i++) {
    const rawPos = GENIE_POSITION_SLOTS_15[i];
    const pos = rawPos === "SW" ? "DC" : rawPos;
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
          rawScore: score
        });
      }
    }
  }
  const positions = Array.from(posMap.values()).sort((a, b) => b.rawScore - a.rawScore);
  if (positions.length === 0) {
    positions.push({
      position: bestPos.position,
      familiarity: scoreToFamiliarity(Math.max(14, bestPos.score)),
      rawScore: bestPos.score
    });
  }
  const attrStart = playingDataOffset + 15;
  const attributes = {};
  for (let i = 0;i < GENIE_ATTRIBUTE_SLOTS_54.length; i++) {
    const key = GENIE_ATTRIBUTE_SLOTS_54[i];
    const raw = playerBuf[attrStart + i] ?? 50;
    const scaled = Math.max(1, Math.min(20, Math.round(raw / 5)));
    attributes[key] = scaled;
  }
  if (attributes.freeKickTaking !== undefined)
    attributes.freeKicks = attributes.freeKickTaking;
  if (attributes.tendencyToPunch !== undefined)
    attributes.punching = attributes.tendencyToPunch;
  const hiddenPlaying = {
    consistency: attributes.consistency ?? 10,
    importantMatches: attributes.importantMatches ?? 10,
    injuryProneness: attributes.injuryProneness ?? 10,
    versatility: attributes.versatility ?? 10,
    dirtiness: attributes.dirtiness ?? 10
  };
  const normalizedName = extra.fullName.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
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
    importedIdentity: uid > 0 ? { uid: String(uid), normalizedName, sourceRow: 0 } : undefined
  };
}
function parseVerifiedLivePersonBuffer(pBuf, personBase, name) {
  const ca = pBuf.readUInt16LE(40);
  const pa = pBuf.readUInt16LE(42);
  const rawCondition = pBuf.readUInt16LE(38);
  const condition = Math.round(rawCondition / 100);
  const positions = [];
  for (let p = 0;p < Math.min(GENIE_POSITION_SLOTS_15.length, 15); p++) {
    const rawPos = GENIE_POSITION_SLOTS_15[p];
    const pos = rawPos === "SW" ? "DC" : rawPos;
    const famScore = pBuf.readUInt8(48 + p);
    if (famScore >= 18) {
      positions.push({ position: pos, familiarity: "Natural" });
    } else if (famScore >= 14) {
      positions.push({ position: pos, familiarity: "Accomplished" });
    }
  }
  const attributes = {};
  for (let i = 0;i < Math.min(GENIE_ATTRIBUTE_SLOTS_54.length, pBuf.length - 63); i++) {
    const attrName = GENIE_ATTRIBUTE_SLOTS_54[i];
    if (attrName) {
      const raw = pBuf[63 + i];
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
    positions: positions.length > 0 ? positions : [{ position: "MC", familiarity: "Natural" }],
    attributes
  };
}
function scoreToFamiliarity(score) {
  if (score >= 18)
    return "Natural";
  if (score >= 14)
    return "Accomplished";
  if (score >= 10)
    return "Unconvincing";
  return "Awkward";
}
function parseRawPlayerBuffer(buffer, buildId, identitySeed) {
  if (buffer.length < 592) {
    throw new Error(`Buffer too short for player struct: ${buffer.length} bytes (expected at least 0x250)`);
  }
  const rawCondition = buffer.readUInt16LE(332);
  const rawFitness = buffer.readUInt16LE(334);
  const condition = Math.round(rawCondition / 100);
  const fitness = Math.round(rawFitness / 100);
  const reputation = buffer.readUInt32LE(464);
  const alignmentShift = MODERN_BUILDS.has(buildId) ? 4 : 0;
  const caOffset = 496 + alignmentShift;
  const paOffset = 498 + alignmentShift;
  const ca = buffer.readUInt16LE(caOffset);
  const pa = buffer.readUInt16LE(paOffset);
  const positions = [];
  for (const [offsetStr, pos] of Object.entries(POSITION_OFFSETS)) {
    const offset = Number(offsetStr);
    if (offset < buffer.length) {
      const score = buffer.readUInt8(offset);
      if (score > 0) {
        positions.push({
          position: pos,
          familiarity: scoreToFamiliarity(score)
        });
      }
    }
  }
  const attributes = {};
  if (buffer.length >= 117 && buffer[64] > 0) {
    for (let i = 0;i < 45; i++) {
      const attrName = VERIFIED_SLOT_ATTRIBUTES[i];
      if (attrName) {
        const raw = buffer[64 + i];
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
    reputation
  };
}
export {
  GENIE_ATTRIBUTE_SLOTS_54,
  GENIE_POSITION_SLOTS_15,
  VERIFIED_POS_NAMES,
  VERIFIED_SLOT_ATTRIBUTES,
  formatFmDayAndYear,
  parseGeniePersonAndPlayer,
  parseRawPlayerBuffer,
  parseVerifiedLivePersonBuffer
};
