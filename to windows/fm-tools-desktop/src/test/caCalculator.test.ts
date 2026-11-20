import { describe, it, expect } from 'vitest';
import {
  calculateCaFromAttributes,
  distributeAttributesForTargetCa,
  FREE_CA_ATTRIBUTES,
} from '../engine/caCalculator';

function makeOutfieldAttrs(val = 10): Record<string, number> {
  return {
    corners: val,
    crossing: val,
    dribbling: val,
    finishing: val,
    firstTouch: val,
    freeKickTaking: val,
    freeKicks: val,
    heading: val,
    longShots: val,
    longThrows: val,
    marking: val,
    passing: val,
    penaltyTaking: val,
    tackling: val,
    technique: val,
    aggression: val,
    anticipation: val,
    bravery: val,
    composure: val,
    concentration: val,
    decisions: val,
    determination: val,
    flair: val,
    leadership: val,
    offTheBall: val,
    positioning: val,
    teamwork: val,
    vision: val,
    workRate: val,
    acceleration: val,
    agility: val,
    balance: val,
    jumpingReach: val,
    naturalFitness: val,
    pace: val,
    stamina: val,
    strength: val,
    leftFoot: 12,
    rightFoot: 20,
    // GK attrs low
    aerialReach: 2,
    commandOfArea: 2,
    communication: 2,
    eccentricity: 2,
    handling: 2,
    kicking: 2,
    oneOnOnes: 2,
    tendencyToPunch: 2,
    punching: 2,
    reflexes: 2,
    rushingOut: 2,
    throwing: 2,
    // Hidden
    consistency: 12,
    importantMatches: 12,
    injuryProneness: 8,
    versatility: 12,
    dirtiness: 8,
    professionalism: 14,
  };
}

describe('Bidirectional CA <-> Attribute Calculator', () => {
  it('distributes CA 70 -> 80 accurately across relevant attributes for MC, STC, DC, and GK', () => {
    for (const pos of ['MC', 'STC', 'DC', 'GK'] as const) {
      const base = makeOutfieldAttrs(10);
      if (pos === 'GK') {
        for (const k of [
          'aerialReach',
          'commandOfArea',
          'communication',
          'eccentricity',
          'handling',
          'kicking',
          'oneOnOnes',
          'tendencyToPunch',
          'punching',
          'reflexes',
          'rushingOut',
          'throwing',
        ]) {
          base[k] = 10;
        }
      }
      const res = distributeAttributesForTargetCa(70, 80, base, pos);

      expect(Math.abs(res.achievedCa - 80)).toBeLessThanOrEqual(1);
      expect(res.changes.length).toBeGreaterThanOrEqual(5);

      for (const ch of res.changes) {
        expect(ch.newVal).toBeGreaterThanOrEqual(1);
        expect(ch.newVal).toBeLessThanOrEqual(20);
        expect(ch.delta).toBeGreaterThan(0);
        expect(FREE_CA_ATTRIBUTES.has(ch.key)).toBe(false);
      }

      if (pos === 'GK') {
        expect(res.updatedAttributes.finishing).toBe(10);
        expect(res.updatedAttributes.reflexes).toBeGreaterThan(10);
      } else {
        expect(res.updatedAttributes.handling).toBe(2);
        expect(res.updatedAttributes.reflexes).toBe(2);
      }

      const roundtrip = calculateCaFromAttributes(70, base, res.updatedAttributes, pos);
      expect(roundtrip.calculatedCa).toBe(res.achievedCa);
    }
  });

  it('distributes CA 140 -> 125 downgrade within [1..20] bounds', () => {
    const base = makeOutfieldAttrs(14);
    const res = distributeAttributesForTargetCa(140, 125, base, 'STC');

    expect(Math.abs(res.achievedCa - 125)).toBeLessThanOrEqual(1);
    expect(res.changes.length).toBeGreaterThanOrEqual(5);
    for (const ch of res.changes) {
      expect(ch.delta).toBeLessThan(0);
      expect(ch.newVal).toBeGreaterThanOrEqual(1);
    }
  });

  it('recalculates higher CA when playing attributes increase and leaves CA unchanged for free/hidden stats', () => {
    const base = makeOutfieldAttrs(10);

    const editedFreeOnly = {
      ...base,
      determination: 20,
      flair: 20,
      naturalFitness: 20,
      professionalism: 20,
      consistency: 20,
    };
    const freeRes = calculateCaFromAttributes(100, base, editedFreeOnly, 'STC');
    expect(freeRes.caDelta).toBe(0);
    expect(freeRes.calculatedCa).toBe(100);

    const editedKeyStats = {
      ...base,
      finishing: 16,
      pace: 16,
      acceleration: 16,
      offTheBall: 16,
      composure: 15,
    };
    const keyRes = calculateCaFromAttributes(100, base, editedKeyStats, 'STC');
    expect(keyRes.caDelta).toBeGreaterThan(0);
    expect(keyRes.calculatedCa).toBeGreaterThan(100);
    expect(keyRes.attributeCostBreakdown.length).toBe(5);
  });

  it('returns zero changes when target CA equals base CA', () => {
    const base = makeOutfieldAttrs(11);
    const res = distributeAttributesForTargetCa(95, 95, base, 'MC');
    expect(res.changes).toEqual([]);
    expect(res.achievedCa).toBe(95);
    expect(res.unspentCaDelta).toBe(0);
  });
});
