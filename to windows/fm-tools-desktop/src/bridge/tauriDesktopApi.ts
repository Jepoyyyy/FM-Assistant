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
  OpponentExploits,
  PlayerDevelopmentRecord,
  MentoringBlueprint,
} from '../types';
import { DEMO_SQUADS } from '../data/demoSquads';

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

export function mapLiveTacticSlot(s: LiveTacticSlot, index: number): TacticSlot {
  return {
    slotId: String(s.slot_index ?? index),
    position: s.position_code as Position,
    x: s.pitch_x,
    y: s.pitch_y,
    roleId: String(s.role_id),
    duty: s.duty_id === 1 ? 'Defend' : s.duty_id === 2 ? 'Support' : 'Attack',
    assignedPlayerId: s.assigned_player_id ? String(s.assigned_player_id) : undefined,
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

interface RawScoutQueryResult {
  total_database: number;
  total_filtered: number;
  offset: number;
  limit: number;
  players: Player[];
  in_game_date: string;
}

interface RawSyncResult {
  in_game_date?: string;
  club_name?: string;
  manager_name?: string;
  total_world_players?: number;
  players?: Player[];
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
        const players = await invoke<Player[]>('cmd_sync_live_squad', { clubId: undefined });
        return {
          success: true,
          players,
          count: players.length,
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
          mentality: 'Balanced',
        };
      }
      try {
        const res = await invoke<RawTacticResponse>('cmd_sync_live_tactic');
        const slots: TacticSlot[] = (res?.slots ?? []).map(mapLiveTacticSlot);
        return {
          success: true,
          slots,
          mentality: res?.mentality ?? 'Balanced',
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
        return {
          total: res?.total_filtered ?? 0,
          totalDatabase: res?.total_database ?? 0,
          totalFiltered: res?.total_filtered ?? 0,
          offset: res?.offset ?? 0,
          limit: res?.limit ?? 50,
          players: res?.players ?? [],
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
        return {
          success: true,
          inGameDate: res?.in_game_date,
          clubName: res?.club_name,
          managerName: res?.manager_name,
          totalWorldPlayers: res?.total_world_players,
          count: res?.players?.length,
          players: res?.players,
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

    async getNextMatchIntel(): Promise<OpponentExploits> {
      if (!isTauri) {
        return MOCK_OPPONENT_EXPLOITS;
      }
      try {
        const res = await invoke<OpponentExploits>('cmd_get_next_match_intel');
        return res ?? {
          clubId: 0,
          clubName: 'No Opponent Data',
          formationName: 'Awaiting Match / Disconnected',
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
          clubName: 'No Opponent Data',
          formationName: 'Awaiting Match / Disconnected',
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
