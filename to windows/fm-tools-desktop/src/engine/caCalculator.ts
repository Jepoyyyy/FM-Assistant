import { Player, Position } from '../types';
import { computePlayerRpa } from './projection';

export const FREE_CA_ATTRIBUTES: ReadonlySet<string> = new Set([
  'determination',
  'flair',
  'naturalFitness',
  'aggression',
  'leadership',
  // 8 Hidden Personality Attributes
  'adaptability',
  'ambition',
  'loyalty',
  'pressure',
  'professionalism',
  'sportsmanship',
  'temperament',
  'controversy',
  // 5 Hidden Playing Attributes
  'consistency',
  'importantMatches',
  'injuryProneness',
  'versatility',
  'dirtiness',
]);

export const HIDDEN_PLAYING_KEYS: Array<{ key: string; label: string }> = [
  { key: 'consistency', label: 'Consistency' },
  { key: 'importantMatches', label: 'Important Matches' },
  { key: 'injuryProneness', label: 'Injury Proneness' },
  { key: 'versatility', label: 'Versatility' },
  { key: 'dirtiness', label: 'Dirtiness' },
];

export const HIDDEN_PERSONALITY_KEYS: Array<{ key: string; label: string }> = [
  { key: 'adaptability', label: 'Adaptability' },
  { key: 'ambition', label: 'Ambition' },
  { key: 'loyalty', label: 'Loyalty' },
  { key: 'pressure', label: 'Pressure' },
  { key: 'professionalism', label: 'Professionalism' },
  { key: 'sportsmanship', label: 'Sportsmanship' },
  { key: 'temperament', label: 'Temperament' },
  { key: 'controversy', label: 'Controversy' },
];

export const ATTRIBUTE_LABELS: Record<string, string> = {
  aerialReach: 'Aerial Reach',
  commandOfArea: 'Command of Area',
  communication: 'Communication',
  eccentricity: 'Eccentricity',
  handling: 'Handling',
  kicking: 'Kicking',
  oneOnOnes: 'One on Ones',
  tendencyToPunch: 'Punching',
  punching: 'Punching',
  reflexes: 'Reflexes',
  rushingOut: 'Rushing Out',
  throwing: 'Throwing',
  corners: 'Corners',
  crossing: 'Crossing',
  dribbling: 'Dribbling',
  finishing: 'Finishing',
  firstTouch: 'First Touch',
  freeKickTaking: 'Free Kicks',
  freeKicks: 'Free Kicks',
  heading: 'Heading',
  longShots: 'Long Shots',
  longThrows: 'Long Throws',
  marking: 'Marking',
  passing: 'Passing',
  penaltyTaking: 'Penalty Taking',
  tackling: 'Tackling',
  technique: 'Technique',
  aggression: 'Aggression',
  anticipation: 'Anticipation',
  bravery: 'Bravery',
  composure: 'Composure',
  concentration: 'Concentration',
  decisions: 'Decisions',
  determination: 'Determination',
  flair: 'Flair',
  leadership: 'Leadership',
  offTheBall: 'Off the Ball',
  positioning: 'Positioning',
  teamwork: 'Teamwork',
  vision: 'Vision',
  workRate: 'Work Rate',
  acceleration: 'Acceleration',
  agility: 'Agility',
  balance: 'Balance',
  jumpingReach: 'Jumping Reach',
  naturalFitness: 'Natural Fitness',
  pace: 'Pace',
  stamina: 'Stamina',
  strength: 'Strength',
  leftFoot: 'Left Foot',
  rightFoot: 'Right Foot',
};

const WEAK_FOOT_WEIGHT = 1.5;

const GK_WEIGHTS: Record<string, number> = {
  reflexes: 6,
  handling: 6,
  aerialReach: 5,
  oneOnOnes: 5,
  decisions: 5,
  positioning: 5,
  agility: 5,
  commandOfArea: 4,
  anticipation: 4,
  concentration: 4,
  communication: 3,
  kicking: 3,
  rushingOut: 3,
  acceleration: 3,
  jumpingReach: 3,
  composure: 3,
  bravery: 3,
  throwing: 2,
  tendencyToPunch: 2,
  pace: 2,
  strength: 2,
  balance: 2,
  firstTouch: 2,
  passing: 2,
  vision: 2,
  eccentricity: 1,
  stamina: 1,
};

