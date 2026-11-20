import { describe, it, expect } from 'vitest';
import { getDesktopApi } from '../bridge/tauriDesktopApi';

describe('Assistant Desktop API Bridge', () => {
  const api = getDesktopApi();

  it('getNextMatchIntel returns structured opponent exploits', async () => {
    const intel = await api.getNextMatchIntel();
    expect(intel).toBeDefined();
    expect(intel.clubName).toBeDefined();
    expect(intel.formationName).toBeDefined();
    expect(intel.dangerRating).toBeGreaterThanOrEqual(1);
    expect(intel.dangerRating).toBeLessThanOrEqual(100);
    expect(Array.isArray(intel.top3Weaknesses)).toBe(true);
    expect(intel.top3Weaknesses.length).toBeLessThanOrEqual(3);
    expect(Array.isArray(intel.oppositionInstructions)).toBe(true);
    expect(intel.tacticalTweak).toBeDefined();
    expect(typeof intel.tacticalTweak.isOverhaulRecommended).toBe('boolean');
  });

  it('getSquadDevelopmentRadar returns exact hidden attributes and RPA', async () => {
    const records = await api.getSquadDevelopmentRadar();
    expect(Array.isArray(records)).toBe(true);
    expect(records.length).toBeGreaterThan(0);

    const first = records[0];
    expect(first.uid).toBeDefined();
    expect(first.name).toBeDefined();
    expect(first.ca).toBeGreaterThan(0);
    expect(first.pa).toBeGreaterThanOrEqual(first.ca);
    expect(first.rpa).toBeGreaterThanOrEqual(first.ca);
    expect(first.headroom).toBe(first.pa - first.ca);

    // Exact integer personality metrics
    expect(first.personality.professionalism).toBeGreaterThanOrEqual(1);
    expect(first.personality.professionalism).toBeLessThanOrEqual(20);
    expect(first.personality.ambition).toBeGreaterThanOrEqual(1);
    expect(first.personality.ambition).toBeLessThanOrEqual(20);

    // Exact integer competitive metrics
    expect(first.competitiveHidden.consistency).toBeGreaterThanOrEqual(1);
    expect(first.competitiveHidden.consistency).toBeLessThanOrEqual(20);
    expect(first.competitiveHidden.injuryProneness).toBeGreaterThanOrEqual(1);
    expect(first.competitiveHidden.injuryProneness).toBeLessThanOrEqual(20);
  });

  it('getMentoringBlueprint returns dynamic groups and contamination warnings', async () => {
    const blueprint = await api.getMentoringBlueprint();
    expect(blueprint).toBeDefined();
    expect(['mentors_available', 'mentor_deficit']).toContain(blueprint.squadState);
    expect(Array.isArray(blueprint.groups)).toBe(true);
    expect(Array.isArray(blueprint.contaminationWarnings)).toBe(true);
    expect(Array.isArray(blueprint.transferRecommendations)).toBe(true);

    if (blueprint.groups.length > 0) {
      const g = blueprint.groups[0];
      expect(g.mentorName).toBeDefined();
      expect(g.mentorProfessionalism).toBeGreaterThanOrEqual(15);
      expect(g.menteeNames.length).toBeGreaterThanOrEqual(1);
      expect(g.menteeNames.length).toBeLessThanOrEqual(3);
    }
  });
});
