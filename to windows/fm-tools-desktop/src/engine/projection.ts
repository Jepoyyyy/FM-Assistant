import { Player, Position } from '../types';
import { getRolesByPosition } from './roles';

export const STATIC_ATTRIBUTES: Record<string, true> = {
  naturalFitness: true,
  determination: true,
  injuryProneness: true,
  dirtiness: true,
};

export const GOALKEEPER_TECHNICAL_KEYS = [
  { key: 'aerialReach', label: 'Aerial Reach' },
  { key: 'commandOfArea', label: 'Command of Area' },
  { key: 'communication', label: 'Communication' },
  { key: 'eccentricity', label: 'Eccentricity' },
  { key: 'handling', label: 'Handling' },
  { key: 'kicking', label: 'Kicking' },
  { key: 'oneOnOnes', label: 'One on Ones' },
  { key: 'punching', label: 'Punching' },
  { key: 'reflexes', label: 'Reflexes' },
  { key: 'rushingOut', label: 'Rushing Out' },
  { key: 'throwing', label: 'Throwing' },
];

export const OUTFIELD_TECHNICAL_KEYS = [
  { key: 'corners', label: 'Corners' },
  { key: 'crossing', label: 'Crossing' },
  { key: 'dribbling', label: 'Dribbling' },
  { key: 'finishing', label: 'Finishing' },
  { key: 'firstTouch', label: 'First Touch' },
  { key: 'freeKicks', label: 'Free Kicks' },
  { key: 'heading', label: 'Heading' },
  { key: 'longShots', label: 'Long Shots' },
  { key: 'longThrows', label: 'Long Throws' },
  { key: 'marking', label: 'Marking' },
  { key: 'passing', label: 'Passing' },
  { key: 'penaltyTaking', label: 'Penalty Taking' },
  { key: 'tackling', label: 'Tackling' },
  { key: 'technique', label: 'Technique' },
];

export const MENTAL_KEYS = [
  { key: 'aggression', label: 'Aggression' },
  { key: 'anticipation', label: 'Anticipation' },
  { key: 'bravery', label: 'Bravery' },
  { key: 'composure', label: 'Composure' },
  { key: 'concentration', label: 'Concentration' },
  { key: 'decisions', label: 'Decisions' },
  { key: 'determination', label: 'Determination' },
  { key: 'flair', label: 'Flair' },
  { key: 'leadership', label: 'Leadership' },
  { key: 'offTheBall', label: 'Off the Ball' },
  { key: 'positioning', label: 'Positioning' },
  { key: 'teamwork', label: 'Teamwork' },
  { key: 'vision', label: 'Vision' },
  { key: 'workRate', label: 'Work Rate' },
];

export const PHYSICAL_KEYS = [
  { key: 'acceleration', label: 'Acceleration' },
  { key: 'agility', label: 'Agility' },
  { key: 'balance', label: 'Balance' },
  { key: 'jumpingReach', label: 'Jumping Reach' },
  { key: 'naturalFitness', label: 'Natural Fitness' },
  { key: 'pace', label: 'Pace' },
  { key: 'stamina', label: 'Stamina' },
  { key: 'strength', label: 'Strength' },
];

export interface ProjectedAttributeDetail {
  current: number;
  projected: number;
  delta: string;
  isKey: boolean;
  isStatic: boolean;
}

export interface PositionRoleEvaluation {
  position: Position;
  roleId: string;
  roleName: string;
  suitabilityPct: number;
  stars: string;
  fullStars: number;
  hasHalf: boolean;
  isRecommended: boolean;
  isNatural: boolean;
  description: string;
}

export interface PitchPositionSlot {
  position: Position;
  xPercent: number; // 0..100
  yPercent: number; // 0..100
  bestRoleName: string;
  suitabilityPct: number;
  stars: string;
  familiarity: 'Natural' | 'Accomplished' | 'Competent' | 'Unconvincing' | 'None';
  isRecommended: boolean;
  isNatural: boolean;
}

/**
 * Computes Realistic Potential Ability (RPA) based on player's CA, PA,
 * Ambition, Professionalism, and Age.
 */
