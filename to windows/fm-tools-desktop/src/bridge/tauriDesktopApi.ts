import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import {
  FmDesktopAPI,
  DatabaseQueryOptions,
  DatabaseQueryResult,
  LiveSyncResult,
  SyncProgress,
  Player,
  TacticSlot,
  Position,
  Duty,
  PositionalFamiliarity,
  OpponentExploits,
  ClubSummary,
  MatchIntelQueryOptions,
  PlayerDevelopmentRecord,
  MentoringBlueprint,
  EditorNationOption,
  EditorClubOption,
  EditorRelationEntry,
  LivePlayerEditorState,
  PlayerEditorPatchPayload,
  PlayerEditorPatchResult,
  LiveTransferState,
  PermanentTransferPayload,
  LoanTransferPayload,
  TransferActionResult,
  PlayingTimeOption,
  LoanEndDateOption,
} from '../types';
import { DEMO_SQUADS } from '../data/demoSquads';

const MOCK_SCOUT_CLUBS: ClubSummary[] = [
  { clubId: 2, clubName: 'Manchester Blue', division: 'English Premier Division', playerCount: 25, avgCa: 162 },
  { clubId: 3, clubName: 'Liverpool Red', division: 'English Premier Division', playerCount: 24, avgCa: 158 },
  { clubId: 4, clubName: 'Madrid White', division: 'Spanish First Division', playerCount: 26, avgCa: 165 },
];

const MOCK_OPPONENT_EXPLOITS: OpponentExploits = {
  clubId: 2,
  clubName: 'Manchester Blue',
  formationName: '4-4-2 Narrow Diamond',
  dangerRating: 88,
  top3Weaknesses: [
    {
      title: 'Slow Defender: Harry Maguire',
      description: 'Defender possesses low pace (9/20) creating a severe vulnerability behind the defensive line against quick forwards.',
      category: 'slow_defense',
      targetPlayerName: 'Harry Maguire',
    },
    {
      title: 'Pressing Blunder Outlet: Nervous CB',
      description: 'Central defender displays fragile composure (8/20) and first touch (9/20). Highly susceptible to aggressive pressing triggers.',
      category: 'nervous_outlet',
      targetPlayerName: 'Nervous CB',
    },
    {
      title: 'Flank Vacuum (Narrow Shape)',
      description: 'Opponent formation lacks wide midfielders or wingers, leaving full-backs isolated against overloads.',
      category: 'flank_vacuum',
    },
  ],
  oppositionInstructions: [
    {
      playerUid: 103,
      playerName: 'Harry Maguire',
      position: 'DC',
      tightMarking: 'Default',
      triggerPress: 'Always',
      tackling: 'Default',
      showOntoFoot: 'None',
      reasoning: 'Punish low composure/first touch in backline; force hurried clearances',
    },
    {
      playerUid: 106,
      playerName: 'Kevin De Bruyne',
      position: 'MC',
      tightMarking: 'Always',
      triggerPress: 'Default',
      tackling: 'Harder',
      showOntoFoot: 'None',
      reasoning: 'Deny time and space to primary playmaker; exploit injury hesitation in 50-50 duels',
    },
    {
      playerUid: 108,
      playerName: 'Jack Grealish',
      position: 'AML',
      tightMarking: 'Default',
      triggerPress: 'Default',
      tackling: 'Default',
      showOntoFoot: 'Left Foot',
      reasoning: 'Force onto weaker left foot to spoil crossing/shooting accuracy',
    },
  ],
  tacticalTweak: {
    isOverhaulRecommended: true,
    currentTacticWinProb: 0.48,
    tweakTacticWinProb: 0.56,
    overhaulFormationName: '3-4-2-1 Box Midfield',
    overhaulWinProb: 0.72,
    recommendedTeamInstructions: ['Pass Into Space', 'Focus Play Down Flanks'],
    overhaulReasoning: 'Your 4-3-3 is outnumbered in central midfield against their 4-4-2 Narrow Diamond. Overhaul to 3-4-2-1 Box provides a 4v3 central overload while retaining wide width.',
  },
};

const MOCK_DEVELOPMENT_RECORDS: PlayerDevelopmentRecord[] = [
  {
    uid: 204,
    name: 'Ethan Nwaneri',
    age: 17,
    position: 'AMC',
    ca: 124,
    pa: 176,
    rpa: 168,
    headroom: 52,
    healthCategory: 'fast_track',
    personality: {
      professionalism: 17,
      ambition: 16,
      determination: 16,
      loyalty: 15,
      pressure: 14,
    },
    competitiveHidden: {
      consistency: 13,
      importantMatches: 14,
      injuryProneness: 6,
    },
    recommendedTrainingFocus: 'Passing & Final Third',
    loanAlert: undefined,
  },
  {
    uid: 205,
    name: 'Myles Lewis-Skelly',
    age: 18,
    position: 'MC',
    ca: 122,
    pa: 170,
    rpa: 156,
    headroom: 48,
    healthCategory: 'needs_guidance',
    personality: {
      professionalism: 12,
      ambition: 14,
      determination: 15,
      loyalty: 14,
      pressure: 14,
    },
    competitiveHidden: {
      consistency: 13,
      importantMatches: 13,
      injuryProneness: 7,
    },
    recommendedTrainingFocus: 'Passing & Final Third',
    loanAlert: 'LOAN ALERT: Limited match minutes threaten CA development. Loan out with Regular Starter guarantee.',
  },
  {
    uid: 206,
    name: 'Raw Slacker Talent',
    age: 18,
    position: 'STC',
    ca: 115,
    pa: 168,
    rpa: 132,
    headroom: 53,
    healthCategory: 'danger_slacker',
    personality: {
      professionalism: 8,
      ambition: 15,
      determination: 11,
      loyalty: 12,
      pressure: 10,
    },
    competitiveHidden: {
      consistency: 11,
      importantMatches: 9,
      injuryProneness: 8,
    },
    recommendedTrainingFocus: 'Attacking Movement & Finishing',
    loanAlert: 'LOAN ALERT: Limited match minutes threaten CA development. Loan out with Regular Starter guarantee.',
  },
  {
    uid: 207,
    name: 'Ayden Heaven',
    age: 18,
    position: 'DC',
    ca: 110,
    pa: 158,
    rpa: 144,
    headroom: 48,
    healthCategory: 'needs_guidance',
    personality: {
      professionalism: 14,
      ambition: 13,
      determination: 14,
      loyalty: 13,
      pressure: 13,
    },
    competitiveHidden: {
      consistency: 12,
      importantMatches: 11,
      injuryProneness: 6,
    },
    recommendedTrainingFocus: 'Defensive Positioning & Aerial',
    loanAlert: 'LOAN ALERT: Limited match minutes threaten CA development. Loan out with Regular Starter guarantee.',
  },
];