const DC_WEIGHTS: Record<string, number> = {
  tackling: 5,
  marking: 5,
  jumpingReach: 5,
  positioning: 5,
  decisions: 5,
  acceleration: 5,
  pace: 5,
  heading: 4,
  strength: 4,
  anticipation: 4,
  concentration: 4,
  composure: 3,
  bravery: 3,
  balance: 3,
  agility: 3,
  stamina: 3,
  passing: 2,
  firstTouch: 2,
  technique: 2,
  teamwork: 2,
  workRate: 2,
  vision: 1,
  offTheBall: 1,
  dribbling: 1,
  crossing: 1,
  finishing: 1,
  longShots: 1,
};

const FB_WEIGHTS: Record<string, number> = {
  acceleration: 6,
  pace: 6,
  stamina: 5,
  tackling: 4,
  marking: 4,
  positioning: 4,
  crossing: 4,
  decisions: 4,
  workRate: 4,
  anticipation: 3,
  concentration: 3,
  dribbling: 3,
  firstTouch: 3,
  passing: 3,
  technique: 3,
  teamwork: 3,
  agility: 3,
  balance: 2,
  composure: 2,
  offTheBall: 2,
  bravery: 2,
  strength: 2,
  heading: 2,
  jumpingReach: 2,
  vision: 1,
};

const WB_WEIGHTS: Record<string, number> = {
  acceleration: 6,
  pace: 6,
  stamina: 5,
  crossing: 5,
  dribbling: 4,
  workRate: 4,
  tackling: 4,
  decisions: 4,
  positioning: 3,
  marking: 3,
  firstTouch: 3,
  passing: 3,
  technique: 3,
  offTheBall: 3,
  anticipation: 3,
  teamwork: 3,
  agility: 3,
  concentration: 2,
  composure: 2,
  balance: 2,
  strength: 2,
  vision: 2,
  heading: 1,
  jumpingReach: 1,
};

const DM_WEIGHTS: Record<string, number> = {
  tackling: 5,
  positioning: 5,
  decisions: 5,
  anticipation: 4,
  passing: 4,
  stamina: 4,
  workRate: 4,
  composure: 4,
  marking: 4,
  teamwork: 4,
  concentration: 4,
  firstTouch: 3,
  technique: 3,
  vision: 3,
  strength: 3,
  acceleration: 3,
  pace: 3,
  balance: 3,
  agility: 2,
  bravery: 2,
  heading: 2,
  jumpingReach: 2,
  longShots: 2,
  dribbling: 2,
  offTheBall: 1,
};

const MC_WEIGHTS: Record<string, number> = {
  passing: 5,
  vision: 5,
  decisions: 5,
  firstTouch: 4,
  technique: 4,
  stamina: 4,
  workRate: 4,
  composure: 4,
  anticipation: 4,
  teamwork: 4,
  acceleration: 4,
  pace: 4,
  tackling: 3,
  offTheBall: 3,
  positioning: 3,
  concentration: 3,
  dribbling: 3,
  agility: 3,
  balance: 3,
  marking: 2,
  longShots: 2,
  strength: 2,
  finishing: 2,
  crossing: 1,
  heading: 1,
};

const WIDE_MID_WEIGHTS: Record<string, number> = {
  acceleration: 6,
  pace: 6,
  crossing: 5,
  dribbling: 5,
  stamina: 4,
  technique: 4,
  firstTouch: 4,
  passing: 4,
  workRate: 4,
  offTheBall: 3,
  decisions: 3,
  agility: 3,
  teamwork: 3,
  anticipation: 3,
  composure: 3,
  vision: 2,
  balance: 2,
  finishing: 2,
  tackling: 2,
  positioning: 2,
  concentration: 2,
  strength: 1,
};