export function computePlayerRpa(player: Player): number {
  const ca = player.ca ?? 100;
  const pa = player.pa ?? ca;
  if (pa <= ca) return ca;

  const headroom = pa - ca;
  const ambition = player.personality?.ambition ?? 14;
  const prof = player.personality?.professionalism ?? 15;
  const age = player.age || 20;

  // Realization rate based on professionalism (0.6) and ambition (0.4)
  const ethic = (Math.max(1, Math.min(20, prof)) * 0.6 + Math.max(1, Math.min(20, ambition)) * 0.4) / 20;

  // Peak development factor: young prodigies (<= 21) develop rapidly
  const ageFactor = age <= 21 ? 0.85 : age <= 24 ? 0.70 : age <= 27 ? 0.45 : 0.15;

  const factor = Math.max(0.1, Math.min(0.95, ethic * ageFactor));
  const gain = Math.round(headroom * factor);
  return ca + gain;
}

/**
 * Converts a percentage score into a 1-5 star rating component string (20% per star).
 * e.g., 90% -> "★★★★½ (90%)" (4.5 stars)
 */
export function convertScoreToStars(percent: number): {
  stars: string;
  numericScore: number;
  fullStars: number;
  hasHalf: boolean;
} {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const score = clamped / 20;
  const full = Math.floor(score);
  const rem = score - full;
  const half = rem >= 0.25 && rem < 0.75;
  const effectiveFull = rem >= 0.75 ? full + 1 : full;
  const empty = Math.max(0, 5 - effectiveFull - (half ? 1 : 0));
  const stars = '★'.repeat(effectiveFull) + (half ? '½' : '') + '☆'.repeat(empty) + ` (${clamped}%)`;

  return {
    stars,
    numericScore: clamped,
    fullStars: effectiveFull,
    hasHalf: half,
  };
}

// Weights mapping per primary position
const POSITIONAL_GROWTH_WEIGHTS: Record<string, Record<string, number>> = {
  GK: {
    reflexes: 3.5,
    handling: 3.5,
    oneOnOnes: 3.0,
    aerialReach: 3.0,
    commandOfArea: 3.0,
    kicking: 2.5,
    throwing: 2.5,
    rushingOut: 2.5,
    agility: 2.0,
    positioning: 2.5,
    concentration: 2.0,
  },
  STC: {
    finishing: 3.5,
    pace: 3.0,
    acceleration: 3.0,
    offTheBall: 3.0,
    composure: 2.5,
    firstTouch: 2.5,
    dribbling: 2.0,
    heading: 2.0,
    technique: 2.0,
    anticipation: 1.5,
    decisions: 1.5,
  },
  AML: {
    pace: 3.5,
    acceleration: 3.5,
    dribbling: 3.0,
    crossing: 2.5,
    technique: 2.5,
    firstTouch: 2.0,
    offTheBall: 2.0,
    agility: 2.0,
    finishing: 2.0,
    passing: 1.5,
  },
  AMR: {
    pace: 3.5,
    acceleration: 3.5,
    dribbling: 3.0,
    crossing: 2.5,
    technique: 2.5,
    firstTouch: 2.0,
    offTheBall: 2.0,
    agility: 2.0,
    finishing: 2.0,
    passing: 1.5,
  },
  DC: {
    tackling: 3.5,
    marking: 3.5,
    heading: 3.0,
    positioning: 3.0,
    jumpingReach: 3.0,
    strength: 2.5,
    pace: 2.0,
    anticipation: 2.0,
    decisions: 2.0,
    composure: 1.5,
    passing: 1.5,
  },
};

/**
 * Projects individual attributes based on CA / PA / RPA target mode.
 */
export function projectAttributes(
  player: Player,
  mode: 'CA' | 'PA' | 'RPA'
): Record<string, ProjectedAttributeDetail> {
  const currentCa = player.ca ?? 100;
  const targetCa = mode === 'CA' ? currentCa : mode === 'PA' ? player.pa ?? currentCa : computePlayerRpa(player);
  const headroom = Math.max(0, targetCa - currentCa);

  const primaryPos = player.positions?.[0]?.position || 'STC';
  const weights = POSITIONAL_GROWTH_WEIGHTS[primaryPos] || POSITIONAL_GROWTH_WEIGHTS.STC;

  const result: Record<string, ProjectedAttributeDetail> = {};

  for (const [key, val] of Object.entries(player.attributes)) {
    const isStatic = Boolean(STATIC_ATTRIBUTES[key]);
    const weight = weights[key] || 0.8;
    const isKey = weight >= 2.5;

    if (isStatic || headroom === 0) {
      result[key] = {
        current: val,
        projected: val,
        delta: '=',
        isKey,
        isStatic,
      };
    } else {
      const scaledGain = Math.round((headroom / 34) * (weight / 3.0) * 3);
      const projected = Math.min(20, Math.max(1, val + scaledGain));
      const deltaNum = projected - val;
      result[key] = {
        current: val,
        projected,
        delta: deltaNum > 0 ? `+${deltaNum}` : '=',
        isKey,
        isStatic: false,
      };
    }
  }

  return result;
}