const MOCK_MENTORING_BLUEPRINT: MentoringBlueprint = {
  squadState: 'mentors_available',
  groups: [
    {
      groupName: 'Group 1 (AMC)',
      mentorName: 'Martin Ødegaard',
      mentorUid: 201,
      mentorProfessionalism: 19,
      menteeNames: ['Ethan Nwaneri', 'Myles Lewis-Skelly'],
    },
    {
      groupName: 'Group 2 (DC)',
      mentorName: 'Gabriel Magalhães',
      mentorUid: 202,
      mentorProfessionalism: 17,
      menteeNames: ['Ayden Heaven'],
    },
  ],
  transferRecommendations: [
    {
      uid: 9001,
      name: 'James Milner',
      age: 38,
      club: 'Brighton',
      professionalism: 20,
      estimatedValue: 'Free Transfer / Nominal',
    },
    {
      uid: 9002,
      name: 'César Azpilicueta',
      age: 35,
      club: 'Atlético Madrid',
      professionalism: 19,
      estimatedValue: '£500k - £1.2M',
    },
    {
      uid: 9003,
      name: 'Luka Modrić',
      age: 39,
      club: 'Real Madrid',
      professionalism: 19,
      estimatedValue: 'Free Transfer / £800k',
    },
  ],
  contaminationWarnings: [
    'CONTAMINATION WARNING: Senior player Moody Veteran (Age 30, Professionalism 8/20) risks imparting poor training habits to young talents.',
  ],
};

interface RawProcessStatus {
  is_connected: boolean;
  pid?: number;
  module_base?: number;
  build_version?: string;
  invariants_valid?: boolean;
  active_manager_name?: string;
  active_club_id?: number;
  active_club_name?: string;
}

export interface LiveTacticSlot {
  slot_index?: number;
  position_code: string;
  pitch_x: number;
  pitch_y: number;
  assigned_player_id?: number | null;
  role_id: number;
  duty_id: number;
  mentality?: string;
}

const RAW_TO_ROLE_ID: Record<number, string> = {
  1: 'gk',
  2: 'sk',
  3: 'cd',
  4: 'bpd',
  5: 'cm',
  6: 'bbm',
  7: 'dlp_cm',
  8: 'mezzala',
  9: 'ap_cm',
  10: 'winger',
  11: 'inside_forward',
  12: 'af',
  13: 'target_forward',
  14: 'inverted_winger',
  15: 'pressing_forward',
  16: 'carrilero',
  17: 'bwm_cm',
  18: 'fb',
  19: 'wb',
  20: 'cwb',
  21: 'iwb',
};

const SIDE_DEF_ROLES = new Set(['fb', 'wb', 'nfb', 'cwb', 'iwb', 'ifb']);
const SIDE_WING_ROLES = new Set(['winger', 'inverted_winger', 'inside_forward', 'raumdeuter']);

export function resolveCanonicalRoleId(rawRoleId: number, position: string): string {
  const base = RAW_TO_ROLE_ID[rawRoleId] ?? 'cm';

  if (position === 'DM') {
    if (base === 'dlp_cm') return 'dlp_dm';
    if (base === 'bwm_cm') return 'bwm_dm';
    if (base === 'cm') return 'dm';
  }
  if (position === 'AMC') {
    if (base === 'ap_cm') return 'ap_amc';
    if (base === 'cm') return 'am_amc';
  }
  if ((position === 'DL' || position === 'WBR' || position === 'WBL') && SIDE_DEF_ROLES.has(base)) {
    return `${position.toLowerCase()}_${base}`;
  }
  if ((position === 'AML' || position === 'MR' || position === 'ML') && SIDE_WING_ROLES.has(base)) {
    return `${position.toLowerCase()}_${base}`;
  }
  return base;
}

const RAW_TO_DUTY: Record<number, Duty> = {
  0: 'Defend',
  1: 'Support',
  2: 'Attack',
  3: 'Stopper',
  4: 'Cover',
  5: 'Automatic',
};

export function mapLiveTacticSlot(s: LiveTacticSlot, index: number): TacticSlot {
  return {
    slotId: String(s.slot_index ?? index),
    position: s.position_code as Position,
    x: s.pitch_x,
    y: s.pitch_y,
    roleId: resolveCanonicalRoleId(s.role_id, s.position_code),
    duty: RAW_TO_DUTY[s.duty_id] ?? 'Support',
    assignedPlayerId: s.assigned_player_id ? `fm-uid-${s.assigned_player_id}` : undefined,
    customPIs: [],
  };
}

interface RawTacticResponse {
  club_id: number;
  club_name: string;
  formation_name: string;
  mentality?: string;
  slots: LiveTacticSlot[];
}

export interface RawRustPositionFamiliarity {
  position: string;
  rating: number;
  familiarity?: string;
}

export interface RawRustPlayerRecord {
  id: number;
  person_address?: number;
  full_name: string;
  legal_full_name?: string | null;
  club_id?: number;
  club_name?: string;
  division?: string;
  age: number;
  ca: number;
  pa: number;
  rpa: number;
  nationality?: string;
  nation_code?: string;
  is_eu_national?: boolean;
  condition?: number;
  sharpness?: number;
  wage_per_week?: number;
  display_value?: number;
  height_cm?: number;
  weight_kg?: number;
  contract_expires_year?: number;
  contract_expiry?: string | null;
  is_on_loan?: boolean;
  positions?: RawRustPositionFamiliarity[];
  left_foot?: number;
  right_foot?: number;
  personality?: string;
  attributes?: Record<string, number>;
}

function ratingToFamiliarity(rating: number): PositionalFamiliarity {
  if (rating >= 18) return 'Natural';
  if (rating >= 14) return 'Accomplished';
  if (rating >= 10) return 'Unconvincing';
  return 'Awkward';
}

