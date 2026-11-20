import { describe, it, expect } from 'vitest';
import {
  LineSpacingAssessment,
  TacticalBlindSpot,
  TacticalReinforcement,
  AdaptiveSuggestion,
  FormationVulnerabilityAnalysis,
  TacticalMatchupV2,
  VULNERABILITY_THRESHOLDS,
} from '../engine/v2/types';
import {
  calculateLineSpacing,
  detectFormationBlindSpots,
  detectFormationReinforcements,
  generateAdaptiveSuggestions,
  analyzeFormationVulnerabilities,
} from '../engine/v2/formationVulnerabilities';
import { derive4PhaseShape } from '../engine/v2/phaseShape';
import { TacticSlot, DEFAULT_TEAM_INSTRUCTIONS } from '../types';

describe('Task 1: Formation Vulnerability Domain Contracts', () => {
  it('validates structure of LineSpacingAssessment', () => {
    const spacing: LineSpacingAssessment = {
      defToMidGap: 24,
      midToAttGap: 28,
      lateralBalance: 12,
      status: 'optimal',
      riskScore: 25,
      description: 'Jarak antarlini kompak dan terjaga.',
    };
    expect(spacing.status).toBe('optimal');
    expect(spacing.riskScore).toBeLessThan(50);
  });

  it('validates structure of TacticalBlindSpot with Wilson confidence bounds', () => {
    const blindSpot: TacticalBlindSpot = {
      id: 'bs-flank-left',
      category: 'interline_disconnection',
      zone: 'left_flank',
      title: 'Koridor Sayap Kiri Terbuka',
      description: 'Bek sayap kiri naik terlalu tinggi tanpa perlindungan gelandang bertahan.',
      affectedSlots: ['slot-dl'],
      severity: 'critical',
      exploitProbability: 64.5,
      confidenceInterval: [58.2, 70.4],
      triggerCondition: 'Lawan mengalirkan bola cepat ke sayap saat transisi positif',
    };
    expect(blindSpot.severity).toBe('critical');
    expect(blindSpot.confidenceInterval[0]).toBeLessThan(blindSpot.exploitProbability);
  });

  it('validates structure of TacticalReinforcement', () => {
    const reinforcement: TacticalReinforcement = {
      id: 'rf-central-pivot',
      zone: 'deep_central',
      title: 'Double Pivot Solid',
      description: 'Dua gelandang bertahan menyaring bola dan memproteksi bek tengah.',
      keySlots: ['slot-dm1', 'slot-dm2'],
      strengthRating: 88,
    };
    expect(reinforcement.strengthRating).toBeGreaterThanOrEqual(80);
    expect(reinforcement.keySlots.length).toBe(2);
  });

  it('validates AdaptiveSuggestion contract with impact prediction and tweak payload', () => {
    const suggestion: AdaptiveSuggestion = {
      id: 'adj-drop-fb',
      targetBlindSpotId: 'bs-flank-left',
      title: 'Ubah Role DL Menjadi Inverted Full-Back (Defend)',
      actionSummary: 'Tahan bek sayap kiri membentuk 3 bek sejajar saat menyerang',
      category: 'role_duty_tweak',
      predictedImpact: {
        riskReduction: -28,
        xgConcededDelta: -0.22,
        transitionStabilityBoost: 18,
        tradeOffDescription: 'Mengurangi ancaman crossing dari sayap kiri tim kita.',
      },
      applyTweak: {
        slotTweaks: [{ slotId: 'slot-dl', roleId: 'ifb', duty: 'Defend' }],
      },
    };
    expect(suggestion.predictedImpact.riskReduction).toBeLessThan(0);
    expect(suggestion.applyTweak.slotTweaks?.[0].roleId).toBe('ifb');
  });

  it('validates FormationVulnerabilityAnalysis in TacticalMatchupV2', () => {
    const analysis: FormationVulnerabilityAnalysis = {
      lineSpacing: {
        defToMidGap: 22,
        midToAttGap: 24,
        lateralBalance: 10,
        status: 'optimal',
        riskScore: 20,
        description: 'Struktur padu.',
      },
      blindSpots: [],
      reinforcements: [],
      adaptiveSuggestions: [],
      overallVulnerabilityScore: 22,
    };

    const matchup: Partial<TacticalMatchupV2> = {
      overallScore: 70,
      vulnerabilities: analysis,
    };

    expect(matchup.vulnerabilities?.overallVulnerabilityScore).toBe(22);
  });

  it('exports VULNERABILITY_THRESHOLDS with verified boundary constants', () => {
    expect(VULNERABILITY_THRESHOLDS.optimalLineGapMax).toBe(28);
    expect(VULNERABILITY_THRESHOLDS.criticalLineGapMin).toBe(37);
  });
});