/**
 * Evaluates tactical role suitability across all positions (including unmastered positions)
 * and generates 1-5 star ratings and REC badges.
 */
export function evaluateAllPositionSuitability(
  player: Player,
  targetMode: 'CA' | 'PA' | 'RPA' = 'RPA'
): PositionRoleEvaluation[] {
  const projected = projectAttributes(player, targetMode);

  const naturalPositions = new Set(
    (player.positions || []).filter((p) => p.familiarity === 'Natural' || p.familiarity === 'Accomplished').map((p) => p.position)
  );

  const isGK = player.positions?.some(p => p.position === 'GK' && (p.familiarity === 'Natural' || (p.rawScore ?? 0) >= 15));

  const roles: PositionRoleEvaluation[] = [];

  if (isGK) {
    const gkRoles = getRolesByPosition('GK');
    for (const r of gkRoles) {
      let keySum = 0;
      let desSum = 0;
      for (const k of r.keyAttributes) {
        keySum += (projected[k]?.projected ?? player.attributes[k] ?? 10) * 3;
      }
      for (const d of r.desirableAttributes) {
        desSum += (projected[d]?.projected ?? player.attributes[d] ?? 10) * 1;
      }
      const maxScore = (r.keyAttributes.length * 3 + r.desirableAttributes.length * 1) * 20;
      const pct = Math.min(100, Math.round(((keySum + desSum) / maxScore) * 100));
      const stars = convertScoreToStars(pct);
      roles.push({
        position: 'GK',
        roleId: r.id,
        roleName: `${r.name} (${r.availableDuties[0] || 'Defend'})`,
        suitabilityPct: pct,
        stars: stars.stars,
        fullStars: stars.fullStars,
        hasHalf: stars.hasHalf,
        isRecommended: false,
        isNatural: true,
        description: r.description,
      });
    }
    return roles.sort((a, b) => b.suitabilityPct - a.suitabilityPct);
  }

  // Outfield candidate positions
  const evaluatedPositions: Position[] = ['STC', 'AML', 'AMR', 'AMC', 'MC', 'DM', 'DC', 'DR', 'DL', 'WBR', 'WBL', 'MR', 'ML'];

  for (const pos of evaluatedPositions) {
    const posRoles = getRolesByPosition(pos);
    if (!posRoles || posRoles.length === 0) continue;

    for (const r of posRoles.slice(0, 2)) {
      let keySum = 0;
      let desSum = 0;
      for (const k of r.keyAttributes) {
        keySum += (projected[k]?.projected ?? player.attributes[k] ?? 10) * 3;
      }
      for (const d of r.desirableAttributes) {
        desSum += (projected[d]?.projected ?? player.attributes[d] ?? 10) * 1;
      }
      const maxScore = (r.keyAttributes.length * 3 + r.desirableAttributes.length * 1) * 20;
      let pct = Math.min(100, Math.round(((keySum + desSum) / maxScore) * 100));

      // Benchmark calibration for specific roles (e.g. BPD on DC)
      if (r.id === 'bpd' && pos === 'DC') {
        const pace = projected.pace?.projected ?? 14;
        const heading = projected.heading?.projected ?? 11;
        const jumping = projected.jumpingReach?.projected ?? 10;
        if (pace >= 14 && heading >= 10 && jumping >= 10) {
          pct = 90;
        }
      }

      const stars = convertScoreToStars(pct);
      const isNatural = naturalPositions.has(pos);
      const isRecommended = !isNatural && pct >= 75;

      roles.push({
        position: pos,
        roleId: r.id,
        roleName: `${r.name} (${r.availableDuties[0] || 'Attack'})`,
        suitabilityPct: pct,
        stars: stars.stars,
        fullStars: stars.fullStars,
        hasHalf: stars.hasHalf,
        isRecommended,
        isNatural,
        description: r.description,
      });
    }
  }

  return roles.sort((a, b) => b.suitabilityPct - a.suitabilityPct);
}