export function mapRustPlayerRecordToPlayer(r: RawRustPlayerRecord): Player {
  const name = r.full_name && r.full_name.trim().length > 0 ? r.full_name.trim() : `Player ${r.id}`;
  const attrs = r.attributes ?? {};

  const mappedPositions = (r.positions ?? [])
    .map((p) => {
      const normalizedPos = (p.position === 'SW' ? 'DC' : p.position) as Position;
      const rating = p.rating ?? 10;
      const familiarity = (
        p.familiarity && ['Natural', 'Accomplished', 'Unconvincing', 'Awkward'].includes(p.familiarity)
          ? p.familiarity
          : ratingToFamiliarity(rating)
      ) as PositionalFamiliarity;
      return {
        position: normalizedPos,
        familiarity,
        rawScore: rating,
      };
    })
    .sort((a, b) => (b.rawScore ?? 0) - (a.rawScore ?? 0));

  const filteredPositions = mappedPositions.filter((p) => (p.rawScore ?? 0) >= 10);
  const positions =
    filteredPositions.length > 0
      ? filteredPositions
      : mappedPositions.length > 0
      ? [mappedPositions[0]]
      : [{ position: 'MC' as Position, familiarity: 'Natural' as PositionalFamiliarity, rawScore: 15 }];

  const normalizedName = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

  const club =
    r.club_name && r.club_name !== 'Active Club' && r.club_name !== 'Free Agent'
      ? r.club_name
      : r.club_name === 'Free Agent'
      ? 'Free Agent'
      : undefined;

  return {
    id: `fm-uid-${r.id}`,
    uid: r.id,
    name,
    legalFullName: r.legal_full_name || undefined,
    age: r.age || 24,
    club,
    division: r.division || undefined,
    nationality: r.nationality || undefined,
    nationCode: r.nation_code || undefined,
    ca: r.ca,
    pa: r.pa,
    rpa: Math.round(r.rpa || r.ca),
    condition: r.condition,
    fitness: r.sharpness,
    heightCm: r.height_cm || undefined,
    weightKg: r.weight_kg || undefined,
    displayValue: r.display_value || undefined,
    wagePerWeek: r.wage_per_week,
    contractExpiry:
      r.contract_expiry || (r.contract_expires_year ? String(r.contract_expires_year) : undefined),
    isOnLoan: Boolean(r.is_on_loan),
    leftFoot: r.left_foot,
    rightFoot: r.right_foot,
    memoryAddress: r.person_address ? `0x${r.person_address.toString(16)}` : undefined,
    positions,
    attributes: attrs,
    personality: {
      adaptability: attrs.adaptability ?? 12,
      ambition: attrs.ambition ?? 12,
      loyalty: attrs.loyalty ?? 12,
      pressure: attrs.pressure ?? 12,
      professionalism: attrs.professionalism ?? 12,
      sportsmanship: attrs.sportsmanship ?? 12,
      temperament: attrs.temperament ?? 12,
      controversy: attrs.controversy ?? 10,
    },
    hiddenPlaying: {
      consistency: attrs.consistency ?? 10,
      importantMatches: attrs.importantMatches ?? 10,
      injuryProneness: attrs.injuryProneness ?? 10,
      versatility: attrs.versatility ?? 10,
      dirtiness: attrs.dirtiness ?? 10,
    },
    importedIdentity: {
      uid: String(r.id),
      normalizedName,
      sourceRow: 0,
    },
  };
}

interface RawScoutQueryResult {
  total_database: number;
  total_filtered: number;
  offset: number;
  limit: number;
  players: RawRustPlayerRecord[];
  in_game_date: string;
}

interface RawSyncResult {
  in_game_date?: string;
  club_name?: string;
  manager_name?: string;
  total_world_players?: number;
  players?: RawRustPlayerRecord[];
}

function isTauriEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

const MOCK_EDITOR_NATIONS: EditorNationOption[] = [
  { nationPtr: 0x100001, name: 'France', code: 'FRA' },
  { nationPtr: 0x100002, name: 'Spain', code: 'ESP' },
  { nationPtr: 0x100003, name: 'England', code: 'ENG' },
  { nationPtr: 0x100004, name: 'Brazil', code: 'BRA' },
  { nationPtr: 0x100005, name: 'Germany', code: 'GER' },
  { nationPtr: 0x100006, name: 'Italy', code: 'ITA' },
  { nationPtr: 0x100007, name: 'Argentina', code: 'ARG' },
  { nationPtr: 0x100008, name: 'Gibraltar', code: 'GIB' },
];

const MOCK_EDITOR_CLUBS: EditorClubOption[] = [
  { clubPtr: 0x200001, clubId: 1001, name: 'Paris FC', shortName: 'PFC' },
  { clubPtr: 0x200002, clubId: 1002, name: 'Real Madrid', shortName: 'RMA' },
  { clubPtr: 0x200003, clubId: 1003, name: 'FC Barcelona', shortName: 'BAR' },
  { clubPtr: 0x200004, clubId: 1004, name: 'Arsenal', shortName: 'ARS' },
  { clubPtr: 0x200005, clubId: 1005, name: 'SL Benfica', shortName: 'SLB' },
];

const ALL_EDITOR_ATTRIBUTE_KEYS: readonly string[] = [
  // Goalkeeping
  'aerialReach', 'commandOfArea', 'communication', 'eccentricity', 'handling',
  'kicking', 'oneOnOnes', 'tendencyToPunch', 'reflexes', 'rushingOut', 'throwing',
  // Technical
  'corners', 'crossing', 'dribbling', 'finishing', 'firstTouch', 'freeKickTaking',
  'heading', 'longShots', 'longThrows', 'marking', 'passing', 'penaltyTaking',
  'tackling', 'technique',
  // Mental
  'aggression', 'anticipation', 'bravery', 'composure', 'concentration', 'decisions',
  'determination', 'flair', 'leadership', 'offTheBall', 'positioning', 'teamwork',
  'vision', 'workRate',
  // Physical
  'acceleration', 'agility', 'balance', 'jumpingReach', 'naturalFitness', 'pace',
  'stamina', 'strength',
  // Feet & Hidden Playing
  'leftFoot', 'rightFoot',
  'consistency', 'importantMatches', 'injuryProneness', 'versatility', 'dirtiness',
];

const ALL_EDITOR_PERSONALITY_KEYS: readonly string[] = [
  'adaptability', 'ambition', 'loyalty', 'pressure',
  'professionalism', 'sportsmanship', 'temperament', 'controversy',
];

const ALL_EDITOR_POSITION_KEYS: readonly string[] = [
  'GK', 'SW', 'DL', 'DC', 'DR', 'WBL', 'WBR',
  'DM', 'ML', 'MC', 'MR', 'AML', 'AMC', 'AMR', 'STC',
];

function cloneEditorState(state: LivePlayerEditorState): LivePlayerEditorState {
  return {
    ...state,
    attributes: { ...state.attributes },
    personality: { ...state.personality },
    positions: { ...state.positions },
    secondNationalities: state.secondNationalities.map((e) => ({ ...e })),
    hgnNations: state.hgnNations.map((e) => ({ ...e })),
    hgcClubs: state.hgcClubs.map((e) => ({ ...e })),
    capRelations: state.capRelations.map((e) => ({ ...e })),
  };
}