describe('Task 2: Formation Vulnerabilities Engine', () => {
  const balancedSlots: TacticSlot[] = [
    { slotId: 'gk', position: 'GK', roleId: 'sk', duty: 'Support', x: 50, y: 88, customPIs: [] },
    { slotId: 'dr', position: 'DR', roleId: 'ifb', duty: 'Defend', x: 85, y: 72, customPIs: [] },
    { slotId: 'dc1', position: 'DC', roleId: 'bpd', duty: 'Defend', x: 62, y: 75, customPIs: [] },
    { slotId: 'dc2', position: 'DC', roleId: 'cd', duty: 'Defend', x: 38, y: 75, customPIs: [] },
    { slotId: 'dl', position: 'DL', roleId: 'fb', duty: 'Support', x: 15, y: 72, customPIs: [] },
    { slotId: 'dm', position: 'DM', roleId: 'anchor', duty: 'Defend', x: 50, y: 58, customPIs: [] },
    { slotId: 'mc1', position: 'MC', roleId: 'bbm', duty: 'Support', x: 62, y: 44, customPIs: [] },
    { slotId: 'mc2', position: 'MC', roleId: 'ap', duty: 'Support', x: 38, y: 44, customPIs: [] },
    { slotId: 'amr', position: 'AMR', roleId: 'w', duty: 'Attack', x: 85, y: 25, customPIs: [] },
    { slotId: 'aml', position: 'AML', roleId: 'inside_forward', duty: 'Attack', x: 15, y: 25, customPIs: [] },
    { slotId: 'st', position: 'STC', roleId: 'af', duty: 'Attack', x: 50, y: 15, customPIs: [] },
  ];

  const disconnectedSlots: TacticSlot[] = [
    { slotId: 'gk', position: 'GK', roleId: 'gk', duty: 'Defend', x: 50, y: 90, customPIs: [] },
    { slotId: 'dr', position: 'DR', roleId: 'wb', duty: 'Attack', x: 85, y: 72, customPIs: [] },
    { slotId: 'dc1', position: 'DC', roleId: 'cd', duty: 'Defend', x: 62, y: 75, customPIs: [] },
    { slotId: 'dc2', position: 'DC', roleId: 'cd', duty: 'Defend', x: 38, y: 75, customPIs: [] },
    { slotId: 'dl', position: 'DL', roleId: 'wb', duty: 'Attack', x: 15, y: 72, customPIs: [] },
    { slotId: 'mc1', position: 'MC', roleId: 'cm', duty: 'Attack', x: 62, y: 44, customPIs: [] },
    { slotId: 'mc2', position: 'MC', roleId: 'cm', duty: 'Attack', x: 38, y: 44, customPIs: [] },
    { slotId: 'amr', position: 'AMR', roleId: 'w', duty: 'Attack', x: 85, y: 25, customPIs: [] },
    { slotId: 'aml', position: 'AML', roleId: 'w', duty: 'Attack', x: 15, y: 25, customPIs: [] },
    { slotId: 'st1', position: 'STC', roleId: 'af', duty: 'Attack', x: 60, y: 15, customPIs: [] },
    { slotId: 'st2', position: 'STC', roleId: 'af', duty: 'Attack', x: 40, y: 15, customPIs: [] },
  ];

  it('evaluates optimal line spacing for balanced 4-3-3', () => {
    const shape = derive4PhaseShape(balancedSlots, DEFAULT_TEAM_INSTRUCTIONS);
    const spacing = calculateLineSpacing(shape, DEFAULT_TEAM_INSTRUCTIONS);

    expect(spacing.status).toBe('optimal');
    expect(spacing.defToMidGap).toBeLessThanOrEqual(VULNERABILITY_THRESHOLDS.optimalLineGapMax);
    expect(spacing.riskScore).toBeLessThan(40);
  });

  it('detects stretched or disconnected line spacing for aggressive 4-2-4', () => {
    const instructions = { ...DEFAULT_TEAM_INSTRUCTIONS, defensiveLine: 'higher' as const };
    const shape = derive4PhaseShape(disconnectedSlots, instructions);
    const spacing = calculateLineSpacing(shape, instructions);

    expect(spacing.status).not.toBe('optimal');
    expect(spacing.riskScore).toBeGreaterThanOrEqual(50);
  });

  it('detects flank exposure and behind high line blind spots', () => {
    const instructions = { ...DEFAULT_TEAM_INSTRUCTIONS, defensiveLine: 'higher' as const };
    const shape = derive4PhaseShape(disconnectedSlots, instructions);
    const blindSpots = detectFormationBlindSpots(disconnectedSlots, instructions, shape);

    const flankSpot = blindSpots.find(b => b.zone === 'left_flank' || b.zone === 'right_flank');
    const highLineSpot = blindSpots.find(b => b.zone === 'behind_high_line');

    expect(flankSpot).toBeDefined();
    expect(highLineSpot).toBeDefined();
    expect(flankSpot?.exploitProbability).toBeGreaterThan(40);
  });

  it('identifies reinforcements for balanced structure with anchor and IFB', () => {
    const shape = derive4PhaseShape(balancedSlots, DEFAULT_TEAM_INSTRUCTIONS);
    const reinforcements = detectFormationReinforcements(balancedSlots, shape);

    expect(reinforcements.length).toBeGreaterThan(0);
    const hasCentralOrRest = reinforcements.some(r => r.zone === 'deep_central' || r.strengthRating >= 70);
    expect(hasCentralOrRest).toBe(true);
  });

  it('generates actionable adaptive suggestions with risk reduction delta', () => {
    const instructions = { ...DEFAULT_TEAM_INSTRUCTIONS, defensiveLine: 'higher' as const };
    const shape = derive4PhaseShape(disconnectedSlots, instructions);
    const blindSpots = detectFormationBlindSpots(disconnectedSlots, instructions, shape);
    const suggestions = generateAdaptiveSuggestions(blindSpots, disconnectedSlots, instructions);

    expect(suggestions.length).toBeGreaterThan(0);
    const first = suggestions[0];
    expect(first.predictedImpact.riskReduction).toBeLessThan(0);
    expect(first.applyTweak).toBeDefined();
  });

  it('assembles complete FormationVulnerabilityAnalysis via analyzeFormationVulnerabilities', () => {
    const shape = derive4PhaseShape(balancedSlots, DEFAULT_TEAM_INSTRUCTIONS);
    const analysis = analyzeFormationVulnerabilities(balancedSlots, DEFAULT_TEAM_INSTRUCTIONS, shape);

    expect(analysis.lineSpacing).toBeDefined();
    expect(Array.isArray(analysis.blindSpots)).toBe(true);
    expect(Array.isArray(analysis.reinforcements)).toBe(true);
    expect(Array.isArray(analysis.adaptiveSuggestions)).toBe(true);
    expect(analysis.overallVulnerabilityScore).toBeGreaterThanOrEqual(0);
    expect(analysis.overallVulnerabilityScore).toBeLessThanOrEqual(100);
  });
});
