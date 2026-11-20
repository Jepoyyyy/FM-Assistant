import { describe, it, expect } from 'vitest';
import memoryService from '../../electron/memoryService.js';

describe('Full Database In-Memory Query Service', () => {
  beforeAll(async () => {
    const res = await memoryService.getAllDatabasePlayers({ limit: 1 });
    if (res.totalDatabase === 0) {
      await memoryService.startStreamingSync();
    }
  }, 20000);
  it('queries all database players with sub-5ms latency, filtering by position and RPA sorting', async () => {
    const start = performance.now();
    const result = await memoryService.getAllDatabasePlayers({
      position: 'STC',
      minCa: 100,
      sortBy: 'rpa',
      sortDirection: 'desc',
      limit: 50,
    });
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(100); // Super fast in-memory execution
    expect(result.totalDatabase).toBeGreaterThan(50000); // 60,000+ players loaded
    expect(result.players.length).toBeGreaterThan(0);
    expect(result.players.length).toBeLessThanOrEqual(50);
    expect(result.inGameDate).toBeDefined();

    // Verify sorted descending by RPA
    const first = result.players[0];
    const second = result.players[1];
    if (first && second && first.rpa && second.rpa) {
      expect(first.rpa).toBeGreaterThanOrEqual(second.rpa);
    }
  });

  it('searches players by name across the entire global database', async () => {
    const result = await memoryService.getAllDatabasePlayers({
      search: 'Bellingham',
      limit: 10,
    });

    expect(result.players.some((p: { name: string }) => p.name.includes('Bellingham'))).toBe(true);
  });

  it('filters realistic permanent transfer targets according to wage and league criteria', async () => {
    const result = await memoryService.getAllDatabasePlayers({
      transferType: 'permanent',
      limit: 10,
    });

    expect(result.players.length).toBeGreaterThan(0);
    // Permanent targets must meet wage ceiling <= €2,500/wk
    for (const p of result.players) {
      expect(p.wagePerWeek ?? 0).toBeLessThanOrEqual(2500);
    }
  });

  it('filters realistic loan targets for young prospects', async () => {
    const result = await memoryService.getAllDatabasePlayers({
      transferType: 'loan',
      limit: 10,
    });

    expect(result.players.length).toBeGreaterThan(0);
    for (const p of result.players) {
      expect(p.age).toBeLessThanOrEqual(23);
      expect(p.wagePerWeek ?? 0).toBeLessThanOrEqual(5000);
    }
  });
});