const AMC_WEIGHTS: Record<string, number> = {
  vision: 5,
  passing: 5,
  technique: 5,
  firstTouch: 5,
  decisions: 5,
  offTheBall: 4,
  composure: 4,
  dribbling: 4,
  agility: 4,
  acceleration: 4,
  pace: 4,
  finishing: 3,
  anticipation: 3,
  longShots: 3,
  teamwork: 3,
  workRate: 3,
  balance: 3,
  stamina: 3,
  concentration: 2,
  crossing: 2,
  strength: 1,
};

const WINGER_WEIGHTS: Record<string, number> = {
  acceleration: 6,
  pace: 6,
  dribbling: 5,
  technique: 4,
  firstTouch: 4,
  offTheBall: 4,
  agility: 4,
  crossing: 4,
  finishing: 4,
  passing: 3,
  decisions: 3,
  composure: 3,
  anticipation: 3,
  stamina: 3,
  workRate: 3,
  vision: 3,
  balance: 3,
  longShots: 2,
  teamwork: 2,
  concentration: 2,
  strength: 1,
};

const STC_WEIGHTS: Record<string, number> = {
  finishing: 6,
  offTheBall: 5,
  acceleration: 5,
  pace: 5,
  composure: 5,
  anticipation: 4,
  decisions: 4,
  firstTouch: 4,
  dribbling: 4,
  technique: 4,
  agility: 3,
  balance: 3,
  heading: 3,
  jumpingReach: 3,
  strength: 3,
  passing: 2,
  workRate: 2,
  stamina: 2,
  vision: 2,
  longShots: 2,
  concentration: 2,
  teamwork: 2,
  penaltyTaking: 1,
  bravery: 1,
};

export const POSITION_CA_WEIGHTS: Record<Position, Record<string, number>> = {
  GK: GK_WEIGHTS,
  DC: DC_WEIGHTS,
  DL: FB_WEIGHTS,
  DR: FB_WEIGHTS,
  WBL: WB_WEIGHTS,
  WBR: WB_WEIGHTS,
  DM: DM_WEIGHTS,
  MC: MC_WEIGHTS,
  ML: WIDE_MID_WEIGHTS,
  MR: WIDE_MID_WEIGHTS,
  AMC: AMC_WEIGHTS,
  AML: WINGER_WEIGHTS,
  AMR: WINGER_WEIGHTS,
  STC: STC_WEIGHTS,
};

export function normalizeAttrKey(key: string): string {
  if (key === 'freeKicks') return 'freeKickTaking';
  if (key === 'punching') return 'tendencyToPunch';
  return key;
}

function getEffectiveAttrValue(
  attrs: Record<string, number>,
  canonicalKey: string,
  refAttrs?: Record<string, number>
): number {
  if (canonicalKey === 'freeKickTaking') {
    if (refAttrs && attrs.freeKicks !== undefined && attrs.freeKicks !== refAttrs.freeKicks && attrs.freeKickTaking === refAttrs.freeKickTaking) {
      return attrs.freeKicks;
    }
    return attrs.freeKickTaking ?? attrs.freeKicks ?? 10;
  }
  if (canonicalKey === 'tendencyToPunch') {
    if (refAttrs && attrs.punching !== undefined && attrs.punching !== refAttrs.punching && attrs.tendencyToPunch === refAttrs.tendencyToPunch) {
      return attrs.punching;
    }
    return attrs.tendencyToPunch ?? attrs.punching ?? 10;
  }
  return attrs[canonicalKey] ?? 10;
}

function getPositionWeightsAndScale(pos: Position): { weights: Record<string, number>; scaleFactor: number } {
  const weights = POSITION_CA_WEIGHTS[pos] ?? POSITION_CA_WEIGHTS.MC;
  const totalWeight = Object.values(weights).reduce((acc, w) => acc + (w > 0 ? w : 0), 0);
  // FM24 empirical ratio: +1 across all weighted attributes costs ~11 CA points
  const scaleFactor = Math.max(1, totalWeight / 11.0);
  return { weights, scaleFactor };
}

