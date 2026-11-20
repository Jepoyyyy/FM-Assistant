import { describe, it, expect } from 'vitest';
import {
  TacticImplementationPreview,
} from '../engine/v2/types';
import { analyzeTacticImplementation } from '../engine/v2/tacticImplementation';
import { TacticSlot, DEFAULT_TEAM_INSTRUCTIONS } from '../types';

describe('Tactic Implementation Preview Engine', () => {
  const sample433Slots: TacticSlot[] = [
    { slotId: 'gk', position: 'GK', roleId: 'sk', duty: 'Support', x: 50, y: 88, customPIs: [] },
    { slotId: 'dr', position: 'DR', roleId: 'ifb', duty: 'Defend', x: 85, y: 72, customPIs: [] },
    { slotId: 'dc1', position: 'DC', roleId: 'bpd', duty: 'Defend', x: 62, y: 75, customPIs: [] },
    { slotId: 'dc2', position: 'DC', roleId: 'cd', duty: 'Defend', x: 38, y: 75, customPIs: [] },
    { slotId: 'dl', position: 'DL', roleId: 'wb', duty: 'Attack', x: 15, y: 72, customPIs: [] },
    { slotId: 'dm', position: 'DM', roleId: 'dlp_dm', duty: 'Defend', x: 50, y: 58, customPIs: [] },
    { slotId: 'mc1', position: 'MC', roleId: 'mezzala', duty: 'Attack', x: 62, y: 44, customPIs: [] },
    { slotId: 'mc2', position: 'MC', roleId: 'bbm', duty: 'Support', x: 38, y: 44, customPIs: [] },
    { slotId: 'amr', position: 'AMR', roleId: 'w', duty: 'Support', x: 85, y: 25, customPIs: [] },
    { slotId: 'aml', position: 'AML', roleId: 'inside_forward', duty: 'Attack', x: 15, y: 25, customPIs: [] },
    { slotId: 'st', position: 'STC', roleId: 'af', duty: 'Attack', x: 50, y: 15, customPIs: [] },
  ];

  it('validates contract structure of TacticImplementationPreview', () => {
    const preview: Partial<TacticImplementationPreview> = {
      formationName: '4-3-3 DM Wide',
      inPossessionShape: '3-2-5',
      outOfPossessionShape: '4-4-2',
      movementVectors: [],
      attackScheme: {
        buildUpOrigin: 'Sirkulasi dari Belakang via BPD & IFB',
        primaryCorridor: 'left_flank',
        flankFocusPercentages: { left: 45, central: 30, right: 25 },
        progressionMethod: 'Distribusi progresif lini tengah',
        chanceCreationBlueprint: 'Overload sayap kiri dengan overlap WB dan IF cut inside',
        directnessLevel: 'short_patient',
      },
      defensiveScheme: {
        blockType: 'mid_block',
        shapeLabel: '4-4-2 Mid-Block',
        firstPressingLine: 'Striker dan gelandang serang membatasi opsi umpan CB lawan',
        midfieldScreening: 'Double pivot mengamankan ruang antarlini',
        restDefenceStructure: '3+2 Rest Defence',
        defensiveWidth: 'compact',
      },
      keyPositions: [],
      summaryNarrative: 'Formasi dinamis bertransformasi menjadi 3-2-5 saat menguasai bola.',
    };

    expect(preview.inPossessionShape).toBe('3-2-5');
    expect(preview.attackScheme?.primaryCorridor).toBe('left_flank');
    expect(preview.defensiveScheme?.blockType).toBe('mid_block');
  });

  it('autonomously analyzes in-possession and out-of-possession shapes for 4-3-3', () => {
    const preview = analyzeTacticImplementation(sample433Slots, DEFAULT_TEAM_INSTRUCTIONS);

    expect(preview.inPossessionShape).toBeDefined();
    expect(preview.outOfPossessionShape).toBeDefined();
    expect(preview.movementVectors).toHaveLength(11);

    // IFB should tuck inside forming back 3
    const ifbVector = preview.movementVectors.find(v => v.slotId === 'dr');
    expect(ifbVector).toBeDefined();
    expect(ifbVector?.movementType).toBe('tuck_inside');

    // WB Attack should push up high
    const wbVector = preview.movementVectors.find(v => v.slotId === 'dl');
    expect(wbVector).toBeDefined();
    expect(wbVector?.inPossessionCoord.y).toBeLessThan(40);
  });

  it('reads attack origin, corridor balance, and progression scheme', () => {
    const preview = analyzeTacticImplementation(sample433Slots, DEFAULT_TEAM_INSTRUCTIONS);

    expect(preview.attackScheme.buildUpOrigin).toBeDefined();
    expect(preview.attackScheme.flankFocusPercentages.left +
           preview.attackScheme.flankFocusPercentages.central +
           preview.attackScheme.flankFocusPercentages.right).toBe(100);
    expect(preview.attackScheme.chanceCreationBlueprint).toBeDefined();
  });

  it('identifies key focal roles and system risks when neutralized', () => {
    const preview = analyzeTacticImplementation(sample433Slots, DEFAULT_TEAM_INSTRUCTIONS);

    expect(preview.keyPositions.length).toBeGreaterThanOrEqual(2);
    // DLP DM should be identified as primary playmaker or anchor
    const playmaker = preview.keyPositions.find(k => k.category === 'primary_playmaker' || k.slotId === 'dm');
    expect(playmaker).toBeDefined();
    expect(playmaker?.criticalityScore).toBeGreaterThanOrEqual(70);
    expect(playmaker?.systemRiskIfNeutralized).toBeDefined();
  });

  it('reads defensive pattern and pressing line configuration', () => {
    const instructions = {
      ...DEFAULT_TEAM_INSTRUCTIONS,
      lineOfEngagement: 'high_press' as const,
      defensiveLine: 'higher' as const,
    };
    const preview = analyzeTacticImplementation(sample433Slots, instructions);

    expect(preview.defensiveScheme.blockType).toBe('high_press');
    expect(preview.defensiveScheme.restDefenceStructure).toBeDefined();
    expect(preview.defensiveScheme.firstPressingLine).toBeDefined();
  });
});
