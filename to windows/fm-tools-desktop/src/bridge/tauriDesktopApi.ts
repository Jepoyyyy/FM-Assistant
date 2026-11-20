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

export function createTauriDesktopApi(): FmDesktopAPI {
  const isTauri = isTauriEnvironment();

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
          inGameDate: res?.in_game_date ?? 'Live Date',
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