export interface CaCalculationResult {
  calculatedCa: number;
  caDelta: number;
  estimatedRca: number;
  rawDelta: number;
  attributeCostBreakdown: Array<{
    key: string;
    label: string;
    oldVal: number;
    newVal: number;
    caImpact: number;
  }>;
}

export function calculateCaFromAttributes(
  baseCa: number,
  baseAttributes: Record<string, number>,
  editedAttributes: Record<string, number>,
  primaryPosition: Position,
  paOverride?: number,
  age = 22,
  personality?: Player['personality']
): CaCalculationResult {
  const { weights, scaleFactor } = getPositionWeightsAndScale(primaryPosition);
  const attributeCostBreakdown: CaCalculationResult['attributeCostBreakdown'] = [];
  let rawDelta = 0;

  for (const [key, weight] of Object.entries(weights)) {
    if (weight <= 0 || FREE_CA_ATTRIBUTES.has(key)) continue;
    const oldVal = Math.max(1, Math.min(20, Math.round(getEffectiveAttrValue(baseAttributes, key))));
    const newVal = Math.max(1, Math.min(20, Math.round(getEffectiveAttrValue(editedAttributes, key, baseAttributes))));
    const diff = newVal - oldVal;
    if (diff !== 0) {
      const caImpact = (diff * weight) / scaleFactor;
      rawDelta += caImpact;
      attributeCostBreakdown.push({
        key,
        label: ATTRIBUTE_LABELS[key] ?? key,
        oldVal,
        newVal,
        caImpact: Math.round(caImpact * 100) / 100,
      });
    }
  }

  // Weak foot change check
  const oldWeak = Math.min(baseAttributes.leftFoot ?? 10, baseAttributes.rightFoot ?? 10);
  const newWeak = Math.min(editedAttributes.leftFoot ?? 10, editedAttributes.rightFoot ?? 10);
  if (newWeak !== oldWeak) {
    const wfImpact = ((newWeak - oldWeak) * WEAK_FOOT_WEIGHT) / scaleFactor;
    rawDelta += wfImpact;
    attributeCostBreakdown.push({
      key: 'weakFoot',
      label: 'Weak Foot',
      oldVal: oldWeak,
      newVal: newWeak,
      caImpact: Math.round(wfImpact * 100) / 100,
    });
  }

  const clampedBase = Math.max(1, Math.min(200, Math.round(baseCa)));
  const calculatedCa = Math.max(1, Math.min(200, Math.round(clampedBase + rawDelta)));
  const caDelta = calculatedCa - clampedBase;

  const estimatedRca = computePlayerRpa({
    id: 'ca-calc',
    name: 'calc',
    age,
    ca: calculatedCa,
    pa: Math.max(calculatedCa, paOverride ?? calculatedCa),
    positions: [],
    attributes: {},
    personality,
  });

  return {
    calculatedCa,
    caDelta,
    estimatedRca,
    rawDelta: Math.round(rawDelta * 100) / 100,
    attributeCostBreakdown,
  };
}

export interface AttributeDistributionChange {
  key: string;
  label: string;
  oldVal: number;
  newVal: number;
  delta: number;
}

export interface AttributeDistributionResult {
  updatedAttributes: Record<string, number>;
  changes: AttributeDistributionChange[];
  achievedCa: number;
  targetCa: number;
  unspentCaDelta: number;
}

function syncAttrAliases(attrs: Record<string, number>) {
  if (attrs.freeKickTaking !== undefined) {
    attrs.freeKicks = attrs.freeKickTaking;
  } else if (attrs.freeKicks !== undefined) {
    attrs.freeKickTaking = attrs.freeKicks;
  }
  if (attrs.tendencyToPunch !== undefined) {
    attrs.punching = attrs.tendencyToPunch;
  } else if (attrs.punching !== undefined) {
    attrs.tendencyToPunch = attrs.punching;
  }
}

