import { describe, it, expect } from 'vitest';
import {
  computePlayerRpa,
  convertScoreToStars,
  projectAttributes,
  evaluateAllPositionSuitability,
  evaluateTransferWillingness,
} from '../engine/projection';
import { Player } from '../types';

describe('Projection Engine and Star Rating System', () => {
  const mockPlayer: Player = {
    id: 'p-gauna',
    name: 'Nicolas Gauna',
    age: 19,
    ca: 124,
    pa: 172,
    positions: [
      { position: 'STC', familiarity: 'Natural', rawScore: 20 },
      { position: 'AML', familiarity: 'Accomplished', rawScore: 17 },
      { position: 'AMC', familiarity: 'Unconvincing', rawScore: 14 },
    ],
    personality: {
      ambition: 16,
      professionalism: 17,
      loyalty: 12,
      pressure: 14,
      sportsmanship: 14,
      temperament: 12,
      controversy: 4,
      adaptability: 13,
    },
    hiddenPlaying: {
      consistency: 15,
      importantMatches: 14,
      injuryProneness: 5,
      versatility: 12,
      dirtiness: 6,
    },
    attributes: {
      finishing: 13,
      firstTouch: 12,
      dribbling: 13,
      technique: 12,
      heading: 11,
      passing: 11,
      longShots: 10,
      composure: 12,
      offTheBall: 13,
      anticipation: 12,
      decisions: 11,
      workRate: 13,
      determination: 16,
      acceleration: 14,
      pace: 14,
      agility: 13,
      balance: 12,
      stamina: 13,
      strength: 11,
      jumpingReach: 10,
      naturalFitness: 15,
      tackling: 5,
      marking: 4,
    },
  };

  it('computes Realistic Potential Ability (RPA) correctly for Nicolas Gauna', () => {
    const rpa = computePlayerRpa(mockPlayer);
    // Headroom: 172 - 124 = 48
    // High ambition (16) and professionalism (17) at age 19 yields ~158
    expect(rpa).toBe(158);
  });

  it('converts scores to a 1-5 star rating scale (20% per star)', () => {
    // 90% = 4.5 stars (4 full + 1 half)
    const star90 = convertScoreToStars(90);
    expect(star90.stars).toBe('★★★★½ (90%)');
    expect(star90.fullStars).toBe(4);
    expect(star90.hasHalf).toBe(true);

    // 80% = 4.0 stars (4 full + 0 half)
    const star80 = convertScoreToStars(80);
    expect(star80.stars).toBe('★★★★☆ (80%)');
    expect(star80.fullStars).toBe(4);
    expect(star80.hasHalf).toBe(false);

    // 72% = 3.5 stars (3 full + 1 half)
    const star72 = convertScoreToStars(72);
    expect(star72.stars).toBe('★★★½☆ (72%)');
    expect(star72.fullStars).toBe(3);
    expect(star72.hasHalf).toBe(true);
  });

  it('projects attributes with static immutability and position-weighted growth', () => {
    const projectedRpa = projectAttributes(mockPlayer, 'RPA');

    // Natural Fitness and Determination are static: must not change
    expect(projectedRpa.naturalFitness.current).toBe(15);
    expect(projectedRpa.naturalFitness.projected).toBe(15);
    expect(projectedRpa.naturalFitness.delta).toBe('=');
    expect(projectedRpa.naturalFitness.isStatic).toBe(true);

    expect(projectedRpa.determination.current).toBe(16);
    expect(projectedRpa.determination.projected).toBe(16);
    expect(projectedRpa.determination.delta).toBe('=');
    expect(projectedRpa.determination.isStatic).toBe(true);

    // Key STC attributes (Finishing, Pace, Composure) must grow significantly
    expect(projectedRpa.finishing.projected).toBeGreaterThan(projectedRpa.finishing.current);
    expect(projectedRpa.pace.projected).toBeGreaterThan(projectedRpa.pace.current);
  });

  it('evaluates cross-position attribute fit and flags unmastered recommendations with REC label', () => {
    const roles = evaluateAllPositionSuitability(mockPlayer, 'RPA');

    // Should include DC recommendation with high attribute match (e.g. Ball Playing Defender)
    const dcRec = roles.find((r) => r.position === 'DC');
    expect(dcRec).toBeDefined();
    expect(dcRec?.isRecommended).toBe(true);
    expect(dcRec?.suitabilityPct).toBeGreaterThanOrEqual(80);

    // Primary natural role should be STC (Advanced Forward)
    const stcRole = roles.find((r) => r.position === 'STC');
    expect(stcRole).toBeDefined();
    expect(stcRole?.isNatural).toBe(true);
  });

  describe('Transfer Willingness 3-Parameter Engine', () => {
    it('fails Filter 1 when player World Reputation exceeds club reputation', () => {
      const elitePlayer: Player = {
        ...mockPlayer,
        worldReputation: 9500,
      };
      const res = evaluateTransferWillingness(elitePlayer, 3500, 2000);
      expect(res.status).toBe('unlikely');
      expect(res.filter1Passed).toBe(false);
    });

    it('fails Filter 2 when non-EU player is under 18 years old (FIFA Art 19)', () => {
      const nonEuYouth: Player = {
        ...mockPlayer,
        nationality: 'Brazil (BRA)',
        age: 17,
        worldReputation: 2500,
      };
      const res = evaluateTransferWillingness(nonEuYouth, 3500, 2000);
      expect(res.status).toBe('blocked_u18');
      expect(res.filter1Passed).toBe(true);
      expect(res.filter2Passed).toBe(false);
      expect(res.reason).toMatch(/FIFA U-18/i);
    });

    it('evaluates Filter 3 league weight when player is in an elite division', () => {
      const eplPlayer: Player = {
        ...mockPlayer,
        nationality: 'Gibraltar (GIB)',
        age: 19,
        club: 'Man City',
        division: 'English Premier Division',
        worldReputation: 3200,
      };
      const res = evaluateTransferWillingness(eplPlayer, 3500, 2000);
      expect(res.status).toBe('doubtful');
      expect(res.filter1Passed).toBe(true);
      expect(res.filter2Passed).toBe(true);
      expect(res.filter3Passed).toBe(false);
    });

    it('passes all 3 filters for a domestic/EU player within club reputation', () => {
      const target: Player = {
        ...mockPlayer,
        nationality: 'Gibraltar (GIB)',
        age: 19,
        club: 'Lynx FC',
        division: 'Gibraltar Football League',
        worldReputation: 2200,
      };
      const res = evaluateTransferWillingness(target, 3500, 2000);
      expect(res.status === 'interested' || res.status === 'extremely_interested').toBe(true);
      expect(res.filter1Passed).toBe(true);
      expect(res.filter2Passed).toBe(true);
      expect(res.filter3Passed).toBe(true);
    });
  });
});
