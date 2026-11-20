import { describe, it, expect } from 'vitest';
import { getDesktopApi, mapLiveTacticSlot, LiveTacticSlot } from '../bridge/tauriDesktopApi';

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
      pitch_y: 10,
      assigned_player_id: 12345,
      role_id: 1,
      duty_id: 1,
      mentality: 'Balanced',
    };
    const mapped1 = mapLiveTacticSlot(rawSlot1, 0);
    expect(mapped1.slotId).toBe('0');
    expect(mapped1.position).toBe('GK');
    expect(mapped1.x).toBe(50);
    expect(mapped1.y).toBe(10);
    expect(mapped1.roleId).toBe('1');
    expect(mapped1.duty).toBe('Defend');
    expect(mapped1.assignedPlayerId).toBe('12345');
    expect(mapped1.customPIs).toEqual([]);

    const rawSlot2: LiveTacticSlot = {
      slot_index: 9,
      position_code: 'STC',
      pitch_x: 50,
      pitch_y: 85,
      assigned_player_id: null,
      role_id: 14,
      duty_id: 3,
      mentality: 'Attacking',
    };
    const mapped2 = mapLiveTacticSlot(rawSlot2, 9);
    expect(mapped2.slotId).toBe('9');
    expect(mapped2.position).toBe('STC');
    expect(mapped2.x).toBe(50);
    expect(mapped2.y).toBe(85);
    expect(mapped2.roleId).toBe('14');
    expect(mapped2.duty).toBe('Attack');
    expect(mapped2.assignedPlayerId).toBeUndefined();

    // Duty 2 -> Support
    const rawSlot3: LiveTacticSlot = {
      position_code: 'MC',
      pitch_x: 40,
      pitch_y: 50,
      role_id: 8,
      duty_id: 2,
    };
    const mapped3 = mapLiveTacticSlot(rawSlot3, 4);
    expect(mapped3.slotId).toBe('4');
    expect(mapped3.position).toBe('MC');
    expect(mapped3.duty).toBe('Support');
  });
});
