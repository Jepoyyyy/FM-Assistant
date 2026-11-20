import { describe, it, expect } from 'vitest';
import {
  getDesktopApi,
  mapLiveTacticSlot,
  mapRustPlayerRecordToPlayer,
  resolveCanonicalRoleId,
  LiveTacticSlot,
  RawRustPlayerRecord,
} from '../bridge/tauriDesktopApi';
import { getRoleById } from '../engine/roles';

describe('Tauri Desktop API Bridge', () => {
  it('exposes expected DesktopAPI methods', () => {
    const api = getDesktopApi();
    expect(typeof api.checkFmStatus).toBe('function');
    expect(typeof api.syncLiveSquad).toBe('function');
    expect(typeof api.syncLiveTactic).toBe('function');
    expect(typeof api.getAllDatabasePlayers).toBe('function');
    expect(typeof api.startStreamingSync).toBe('function');
    expect(typeof api.onSyncProgress).toBe('function');
  });

  it('provides safe fallback in browser environment', async () => {
    const api = getDesktopApi();
    const status = await api.checkFmStatus();
    expect(status).toBeDefined();
    expect(typeof status.running).toBe('boolean');
  });

  it('correctly maps Raw LiveTacticSlot to frontend TacticSlot', () => {
    const rawSlot1: LiveTacticSlot = {
      slot_index: 0,
      position_code: 'GK',
      pitch_x: 50,
      pitch_y: 88,
      assigned_player_id: 12345,
      role_id: 1,
      duty_id: 0,
      mentality: 'balanced',
    };
    const mapped1 = mapLiveTacticSlot(rawSlot1, 0);
    expect(mapped1.slotId).toBe('0');
    expect(mapped1.position).toBe('GK');
    expect(mapped1.x).toBe(50);
    expect(mapped1.y).toBe(88);
    expect(mapped1.roleId).toBe('gk');
    expect(mapped1.duty).toBe('Defend');
    expect(mapped1.assignedPlayerId).toBe('fm-uid-12345');
    expect(mapped1.customPIs).toEqual([]);

    const rawSlot2: LiveTacticSlot = {
      slot_index: 9,
      position_code: 'STC',
      pitch_x: 50,
      pitch_y: 14,
      assigned_player_id: null,
      role_id: 14,
      duty_id: 2,
      mentality: 'attacking',
    };
    const mapped2 = mapLiveTacticSlot(rawSlot2, 9);
    expect(mapped2.slotId).toBe('9');
    expect(mapped2.position).toBe('STC');
    expect(mapped2.x).toBe(50);
    expect(mapped2.y).toBe(14);
    expect(mapped2.roleId).toBe('inverted_winger');
    expect(mapped2.duty).toBe('Attack');
    expect(mapped2.assignedPlayerId).toBeUndefined();

    // Duty 1 -> Support, Role 8 -> mezzala
    const rawSlot3: LiveTacticSlot = {
      position_code: 'MC',
      pitch_x: 40,
      pitch_y: 44,
      role_id: 8,
      duty_id: 1,
    };
    const mapped3 = mapLiveTacticSlot(rawSlot3, 4);
    expect(mapped3.slotId).toBe('4');
    expect(mapped3.position).toBe('MC');
    expect(mapped3.roleId).toBe('mezzala');
    expect(mapped3.duty).toBe('Support');
  });

  it('resolves all raw role IDs 1..21 and position variants to canonical RoleDefinitions', () => {
    for (let rawId = 1; rawId <= 21; rawId++) {
      const roleId = resolveCanonicalRoleId(rawId, 'MC');
      expect(getRoleById(roleId)).toBeDefined();
    }
    expect(getRoleById(resolveCanonicalRoleId(7, 'DM'))?.id).toBe('dlp_dm');
    expect(getRoleById(resolveCanonicalRoleId(17, 'DM'))?.id).toBe('bwm_dm');
    expect(getRoleById(resolveCanonicalRoleId(5, 'DM'))?.id).toBe('dm');
    expect(getRoleById(resolveCanonicalRoleId(9, 'AMC'))?.id).toBe('ap_amc');
    expect(getRoleById(resolveCanonicalRoleId(5, 'AMC'))?.id).toBe('am_amc');
    expect(getRoleById(resolveCanonicalRoleId(18, 'DL'))?.id).toBe('dl_fb');
    expect(getRoleById(resolveCanonicalRoleId(14, 'AML'))?.id).toBe('aml_inverted_winger');
  });

  it('correctly maps Rust snake_case PlayerRecord to canonical frontend Player', () => {
    const raw: RawRustPlayerRecord = {
      id: 19273276,
      person_address: 0x45678900,
      full_name: 'Éder Militão',
      legal_full_name: 'Éder Gabriel Militão',
      club_id: 1736,
      club_name: 'Real Madrid',
      division: 'LaLiga',
      age: 28,
      ca: 170,
      pa: 178,
      rpa: 175.4,
      nationality: 'Brazil',
      nation_code: 'BRA',
      condition: 99,
      sharpness: 95,
      wage_per_week: 240000,
      display_value: 75000000,
      height_cm: 186,
      weight_kg: 79,
      contract_expires_year: 2028,
      contract_expiry: '2028-06-30',
      is_on_loan: false,
      positions: [
        { position: 'GK', rating: 1, familiarity: 'Awkward' },
        { position: 'DR', rating: 16, familiarity: 'Accomplished' },
        { position: 'DC', rating: 20, familiarity: 'Natural' },
      ],
      left_foot: 11,
      right_foot: 20,
      personality: 'Model Professional',
      attributes: {
        pace: 17,
        tackling: 17,
        ambition: 16,
        professionalism: 18,
        adaptability: 14,
        loyalty: 15,
        pressure: 17,
        sportsmanship: 15,
        temperament: 16,
        controversy: 4,
        consistency: 16,
        importantMatches: 17,
        injuryProneness: 7,
        versatility: 14,
        dirtiness: 8,
      },
    };

    const player = mapRustPlayerRecordToPlayer(raw);
    expect(player.id).toBe('fm-uid-19273276');
    expect(player.uid).toBe(19273276);
    expect(player.name).toBe('Éder Militão');
    expect(player.name.toLowerCase()).toBe('éder militão');
    expect(player.club).toBe('Real Madrid');
    expect(player.division).toBe('LaLiga');
    expect(player.nationality).toBe('Brazil');
    expect(player.fitness).toBe(95);
    expect(player.wagePerWeek).toBe(240000);
    expect(player.leftFoot).toBe(11);
    expect(player.rightFoot).toBe(20);
    expect(player.positions[0].position).toBe('DC');
    expect(player.positions[0].familiarity).toBe('Natural');
    expect(player.positions.some((p) => p.position === 'GK')).toBe(false);
    expect(player.personality?.professionalism).toBe(18);
    expect(player.personality?.ambition).toBe(16);
    expect(player.hiddenPlaying?.importantMatches).toBe(17);
  });
});