export function distributeAttributesForTargetCa(
  baseCa: number,
  targetCa: number,
  baseAttributes: Record<string, number>,
  primaryPosition: Position
): AttributeDistributionResult {
  const clampedBase = Math.max(1, Math.min(200, Math.round(baseCa)));
  const clampedTarget = Math.max(1, Math.min(200, Math.round(targetCa)));
  const updatedAttributes: Record<string, number> = { ...baseAttributes };

  if (clampedTarget === clampedBase) {
    return {
      updatedAttributes,
      changes: [],
      achievedCa: clampedBase,
      targetCa: clampedTarget,
      unspentCaDelta: 0,
    };
  }

  const { weights, scaleFactor } = getPositionWeightsAndScale(primaryPosition);
  const candidates = Object.entries(weights)
    .filter(([key, weight]) => weight > 0 && !FREE_CA_ATTRIBUTES.has(key))
    .map(([key, weight]) => ({ key, weight }));

  // Ensure working map uses canonical values cleanly
  for (const { key } of candidates) {
    updatedAttributes[key] = Math.max(1, Math.min(20, Math.round(getEffectiveAttrValue(baseAttributes, key))));
  }
  syncAttrAliases(updatedAttributes);

  const isUpgrade = clampedTarget > clampedBase;
  const stepsApplied: Record<string, number> = {};
  const maxIterations = 600;

  let currentCalc = calculateCaFromAttributes(clampedBase, baseAttributes, updatedAttributes, primaryPosition);

  for (let iter = 0; iter < maxIterations; iter++) {
    if (currentCalc.calculatedCa === clampedTarget) break;

    let bestKey: string | null = null;
    let bestScore = -Infinity;

    for (const { key, weight } of candidates) {
      const curVal = updatedAttributes[key] ?? 10;
      if (isUpgrade && curVal >= 20) continue;
      if (!isUpgrade && curVal <= 1) continue;

      const count = stepsApplied[key] ?? 0;
      const spreadPenalty = 1 + count * 0.85;
      const score = isUpgrade
        ? (weight / spreadPenalty) * (0.85 + 0.15 * ((20 - curVal) / 19))
        : (weight * (curVal / 20)) / spreadPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestKey = key;
      }
    }

    if (!bestKey) break;

    const prevDist = Math.abs((clampedBase + currentCalc.rawDelta) - clampedTarget);
    const step = isUpgrade ? 1 : -1;
    updatedAttributes[bestKey] = (updatedAttributes[bestKey] ?? 10) + step;
    syncAttrAliases(updatedAttributes);

    const nextCalc = calculateCaFromAttributes(clampedBase, baseAttributes, updatedAttributes, primaryPosition);
    const nextDist = Math.abs((clampedBase + nextCalc.rawDelta) - clampedTarget);

    // Stop if we overshot target and stepping made distance worse than keeping previous
    if ((isUpgrade && nextCalc.calculatedCa > clampedTarget) || (!isUpgrade && nextCalc.calculatedCa < clampedTarget)) {
      if (nextDist > prevDist) {
        updatedAttributes[bestKey] -= step;
        syncAttrAliases(updatedAttributes);
        break;
      }
      currentCalc = nextCalc;
      stepsApplied[bestKey] = (stepsApplied[bestKey] ?? 0) + 1;
      break;
    }

    stepsApplied[bestKey] = (stepsApplied[bestKey] ?? 0) + 1;
    currentCalc = nextCalc;

    // Avoid floating rounding stalling if step cost < 0.01
    if (1 / scaleFactor <= 0) break;
  }

  const changes: AttributeDistributionChange[] = [];
  for (const { key } of candidates) {
    const oldVal = Math.max(1, Math.min(20, Math.round(getEffectiveAttrValue(baseAttributes, key))));
    const newVal = updatedAttributes[key] ?? oldVal;
    if (newVal !== oldVal) {
      changes.push({
        key,
        label: ATTRIBUTE_LABELS[key] ?? key,
        oldVal,
        newVal,
        delta: newVal - oldVal,
      });
    }
  }
  changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.label.localeCompare(b.label));

  return {
    updatedAttributes,
    changes,
    achievedCa: currentCalc.calculatedCa,
    targetCa: clampedTarget,
    unspentCaDelta: clampedTarget - currentCalc.calculatedCa,
  };
}