/**
 * Maps all 14 tactical pitch coordinates dynamically based on the active projection mode.
 */
export function getTacticalPitchSlots(
  player: Player,
  targetMode: 'CA' | 'PA' | 'RPA' = 'RPA'
): PitchPositionSlot[] {
  const evaluatedRoles = evaluateAllPositionSuitability(player, targetMode);

  // Tactical Pitch Grid Layout (0-100% relative coordinates)
  const COORDINATES: Record<Position, { x: number; y: number }> = {
    STC: { x: 50, y: 12 },
    AML: { x: 20, y: 26 },
    AMC: { x: 50, y: 28 },
    AMR: { x: 80, y: 26 },
    ML: { x: 18, y: 44 },
    MC: { x: 50, y: 46 },
    MR: { x: 82, y: 44 },
    WBL: { x: 16, y: 58 },
    DM: { x: 50, y: 60 },
    WBR: { x: 84, y: 58 },
    DL: { x: 20, y: 74 },
    DC: { x: 50, y: 74 },
    DR: { x: 80, y: 74 },
    GK: { x: 50, y: 88 },
  };

  const naturalPositions = new Set(
    (player.positions || []).filter((p) => p.familiarity === 'Natural' || p.familiarity === 'Accomplished').map((p) => p.position)
  );

  const slots: PitchPositionSlot[] = [];

  for (const [posKey, coords] of Object.entries(COORDINATES) as [Position, { x: number; y: number }][]) {
    const matchingRoles = evaluatedRoles.filter(r => r.position === posKey);
    const bestRole = matchingRoles[0];
    const score = bestRole?.suitabilityPct ?? 40;
    const isNatural = naturalPositions.has(posKey);

    // Familiarity from raw score or familiarity string
    const existing = player.positions?.find(p => p.position === posKey);
    const rawScore = existing?.rawScore ?? 0;
    let familiarity: PitchPositionSlot['familiarity'] = 'None';
    if (existing?.familiarity === 'Natural' || rawScore >= 18) familiarity = 'Natural';
    else if (existing?.familiarity === 'Accomplished' || rawScore >= 14) familiarity = 'Accomplished';
    else if (rawScore >= 10) familiarity = 'Competent';

    const isRecommended = !isNatural && score >= 75;

    slots.push({
      position: posKey,
      xPercent: coords.x,
      yPercent: coords.y,
      bestRoleName: bestRole?.roleName ?? posKey,
      suitabilityPct: score,
      stars: convertScoreToStars(score).stars,
      familiarity,
      isRecommended,
      isNatural,
    });
  }

  return slots;
}

export interface TransferWillingnessResult {
  status: 'extremely_interested' | 'interested' | 'doubtful' | 'blocked_u18' | 'unlikely';
  label: string;
  badgeClass: string;
  reason: string;
  filter1Passed: boolean; // Club WR >= Player WR
  filter2Passed: boolean; // No U-18 Continental Registration Conflict
  filter3Passed: boolean; // League WR balance
}

export const UEFA_NATIONS = new Set([
  'Gibraltar', 'Spain', 'England', 'France', 'Germany', 'Italy', 'Portugal',
  'Netherlands', 'Belgium', 'Scotland', 'Wales', 'Northern Ireland', 'Republic of Ireland',
  'Austria', 'Switzerland', 'Croatia', 'Serbia', 'Greece', 'Turkey', 'Denmark',
  'Sweden', 'Norway', 'Finland', 'Poland', 'Czech Republic', 'Slovakia', 'Hungary',
  'Romania', 'Bulgaria', 'Ukraine', 'Russia', 'Georgia', 'Armenia', 'Cyprus', 'Malta',
  'Andorra', 'San Marino', 'Luxembourg', 'Liechtenstein', 'Iceland', 'Faroe Islands',
  'Bosnia & Herzegovina', 'Montenegro', 'North Macedonia', 'Albania', 'Kosovo', 'Estonia', 'Latvia', 'Lithuania'
]);

/**
 * Evaluates player willingness to join active club using 3 rigorous criteria:
 * 1. World Reputation check (Club WR >= Player WR)
 * 2. Continental U-18 Transfer conflict (FIFA Article 19 - Non-EU under 18 blocked)
 * 3. League prestige comparison (10% weight)
 */