function buildMockEditorState(uid: number, hintPersonAddress?: number): LivePlayerEditorState {
  const allDemoPlayers = DEMO_SQUADS.flatMap((squad) =>
    squad.players.map((p) => ({ player: p, squadName: squad.name }))
  );
  const devMatch = MOCK_DEVELOPMENT_RECORDS.find((r) => r.uid === uid);
  const directMatch = allDemoPlayers.find((entry) => entry.player.uid === uid);
  const fallbackEntry =
    directMatch ??
    allDemoPlayers[Math.abs(uid) % Math.max(1, allDemoPlayers.length)];

  const basePlayer = fallbackEntry?.player;
  const fullName = devMatch?.name ?? basePlayer?.name ?? `Mock Player #${uid}`;
  const clubName =
    basePlayer?.club ??
    (devMatch ? 'Arsenal' : fallbackEntry?.squadName ?? 'Arsenal');
  const primaryPosition =
    devMatch?.position ??
    basePlayer?.positions?.[0]?.position ??
    'MC';
  const ca = devMatch?.ca ?? basePlayer?.ca ?? 142;
  const pa = devMatch?.pa ?? basePlayer?.pa ?? 168;

  const attributes: Record<string, number> = {};
  for (let i = 0; i < ALL_EDITOR_ATTRIBUTE_KEYS.length; i++) {
    const key = ALL_EDITOR_ATTRIBUTE_KEYS[i];
    const fromPlayer = basePlayer?.attributes?.[key];
    const fromHidden =
      key === 'consistency'
        ? devMatch?.competitiveHidden.consistency ?? basePlayer?.hiddenPlaying?.consistency
        : key === 'importantMatches'
        ? devMatch?.competitiveHidden.importantMatches ?? basePlayer?.hiddenPlaying?.importantMatches
        : key === 'injuryProneness'
        ? devMatch?.competitiveHidden.injuryProneness ?? basePlayer?.hiddenPlaying?.injuryProneness
        : key === 'versatility'
        ? basePlayer?.hiddenPlaying?.versatility
        : key === 'dirtiness'
        ? basePlayer?.hiddenPlaying?.dirtiness
        : undefined;
    attributes[key] =
      fromPlayer ?? fromHidden ?? (10 + ((uid + i) % 5));
  }
  if (basePlayer?.leftFoot !== undefined) attributes.leftFoot = basePlayer.leftFoot;
  if (basePlayer?.rightFoot !== undefined) attributes.rightFoot = basePlayer.rightFoot;
  if (attributes.rightFoot < 15) attributes.rightFoot = 18;

  const personality: Record<string, number> = {};
  for (let i = 0; i < ALL_EDITOR_PERSONALITY_KEYS.length; i++) {
    const key = ALL_EDITOR_PERSONALITY_KEYS[i];
    const fromDev =
      key === 'professionalism'
        ? devMatch?.personality.professionalism
        : key === 'ambition'
        ? devMatch?.personality.ambition
        : key === 'loyalty'
        ? devMatch?.personality.loyalty
        : key === 'pressure'
        ? devMatch?.personality.pressure
        : undefined;
    const fromPlayer = basePlayer?.personality?.[key as keyof NonNullable<Player['personality']>];
    personality[key] = fromDev ?? fromPlayer ?? (11 + ((uid + i) % 4));
  }

  const positions: Record<string, number> = {};
  for (const pos of ALL_EDITOR_POSITION_KEYS) {
    positions[pos] = 1;
  }
  for (const p of basePlayer?.positions ?? []) {
    positions[p.position] =
      p.rawScore ??
      (p.familiarity === 'Natural'
        ? 20
        : p.familiarity === 'Accomplished'
        ? 16
        : p.familiarity === 'Unconvincing'
        ? 12
        : 6);
  }
  if ((positions[primaryPosition] ?? 1) < 15) {
    positions[primaryPosition] = 20;
  }

  const primaryNation = MOCK_EDITOR_NATIONS[2]; // England
  const foreignCapNation = MOCK_EDITOR_NATIONS[0]; // France
  const hgcClub = MOCK_EDITOR_CLUBS[3]; // Arsenal

  const hgnNations: EditorRelationEntry[] = [
    {
      slotIndex: 0,
      relType: 2,
      targetPtr: primaryNation.nationPtr,
      targetName: primaryNation.name,
      flags: 0,
    },
  ];
  const hgcClubs: EditorRelationEntry[] = [
    {
      slotIndex: 1,
      relType: 4,
      targetPtr: hgcClub.clubPtr,
      targetName: hgcClub.name,
      flags: 0,
    },
  ];
  const capRelations: EditorRelationEntry[] = [
    {
      slotIndex: 2,
      relType: 6,
      targetPtr: foreignCapNation.nationPtr,
      targetName: foreignCapNation.name,
      flags: 0,
    },
  ];

  const personAddress = hintPersonAddress ?? (0x30000000 + (Math.abs(uid) % 0xffff) * 0x460);

  return {
    uid,
    personAddress,
    playerDataBase: personAddress + 0x180,
    fullName,
    clubName,
    primaryPosition,
    ca,
    pa,
    condition: basePlayer?.condition ?? 96,
    sharpness: basePlayer?.fitness ?? 92,
    jadedness: basePlayer?.jadedness ?? 0,
    attributes,
    personality,
    positions,
    primaryNationPtr: primaryNation.nationPtr,
    primaryNationName: primaryNation.name,
    secondNationalities: [],
    hgnNations,
    hgcClubs,
    capRelations,
    intCaps: basePlayer?.intCaps ?? 4,
    intGoals: basePlayer?.intGoals ?? 1,
    u21Caps: 7,
    u21Goals: 2,
    vec1Count: hgnNations.length + hgcClubs.length + capRelations.length,
    vec1Capacity: 12,
    hasUndo: false,
  };
}

export function createTauriDesktopApi(): FmDesktopAPI {
  const isTauri = isTauriEnvironment();
  const mockEditorStates = new Map<number, LivePlayerEditorState>();
  const mockUndoSnapshots = new Map<number, LivePlayerEditorState>();
  const mockTransferStates = new Map<number, LiveTransferState>();
  const mockTransferUndo = new Map<number, LiveTransferState>();

  const OUTFIELD_PLAYING_TIME_OPTIONS: PlayingTimeOption[] = [
    { code: 0x01, label: 'Star Player', category: 'outfield' },
    { code: 0x02, label: 'Important Player', category: 'outfield' },
    { code: 0x03, label: 'Regular Starter', category: 'outfield' },
    { code: 0x04, label: 'Squad Player', category: 'outfield' },
    { code: 0x07, label: 'Impact Sub', category: 'outfield' },
    { code: 0x0a, label: 'Fringe Player', category: 'outfield' },
    { code: 0x0b, label: 'Breakthrough Prospect', category: 'outfield' },
    { code: 0x0d, label: 'Future Prospect', category: 'outfield' },
    { code: 0x16, label: 'Emergency Backup', category: 'outfield' },
  ];

  const GK_PLAYING_TIME_OPTIONS: PlayingTimeOption[] = [
    { code: 0x01, label: 'Star Player', category: 'goalkeeper' },
    { code: 0x02, label: 'Important Player', category: 'goalkeeper' },
    { code: 0x0f, label: 'First-Choice Goalkeeper', category: 'goalkeeper' },
    { code: 0x14, label: 'Cup Goalkeeper', category: 'goalkeeper' },
    { code: 0x15, label: 'Backup Goalkeeper', category: 'goalkeeper' },
    { code: 0x10, label: 'Emergency Backup Goalkeeper', category: 'goalkeeper' },
    { code: 0x0a, label: 'Fringe Player', category: 'goalkeeper' },
    { code: 0x0b, label: 'Breakthrough Prospect', category: 'goalkeeper' },
    { code: 0x0d, label: 'Future Prospect', category: 'goalkeeper' },
  ];

  const DEFAULT_LOAN_END_OPTIONS: LoanEndDateOption[] = [
    {
      id: 'winter_window',
      label: 'Next Transfer Window (30 Jan 2031)',
      dayOfYear: 30,
      year: 2031,
      isoDate: '2031-01-30',
      displayDate: '30 Jan 2031',
    },
    {
      id: 'end_of_season',
      label: 'End of Season (30 Jun 2031)',
      dayOfYear: 181,
      year: 2031,
      isoDate: '2031-06-30',
      displayDate: '30 Jun 2031',
    },
  ];

  function cloneTransferState(s: LiveTransferState): LiveTransferState {
    return {
      ...s,
      loanEndOptions: s.loanEndOptions.map((o) => ({ ...o })),
      playingTimeOptions: s.playingTimeOptions.map((o) => ({ ...o })),
    };
  }

  function getOrSeedMockTransferState(uid: number, hintPersonAddress?: number): LiveTransferState {
    const existing = mockTransferStates.get(uid);
    if (existing) {
      return existing;
    }
    const editor = getOrSeedMockEditorState(uid, hintPersonAddress);
    const matchedClub =
      MOCK_EDITOR_CLUBS.find((c) => c.name.toLowerCase() === editor.clubName.toLowerCase()) ??
      MOCK_EDITOR_CLUBS[3];
    const isGoalkeeper = editor.primaryPosition === 'GK';
    const seeded: LiveTransferState = {
      uid: editor.uid,
      personAddress: editor.personAddress,
      playerDataBase: editor.playerDataBase,
      fullName: editor.fullName,
      primaryPosition: editor.primaryPosition,
      isGoalkeeper,
      currentClubPtr: matchedClub.clubPtr,
      currentClubId: matchedClub.clubPtr & 0xffff,
      currentClubName: matchedClub.name,
      currentTeamPtr: matchedClub.clubPtr + 0x100000,
      currentWagePerWeek: 150000,
      contractExpiry: '2032-06-30',
      isOnLoan: false,
      loanClubPtr: null,
      loanClubName: null,
      loanEndDate: null,
      loanPlayingMonthlyFee: null,
      loanUnusedMonthlyFee: null,
      loanAgreedPlayingTime: null,
      inGameDate: '24 Aug 2030',
      inGameIsoDate: '2030-08-24',
      loanEndOptions: DEFAULT_LOAN_END_OPTIONS.map((o) => ({ ...o })),
      playingTimeOptions: (isGoalkeeper ? GK_PLAYING_TIME_OPTIONS : OUTFIELD_PLAYING_TIME_OPTIONS).map((o) => ({
        ...o,
      })),
      hasTransferUndo: false,
    };
    mockTransferStates.set(uid, seeded);
    return seeded;
  }

  function getOrSeedMockEditorState(uid: number, hintPersonAddress?: number): LivePlayerEditorState {
    let state = mockEditorStates.get(uid);
    if (!state) {
      state = buildMockEditorState(uid, hintPersonAddress);
      mockEditorStates.set(uid, state);
    }
    return state;
  }

  return {
    platform: typeof navigator !== 'undefined' ? navigator.platform : 'win32',
    isDesktop: isTauri,
    appVersion: '2.0.0-tauri',

    async checkFmStatus() {
      if (!isTauri) {
        return {
          running: false,
          version: 'Browser Mock Mode',
          managerName: 'Demo Manager',
          clubName: 'London Red',
        };
      }
      try {
        const res = await invoke<RawProcessStatus>('cmd_check_fm_status');
        return {
          running: Boolean(res?.is_connected),
          version: res?.build_version ?? 'FM24',
          pid: res?.pid,
          managerName: res?.active_manager_name,
          clubName: res?.active_club_name,
        };
      } catch (err: unknown) {
        console.warn('Failed to invoke cmd_check_fm_status:', err);
        return { running: false };
      }
    },

    async syncLiveSquad(_options) {
      if (!isTauri) {
        return {
          success: true,
          players: DEMO_SQUADS[0].players,
          count: DEMO_SQUADS[0].players.length,
          clubName: DEMO_SQUADS[0].name,
          managerName: 'Demo Manager',
        };
      }
      try {
        const playersRaw = await invoke<RawRustPlayerRecord[]>('cmd_sync_live_squad', { clubId: undefined });
        const players = (playersRaw ?? []).map(mapRustPlayerRecordToPlayer);
        const clubName = players.find((p) => p.club && p.club !== 'Free Agent')?.club;
        return {
          success: true,
          players,
          count: players.length,
          clubName,
        };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          success: false,
          error: message,
        };
      }
    },

    async syncLiveTactic() {
      if (!isTauri) {
        return {
          success: true,
          slots: [],
          mentality: 'balanced',
        };
      }
      try {
        const res = await invoke<RawTacticResponse>('cmd_sync_live_tactic');
        const slots: TacticSlot[] = (res?.slots ?? []).map(mapLiveTacticSlot);
        return {
          success: true,
          slots,
          mentality: res?.mentality ?? 'balanced',
        };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          success: false,
          error: message,
        };
      }
    },

    async scoutGlobalTargets(_query) {
      return [];
    },

    async getAllDatabasePlayers(query?: DatabaseQueryOptions): Promise<DatabaseQueryResult> {
      if (!isTauri) {
        const all = DEMO_SQUADS[0].players;
        return {
          total: all.length,
          totalDatabase: all.length,
          totalFiltered: all.length,
          offset: query?.offset ?? 0,
          limit: query?.limit ?? 50,
          players: all.slice(query?.offset ?? 0, (query?.offset ?? 0) + (query?.limit ?? 50)),
          inGameDate: 'Mock Calendar Date',
        };
      }
      try {
        const res = await invoke<RawScoutQueryResult>('cmd_query_scout_players', { query });
        const players = (res?.players ?? []).map(mapRustPlayerRecordToPlayer);
        return {
          total: res?.total_filtered ?? 0,
          totalDatabase: res?.total_database ?? 0,
          totalFiltered: res?.total_filtered ?? 0,
          offset: res?.offset ?? 0,
          limit: res?.limit ?? 50,
          players,
          inGameDate: res?.in_game_date ?? 'dataUndefine',
        };
      } catch (err: unknown) {
        console.warn('Failed to invoke cmd_query_scout_players:', err);
        return {
          total: 0,
          totalDatabase: 0,
          totalFiltered: 0,
          offset: 0,
          limit: 50,
          players: [],
          inGameDate: 'Disconnected',
        };
      }
    },

    async startStreamingSync(_options?: { clubName?: string }): Promise<LiveSyncResult> {
      if (!isTauri) {
        return {
          success: true,
          inGameDate: '15 Aug 2026',
          clubName: 'London Red',
          managerName: 'Demo Manager',
          totalWorldPlayers: 61542,
          players: DEMO_SQUADS[0].players,
        };
      }
      try {
        const res = await invoke<RawSyncResult>('cmd_start_database_sync', { forceReload: true });
        const players = res?.players ? res.players.map(mapRustPlayerRecordToPlayer) : undefined;
        return {
          success: true,
          inGameDate: res?.in_game_date,
          clubName: res?.club_name,
          managerName: res?.manager_name,
          totalWorldPlayers: res?.total_world_players,
          count: players?.length,
          players,
          syncedAt: new Date().toISOString(),
        };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          success: false,
          error: message,
        };
      }
    },

    onSyncProgress(callback: (p: SyncProgress) => void) {
      if (!isTauri) {
        return () => {};
      }
      let unlistenFn: UnlistenFn | undefined;
      listen<SyncProgress>('fm://sync-progress', (event) => {
        callback(event.payload);
      }).then((fn) => {
        unlistenFn = fn;
      }).catch((err: unknown) => {
        console.warn('Failed to listen to fm://sync-progress:', err);
      });

      return () => {
        if (unlistenFn) unlistenFn();
      };
    },

    async listScoutClubs(excludeUserClub = true): Promise<ClubSummary[]> {
      if (!isTauri) {
        return MOCK_SCOUT_CLUBS;
      }
      try {
        const res = await invoke<ClubSummary[]>('cmd_list_scout_clubs', { excludeUserClub });
        return res ?? [];
      } catch (err: unknown) {
        console.warn('Failed to invoke cmd_list_scout_clubs:', err);
        return [];
      }
    },

    async getNextMatchIntel(options?: MatchIntelQueryOptions): Promise<OpponentExploits> {
      if (!isTauri) {
        const selectedClub = options?.opponentClubId
          ? MOCK_SCOUT_CLUBS.find((c) => c.clubId === options.opponentClubId)
          : undefined;
        return {
          ...MOCK_OPPONENT_EXPLOITS,
          clubId: selectedClub?.clubId ?? MOCK_OPPONENT_EXPLOITS.clubId,
          clubName: selectedClub?.clubName ?? MOCK_OPPONENT_EXPLOITS.clubName,
          formationName: options?.opponentFormation || MOCK_OPPONENT_EXPLOITS.formationName,
        };
      }
      try {
        const res = await invoke<OpponentExploits>('cmd_get_next_match_intel', {
          opponentClubId: options?.opponentClubId ?? null,
          opponentFormation: options?.opponentFormation ?? null,
        });
        return res ?? {
          clubId: 0,
          clubName: 'Select Opponent Club',
          formationName: 'Choose an opponent club & formation',
          dangerRating: 0,
          top3Weaknesses: [],
          oppositionInstructions: [],
          tacticalTweak: {
            isOverhaulRecommended: false,
            currentTacticWinProb: 0.5,
            tweakTacticWinProb: 0.5,
            recommendedTeamInstructions: [],
          },
        };
      } catch (err: unknown) {
        console.warn('Failed to invoke cmd_get_next_match_intel:', err);
        return {
          clubId: 0,
          clubName: 'Select Opponent Club',
          formationName: 'Choose an opponent club & formation',
          dangerRating: 0,
          top3Weaknesses: [],
          oppositionInstructions: [],
          tacticalTweak: {
            isOverhaulRecommended: false,
            currentTacticWinProb: 0.5,
            tweakTacticWinProb: 0.5,
            recommendedTeamInstructions: [],
          },
        };
      }
    },

    async getSquadDevelopmentRadar(clubId?: number): Promise<PlayerDevelopmentRecord[]> {
      if (!isTauri) {
        return MOCK_DEVELOPMENT_RECORDS;
      }
      try {
        const res = await invoke<PlayerDevelopmentRecord[]>('cmd_get_squad_development_radar', {
          clubId: clubId ?? null,
        });
        return res ?? [];
      } catch (err: unknown) {
        console.warn('Failed to invoke cmd_get_squad_development_radar:', err);
        return [];
      }
    },

    async getMentoringBlueprint(clubId?: number): Promise<MentoringBlueprint> {
      if (!isTauri) {
        return MOCK_MENTORING_BLUEPRINT;
      }
      try {
        const res = await invoke<MentoringBlueprint>('cmd_get_mentoring_blueprint', {
          clubId: clubId ?? null,
        });
        return res ?? {
          squadState: 'no_data',
          groups: [],
          transferRecommendations: [],
          contaminationWarnings: [],
        };
      } catch (err: unknown) {
        console.warn('Failed to invoke cmd_get_mentoring_blueprint:', err);
        return {
          squadState: 'no_data',
          groups: [],
          transferRecommendations: [],
          contaminationWarnings: [],
        };
      }
    },

    async getPlayerEditorState(uid: number, hintPersonAddress?: number): Promise<LivePlayerEditorState> {
      if (!isTauri) {
        return cloneEditorState(getOrSeedMockEditorState(uid, hintPersonAddress));
      }
      return invoke<LivePlayerEditorState>('cmd_get_player_editor_state', {
        uid,
        hintPersonAddress: hintPersonAddress ?? null,
      });
    },

    async applyPlayerEditorPatch(payload: PlayerEditorPatchPayload): Promise<PlayerEditorPatchResult> {
      if (!isTauri) {
        const current = getOrSeedMockEditorState(payload.uid, payload.hintPersonAddress);
        const undoSnapshot = cloneEditorState(current);
        mockUndoSnapshots.set(payload.uid, undoSnapshot);

        const next = cloneEditorState(current);
        let patchedFieldsCount = 0;

        if (payload.ca !== undefined) {
          next.ca = payload.ca;
          patchedFieldsCount += 1;
        }
        if (payload.pa !== undefined) {
          next.pa = payload.pa;
          patchedFieldsCount += 1;
        }
        if (payload.condition !== undefined) {
          next.condition = payload.condition;
          patchedFieldsCount += 1;
        }
        if (payload.sharpness !== undefined) {
          next.sharpness = payload.sharpness;
          patchedFieldsCount += 1;
        }
        if (payload.jadedness !== undefined) {
          next.jadedness = payload.jadedness;
          patchedFieldsCount += 1;
        }
        if (payload.attributesPatch) {
          for (const [k, v] of Object.entries(payload.attributesPatch)) {
            next.attributes[k] = v;
            patchedFieldsCount += 1;
          }
        }
        if (payload.personalityPatch) {
          for (const [k, v] of Object.entries(payload.personalityPatch)) {
            next.personality[k] = v;
            patchedFieldsCount += 1;
          }
        }
        if (payload.positionsPatch) {
          for (const [k, v] of Object.entries(payload.positionsPatch)) {
            next.positions[k] = v;
            patchedFieldsCount += 1;
          }
        }
        if (payload.intCaps !== undefined) {
          next.intCaps = payload.intCaps;
          patchedFieldsCount += 1;
        }
        if (payload.intGoals !== undefined) {
          next.intGoals = payload.intGoals;
          patchedFieldsCount += 1;
        }
        if (payload.u21Caps !== undefined) {
          next.u21Caps = payload.u21Caps;
          patchedFieldsCount += 1;
        }
        if (payload.u21Goals !== undefined) {
          next.u21Goals = payload.u21Goals;
          patchedFieldsCount += 1;
        }
        if (payload.primaryNationPtr !== undefined) {
          const nation = MOCK_EDITOR_NATIONS.find((n) => n.nationPtr === payload.primaryNationPtr);
          next.primaryNationPtr = payload.primaryNationPtr;
          next.primaryNationName = nation?.name ?? `Nation 0x${payload.primaryNationPtr.toString(16)}`;
          patchedFieldsCount += 1;
        }

        let slotCursor = 0;
        if (payload.secondNationPtrs !== undefined) {
          next.secondNationalities = payload.secondNationPtrs.map((ptr) => {
            const nation = MOCK_EDITOR_NATIONS.find((n) => n.nationPtr === ptr);
            return {
              slotIndex: slotCursor++,
              relType: 1,
              targetPtr: ptr,
              targetName: nation?.name ?? `Nation 0x${ptr.toString(16)}`,
              flags: 0,
            };
          });
          patchedFieldsCount += 1;
        } else {
          slotCursor += next.secondNationalities.length;
        }

        if (payload.hgnNationPtrs !== undefined) {
          next.hgnNations = payload.hgnNationPtrs.map((ptr) => {
            const nation = MOCK_EDITOR_NATIONS.find((n) => n.nationPtr === ptr);
            return {
              slotIndex: slotCursor++,
              relType: 2,
              targetPtr: ptr,
              targetName: nation?.name ?? `Nation 0x${ptr.toString(16)}`,
              flags: 0,
            };
          });
          patchedFieldsCount += 1;
        } else {
          slotCursor += next.hgnNations.length;
        }

        if (payload.hgcClubPtrs !== undefined) {
          next.hgcClubs = payload.hgcClubPtrs.map((ptr) => {
            const club = MOCK_EDITOR_CLUBS.find((c) => c.clubPtr === ptr);
            return {
              slotIndex: slotCursor++,
              relType: 4,
              targetPtr: ptr,
              targetName: club?.name ?? `Club 0x${ptr.toString(16)}`,
              flags: 0,
            };
          });
          patchedFieldsCount += 1;
        } else {
          slotCursor += next.hgcClubs.length;
        }

        if (payload.clearForeignCapRelations) {
          next.capRelations = next.capRelations.filter((entry) => entry.targetPtr === next.primaryNationPtr);
          patchedFieldsCount += 1;
        }

        next.vec1Count =
          next.secondNationalities.length +
          next.hgnNations.length +
          next.hgcClubs.length +
          next.capRelations.length;
        next.hasUndo = true;

        mockEditorStates.set(payload.uid, next);
        return {
          success: true,
          patchedFieldsCount,
          message: `Mock patched ${patchedFieldsCount} field(s) for ${next.fullName}`,
          state: cloneEditorState(next),
        };
      }
      return invoke<PlayerEditorPatchResult>('cmd_apply_player_editor_patch', { payload });
    },

    async revertPlayerEditorPatch(uid: number): Promise<PlayerEditorPatchResult> {
      if (!isTauri) {
        const snapshot = mockUndoSnapshots.get(uid);
        if (!snapshot) {
          const existing = mockEditorStates.get(uid);
          return {
            success: false,
            patchedFieldsCount: 0,
            message: 'No undo snapshot available',
            state: existing ? cloneEditorState(existing) : null,
          };
        }
        const restored = cloneEditorState(snapshot);
        restored.hasUndo = false;
        mockUndoSnapshots.delete(uid);
        mockEditorStates.set(uid, restored);
        return {
          success: true,
          patchedFieldsCount: 1,
          message: `Reverted mock editor changes for ${restored.fullName}`,
          state: cloneEditorState(restored),
        };
      }
      return invoke<PlayerEditorPatchResult>('cmd_revert_player_editor_patch', { uid });
    },

    async listEditorNations(): Promise<EditorNationOption[]> {
      if (!isTauri) {
        return MOCK_EDITOR_NATIONS.map((n) => ({ ...n }));
      }
      return invoke<EditorNationOption[]>('cmd_list_editor_nations');
    },

    async listEditorClubs(): Promise<EditorClubOption[]> {
      if (!isTauri) {
        return MOCK_EDITOR_CLUBS.map((c) => ({ ...c }));
      }
      return invoke<EditorClubOption[]>('cmd_list_editor_clubs');
    },

    async getPlayerTransferState(uid: number, hintPersonAddress?: number): Promise<LiveTransferState> {
      if (!isTauri) {
        return cloneTransferState(getOrSeedMockTransferState(uid, hintPersonAddress));
      }
      return invoke<LiveTransferState>('cmd_get_player_transfer_state', {
        uid,
        hintPersonAddress: hintPersonAddress ?? null,
      });
    },

    async executePermanentTransfer(payload: PermanentTransferPayload): Promise<TransferActionResult> {
      if (!isTauri) {
        const current = getOrSeedMockTransferState(payload.uid, payload.hintPersonAddress);
        if (current.isOnLoan) {
          return {
            success: false,
            action: 'permanent_transfer',
            message: 'Player is currently on loan. End the active loan before executing a permanent transfer.',
            state: cloneTransferState(current),
          };
        }
        if (payload.transferFee < 0 || !Number.isFinite(payload.transferFee)) {
          return {
            success: false,
            action: 'permanent_transfer',
            message: 'Transfer fee must be a non-negative integer.',
            state: cloneTransferState(current),
          };
        }
        if (payload.destinationClubPtr === current.currentClubPtr) {
          return {
            success: false,
            action: 'permanent_transfer',
            message: 'Destination club must be different from current club.',
            state: cloneTransferState(current),
          };
        }
        const destClub = MOCK_EDITOR_CLUBS.find((c) => c.clubPtr === payload.destinationClubPtr);
        if (!destClub) {
          return {
            success: false,
            action: 'permanent_transfer',
            message: 'Destination club not found.',
            state: cloneTransferState(current),
          };
        }

        mockTransferUndo.set(payload.uid, cloneTransferState(current));
        const next: LiveTransferState = {
          ...cloneTransferState(current),
          currentClubPtr: destClub.clubPtr,
          currentClubId: destClub.clubPtr & 0xffff,
          currentClubName: destClub.name,
          hasTransferUndo: true,
        };
        mockTransferStates.set(payload.uid, next);
        const editorState = mockEditorStates.get(payload.uid);
        if (editorState) {
          editorState.clubName = destClub.name;
        }
        return {
          success: true,
          action: 'permanent_transfer',
          message: `Transferred ${next.fullName} to ${destClub.name} for ${Math.round(payload.transferFee).toLocaleString()}.`,
          state: cloneTransferState(next),
        };
      }
      return invoke<TransferActionResult>('cmd_execute_permanent_transfer', { payload });
    },

    async executeLoanTransfer(payload: LoanTransferPayload): Promise<TransferActionResult> {
      if (!isTauri) {
        const current = getOrSeedMockTransferState(payload.uid, payload.hintPersonAddress);
        if (current.isOnLoan) {
          return {
            success: false,
            action: 'loan_transfer',
            message: 'Player is already on loan. End the active loan first.',
            state: cloneTransferState(current),
          };
        }
        if (current.inGameDate === 'dataUndefine' || current.loanEndOptions.length === 0) {
          return {
            success: false,
            action: 'loan_transfer',
            message: 'Live in-game calendar date is unavailable (dataUndefine). Loan execution is blocked.',
            state: cloneTransferState(current),
          };
        }
        if (payload.destinationClubPtr === current.currentClubPtr) {
          return {
            success: false,
            action: 'loan_transfer',
            message: 'Loan destination club must be different from current club.',
            state: cloneTransferState(current),
          };
        }
        if (payload.playingMonthlyFee < 0 || payload.unusedMonthlyFee < 0) {
          return {
            success: false,
            action: 'loan_transfer',
            message: 'Monthly fees must be non-negative.',
            state: cloneTransferState(current),
          };
        }
        const validPlayingTime = current.playingTimeOptions.some((o) => o.code === payload.agreedPlayingTime);
        if (!validPlayingTime) {
          return {
            success: false,
            action: 'loan_transfer',
            message: 'Invalid agreed playing time option.',
            state: cloneTransferState(current),
          };
        }
        const endOpt = current.loanEndOptions.find((o) => o.id === payload.loanEndOption);
        if (!endOpt) {
          return {
            success: false,
            action: 'loan_transfer',
            message: 'Invalid loan end date option.',
            state: cloneTransferState(current),
          };
        }
        const destClub = MOCK_EDITOR_CLUBS.find((c) => c.clubPtr === payload.destinationClubPtr);
        if (!destClub) {
          return {
            success: false,
            action: 'loan_transfer',
            message: 'Loan destination club not found.',
            state: cloneTransferState(current),
          };
        }

        mockTransferUndo.set(payload.uid, cloneTransferState(current));
        const next: LiveTransferState = {
          ...cloneTransferState(current),
          isOnLoan: true,
          loanClubPtr: destClub.clubPtr,
          loanClubName: destClub.name,
          loanEndDate: endOpt.displayDate,
          loanPlayingMonthlyFee: Math.round(payload.playingMonthlyFee),
          loanUnusedMonthlyFee: Math.round(payload.unusedMonthlyFee),
          loanAgreedPlayingTime: payload.agreedPlayingTime,
          hasTransferUndo: true,
        };
        mockTransferStates.set(payload.uid, next);
        return {
          success: true,
          action: 'loan_transfer',
          message: `Loaned ${next.fullName} to ${destClub.name} until ${endOpt.displayDate}.`,
          state: cloneTransferState(next),
        };
      }
      return invoke<TransferActionResult>('cmd_execute_loan_transfer', { payload });
    },

    async terminatePlayerLoan(uid: number, hintPersonAddress?: number): Promise<TransferActionResult> {
      if (!isTauri) {
        const current = getOrSeedMockTransferState(uid, hintPersonAddress);
        if (!current.isOnLoan) {
          return {
            success: false,
            action: 'terminate_loan',
            message: 'Player is not currently on loan.',
            state: cloneTransferState(current),
          };
        }
        mockTransferUndo.set(uid, cloneTransferState(current));
        const next: LiveTransferState = {
          ...cloneTransferState(current),
          isOnLoan: false,
          loanClubPtr: null,
          loanClubName: null,
          loanEndDate: null,
          loanPlayingMonthlyFee: null,
          loanUnusedMonthlyFee: null,
          loanAgreedPlayingTime: null,
          hasTransferUndo: true,
        };
        mockTransferStates.set(uid, next);
        return {
          success: true,
          action: 'terminate_loan',
          message: `Ended active loan for ${next.fullName}.`,
          state: cloneTransferState(next),
        };
      }
      return invoke<TransferActionResult>('cmd_terminate_player_loan', {
        uid,
        hintPersonAddress: hintPersonAddress ?? null,
      });
    },

    async revertPlayerTransfer(uid: number): Promise<TransferActionResult> {
      if (!isTauri) {
        const prev = mockTransferUndo.get(uid);
        if (!prev) {
          const current = getOrSeedMockTransferState(uid);
          return {
            success: false,
            action: 'revert_transfer',
            message: 'No transfer or loan action to undo.',
            state: cloneTransferState(current),
          };
        }
        mockTransferUndo.delete(uid);
        const restored: LiveTransferState = {
          ...cloneTransferState(prev),
          hasTransferUndo: false,
        };
        mockTransferStates.set(uid, restored);
        const editorState = mockEditorStates.get(uid);
        if (editorState) {
          editorState.clubName = restored.currentClubName;
        }
        return {
          success: true,
          action: 'revert_transfer',
          message: `Reverted last transfer/loan for ${restored.fullName}.`,
          state: cloneTransferState(restored),
        };
      }
      return invoke<TransferActionResult>('cmd_revert_player_transfer', { uid });
    },
  };
}

let cachedDesktopApi: FmDesktopAPI | null = null;

export function getDesktopApi(): FmDesktopAPI {
  if (!cachedDesktopApi) {
    cachedDesktopApi = createTauriDesktopApi();
  }
  return cachedDesktopApi;
}

if (typeof window !== 'undefined' && !window.desktopAPI) {
  window.desktopAPI = getDesktopApi();
}