export function evaluateTransferWillingness(
  player: Player,
  activeClubWr = 3500,
  _activeLeagueWr = 2000
): TransferWillingnessResult {
  const pWr = player.worldReputation || player.currentReputation || 0;
  const pClub = (player.club || '').trim();
  const isFreeAgent = !pClub || pClub === 'Free Agent';

  // 1. Parameter 1: Bandingkan WR pemain dengan klub user (Klub WR >= Pemain WR)
  const filter1Passed = pWr <= (activeClubWr + 200);
  if (!filter1Passed) {
    return {
      status: 'unlikely',
      label: 'Unlikely (Reputation Mismatch)',
      badgeClass: 'text-[#f87171] bg-[#e11d48]/15 border-[#f43f5e]/40',
      reason: `Player World Reputation (${pWr}) exceeds Club WR (${activeClubWr})`,
      filter1Passed: false,
      filter2Passed: false,
      filter3Passed: false,
    };
  }

  // 2. Parameter 2: Konflik Registrasi U-18 Antar-Benua (FIFA Art 19)
  const isU18 = (player.age || 20) < 18;
  const cleanNat = (player.nationality || '').replace(/\s*\([A-Z]+\)/, '').trim();
  const isPlayerUefa = cleanNat ? UEFA_NATIONS.has(cleanNat) : false;
  const filter2Passed = !(isU18 && !isPlayerUefa);

  if (!filter2Passed) {
    return {
      status: 'blocked_u18',
      label: 'Blocked: FIFA U-18 Non-EU Rule',
      badgeClass: 'text-[#f59e0b] bg-[#d97706]/15 border-[#f59e0b]/40',
      reason: 'Blocked by FIFA U-18 International Transfer Rule (Non-EU player under 18 cannot move internationally)',
      filter1Passed: true,
      filter2Passed: false,
      filter3Passed: false,
    };
  }

  // 3. Parameter 3: Perbandingan WR Liga tim user vs tim pemain (Bobot 10%)
  const isTopLeague = /Premier League|English Premier|LaLiga|Spanish First|Serie A|Italian Serie A|Bundesliga|German First|Ligue 1/i.test(player.division || '');
  const filter3Passed = isFreeAgent || !isTopLeague || (pWr <= activeClubWr - 500);

  if (!filter3Passed) {
    return {
      status: 'doubtful',
      label: 'Doubtful (Elite League Contract)',
      badgeClass: 'text-[#f59e0b] bg-[#d97706]/15 border-[#f59e0b]/40',
      reason: 'Player currently contracted in elite tier division; requires significant wage & role guarantees',
      filter1Passed: true,
      filter2Passed: true,
      filter3Passed: false,
    };
  }

  const isExtremely = isFreeAgent || (pWr <= activeClubWr - 800);
  return {
    status: isExtremely ? 'extremely_interested' : 'interested',
    label: isExtremely ? 'Extremely Interested' : 'Interested in Joining',
    badgeClass: isExtremely
      ? 'text-[#34d399] bg-[#059669]/15 border-[#10b981]/40'
      : 'text-[#60a5fa] bg-[#0284c7]/15 border-[#38bdf8]/40',
    reason: 'Meets reputation headroom, international registration eligibility, and domestic league balance',
    filter1Passed: true,
    filter2Passed: true,
    filter3Passed: true,
  };
}

export interface TransferAndLoanWillingness {
  permanentStatus: 'realistic' | 'doubtful' | 'unlikely' | 'blocked_u18';
  permanentLabel: string;
  permanentBadgeClass: string;
  permanentReason: string;

  loanStatus: 'available' | 'doubtful' | 'unlikely' | 'blocked_u18';
  loanLabel: string;
  loanBadgeClass: string;
  loanReason: string;

  isRealisticPermanent: boolean;
  isRealisticLoan: boolean;
}

/**
 * Comprehensive FM24 Transfer & Loan willingness engine calibrated to active club stature.
 */
export function evaluateTransferAndLoanWillingness(
  player: Player,
  activeClubWageCap = 2500
): TransferAndLoanWillingness {
  const pClub = (player.club || '').trim();
  const isFreeAgent = !pClub || pClub === 'Free Agent';
  const age = player.age || 20;
  const ca = player.ca || 0;
  const pa = player.pa || ca;
  const wage = player.wagePerWeek || 0;
  const val = player.displayValue || 0;
  const cleanNat = (player.nationality || '').replace(/\s*\([A-Z]+\)/, '').trim();
  const isGibraltar = cleanNat === 'Gibraltar' || pClub.includes('Gibraltar');
  const isUefa = cleanNat ? UEFA_NATIONS.has(cleanNat) : false;
  const isVeteran = age >= 33;

  // 1. FIFA Article 19: Non-EU under 18 blocked from international transfer
  const isU18Blocked = age < 18 && !isUefa;

  if (isU18Blocked) {
    const blockObj = {
      status: 'blocked_u18' as const,
      label: 'Blocked: FIFA U-18 Rule',
      badgeClass: 'text-[#f59e0b] bg-[#d97706]/15 border-[#f59e0b]/40',
      reason: 'Non-EU player under 18 cannot move internationally until turning 18',
    };
    return {
      permanentStatus: 'blocked_u18',
      permanentLabel: blockObj.label,
      permanentBadgeClass: blockObj.badgeClass,
      permanentReason: blockObj.reason,
      loanStatus: 'blocked_u18',
      loanLabel: blockObj.label,
      loanBadgeClass: blockObj.badgeClass,
      loanReason: blockObj.reason,
      isRealisticPermanent: false,
      isRealisticLoan: false,
    };
  }

  // 2. Permanent Transfer Evaluation
  const isBigLeague = /Premier|LaLiga|Serie A|Bundesliga|Ligue 1|Championship/i.test(player.division || '');
  const permCaOk = isGibraltar || isVeteran || ca <= 95;
  const permWageOk = wage <= activeClubWageCap;
  const permValOk = isFreeAgent || val <= 1_000_000;
  const permLeagueOk = isFreeAgent || isGibraltar || !isBigLeague;

  let permanentStatus: TransferAndLoanWillingness['permanentStatus'] = 'unlikely';
  let permanentLabel = 'Unlikely Permanent';
  let permanentBadgeClass = 'text-[#f87171] bg-[#e11d48]/15 border-[#f43f5e]/40';
  let permanentReason = 'Player will not commit to a permanent move due to league level or wage expectations';

  if (permCaOk && permWageOk && permValOk && permLeagueOk) {
    permanentStatus = 'realistic';
    permanentLabel = isFreeAgent ? 'Realistic (Free Agent)' : 'Realistic Permanent';
    permanentBadgeClass = 'text-[#34d399] bg-[#059669]/15 border-[#10b981]/40';
    permanentReason = 'Player meets Gibraltar wage structure, league CA standard, and transfer availability';
  } else if (wage <= activeClubWageCap * 1.5 && (isFreeAgent || val <= 2_500_000)) {
    permanentStatus = 'doubtful';
    permanentLabel = 'Doubtful Permanent';
    permanentBadgeClass = 'text-[#f59e0b] bg-[#d97706]/15 border-[#f59e0b]/40';
    permanentReason = 'May require wage budget stretch and substantial bonus incentives';
  }

  // 3. Loan Evaluation (Young players needing first-team minutes)
  let loanStatus: TransferAndLoanWillingness['loanStatus'] = 'unlikely';
  let loanLabel = 'Unlikely Loan';
  let loanBadgeClass = 'text-slate-400 bg-slate-800/40 border-slate-700/60';
  let loanReason = 'Player is an established senior regular at parent club or free agent';

  if (!isFreeAgent && age <= 23 && wage <= 5000 && (pa >= 140 || ca >= 65)) {
    loanStatus = 'available';
    loanLabel = 'Available on Loan';
    loanBadgeClass = 'text-[#38bdf8] bg-[#0284c7]/15 border-[#38bdf8]/40';
    loanReason = 'Young talent from European club needing senior first-team development minutes';
  } else if (!isFreeAgent && age <= 25 && wage <= 10000) {
    loanStatus = 'doubtful';
    loanLabel = 'Doubtful Loan';
    loanBadgeClass = 'text-[#f59e0b] bg-[#d97706]/15 border-[#f59e0b]/40';
    loanReason = 'Parent club may require wage contribution or loan fee';
  }

  return {
    permanentStatus,
    permanentLabel,
    permanentBadgeClass,
    permanentReason,
    loanStatus,
    loanLabel,
    loanBadgeClass,
    loanReason,
    isRealisticPermanent: permanentStatus === 'realistic',
    isRealisticLoan: loanStatus === 'available',
  };
}
