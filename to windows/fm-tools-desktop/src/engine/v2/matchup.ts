import { Player, TacticSlot, TeamInstructions } from '../../types';
import { analyzeTacticV2 } from './analyzer';
import { analyzeFormationVulnerabilities } from './formationVulnerabilities';
import {
  MatchupAdjustmentV2,
  MatchupPhaseScoreV2,
  MatchupRootCauseV2,
  PlayerV2,
  SimulationSnapshotV2,
  TacticalMatchupV2,
} from './types';

export interface TacticalOpponentInput {
  id: string;
  name: string;
  keyThreats: string[];
  slots: TacticSlot[];
  instructions: TeamInstructions;
}

const clamp = (value: number, min = 5, max = 95) =>
  Math.max(min, Math.min(max, Math.round(value)));

function phaseVerdict(score: number): MatchupPhaseScoreV2['verdict'] {
  if (score >= 68) return 'strong';
  if (score >= 56) return 'stable';
  if (score >= 45) return 'contested';
  if (score >= 34) return 'fragile';
  return 'critical';
}

function describePhase(label: string, score: number, edge: string, threat: string): MatchupPhaseScoreV2 {
  const verdict = phaseVerdict(score);
  const summaries: Record<MatchupPhaseScoreV2['verdict'], string> = {
    strong: `${label} provides a clear structural advantage.`,
    stable: `${label} is structurally sound, relying on player execution.`,
    contested: `${label} is evenly matched and decided by tactical execution details.`,
    fragile: `${label} is vulnerable to exploitation by the opponent's main pattern.`,
    critical: `${label} is the primary structural point of failure in this matchup.`,
  };

  return { id: 'in_possession', label, score, verdict, summary: summaries[verdict], userEdge: edge, opponentThreat: threat };
}

function slotsByPosition(slots: TacticSlot[], positions: string[]) {
  return slots.filter(slot => positions.includes(slot.position));
}

/**
 * Deterministic phase-by-phase diagnosis. This is the source of tactical truth;
 * stochastic match outcomes consume it but never replace its explanation.
 */
export function analyzeTacticalMatchupV2(
  snapshot: SimulationSnapshotV2,
  opponent: TacticalOpponentInput,
  players: Record<string, PlayerV2 | Player>
): TacticalMatchupV2 {
  const userSlots = snapshot.slots as TacticSlot[];
  const user = analyzeTacticV2(userSlots, snapshot.teamInstructions, players);
  const opp = analyzeTacticV2(opponent.slots, opponent.instructions);
  const u = user.metrics;
  const o = opp.metrics;
  const userFinalThirdPlayers = user.phaseShape.playerCoords.filter(player => player.position !== 'GK' && player.inPossession.y <= 30).length;
  const opponentDefensiveDensity = opponent.slots.filter(slot =>
    slot.position === 'DC' ||
    (['DL', 'DR', 'WBL', 'WBR', 'DM', 'MC'].includes(slot.position) && slot.duty === 'Defend')
  ).length;
  const opponentTransitionRunners = opponent.slots.filter(slot =>
    slot.duty === 'Attack' && ['DL', 'DR', 'WBL', 'WBR', 'MC', 'AMC', 'AML', 'AMR', 'STC'].includes(slot.position)
  ).length + (opponent.instructions.whenWonPossession === 'counter' ? 1 : 0);
  const userTransitionRunners = userSlots.filter(slot =>
    slot.duty === 'Attack' && ['WBL', 'WBR', 'MC', 'AMC', 'AML', 'AMR', 'STC'].includes(slot.position)
  ).length + (snapshot.teamInstructions.whenWonPossession === 'counter' ? 1 : 0);

  const buildUpVsPress =
    50 +
    (u.buildUpOutletsAndTriangles - o.pressingAccessAndSupport) * 0.45 +
    (u.progressionAndPressResistance - o.blockCompactness) * 0.3;
  const settledAttack =
    50 +
    (((u.widthLeft + u.widthRight) / 2) - o.blockCompactness) * 0.15 +
    (u.centralHalfSpaceOccupation - o.defensiveLineProtection) * 0.2 +
    (u.depthAndRunners - o.restDefenceCoverage) * 0.2 +
    (u.boxOccupation - o.defensiveLineProtection) * 0.3;
  const finalThirdNumbersModifier = (userFinalThirdPlayers - opponentDefensiveDensity) * 3.5;
  const inPossessionScore = clamp(buildUpVsPress * 0.48 + settledAttack * 0.52 + finalThirdNumbersModifier);

  const defensiveTransitionScore = clamp(
    50 +
      (u.restDefenceCoverage - o.counterattackThreat) * 0.35 +
      (u.counterpressRegroupReadiness - o.progressionAndPressResistance) * 0.25 +
      (u.defensiveLineProtection - o.depthAndRunners) * 0.2 +
      (user.phaseShape.restDefenceCount - opponentTransitionRunners) * 4.5
  );

  const outOfPossessionScore = clamp(
    50 +
      (u.blockCompactness - o.centralHalfSpaceOccupation) * 0.3 +
      (u.pressingAccessAndSupport - o.buildUpOutletsAndTriangles) * 0.25 +
      (u.defensiveLineProtection - o.boxOccupation) * 0.25 +
      (u.aerialAttackDefence - o.aerialAttackDefence) * 0.1
  );

  const attackingTransitionScore = clamp(
    50 +
      (u.counterattackThreat - o.restDefenceCoverage) * 0.4 +
      (u.depthAndRunners - o.defensiveLineProtection) * 0.25 +
      (u.progressionAndPressResistance - o.counterpressRegroupReadiness) * 0.2 +
      (userTransitionRunners - opp.phaseShape.restDefenceCount) * 4
  );

  const phases: MatchupPhaseScoreV2[] = [
    { ...describePhase('In Possession', inPossessionScore, `Build-up shape ${user.phaseShape.inPossessionShape} and progression access rated ${Math.round(buildUpVsPress)}/100.`, `Opponent pressing rated ${o.pressingAccessAndSupport}/100 with ${opp.phaseShape.settledDefenceShape} settled block.`), id: 'in_possession' },
    { ...describePhase('Defensive Transition', defensiveTransitionScore, `Rest defence structure ${user.phaseShape.restDefenceShape} provides ${user.phaseShape.restDefenceCount} cover players.`, `Opponent counter-attack threat rated ${o.counterattackThreat}/100.`), id: 'defensive_transition' },
    { ...describePhase('Out of Possession', outOfPossessionScore, `Settled block ${user.phaseShape.settledDefenceShape} has compactness rated ${u.blockCompactness}/100.`, `Opponent progression rated ${o.progressionAndPressResistance}/100 with ${o.boxOccupation}/100 box occupation.`), id: 'out_of_possession' },
    { ...describePhase('Attacking Transition', attackingTransitionScore, `Counter threat and vertical runners rated ${u.counterattackThreat}/${u.depthAndRunners}.`, `Opponent rest defence ${opp.phaseShape.restDefenceShape} coverage rated ${o.restDefenceCoverage}/100.`), id: 'attacking_transition' },
  ];

  const rootCauses: MatchupRootCauseV2[] = [];
  const adjustments: MatchupAdjustmentV2[] = [];
  const addCause = (cause: MatchupRootCauseV2, adjustment?: MatchupAdjustmentV2) => {
    rootCauses.push(cause);
    if (adjustment) adjustments.push(adjustment);
  };

  const buildUpSlots = slotsByPosition(userSlots, ['GK', 'DC', 'DL', 'DR', 'DM']);
  if (buildUpVsPress < 45 && o.pressingAccessAndSupport >= 65) {
    addCause(
      {
        id: 'pressing-trap', phase: 'in_possession', severity: 'critical',
        title: 'Build-up trapped by opponent pressing',
        explanation: 'Available outlets and progression capacity are insufficient to consistently bypass the opponent first line of pressure.',
        evidence: [`Build-up ${Math.round(buildUpVsPress)}/100`, `Opponent press ${o.pressingAccessAndSupport}/100`, `Shape ${user.phaseShape.inPossessionShape}`],
        affectedSlots: buildUpSlots.map(slot => slot.slotId),
      },
      {
        id: 'escape-press', phase: 'in_possession',
        action: 'Add build-up outlets: use a deep-dropping DM, ball-playing defender, or switch to more direct distribution.',
        expectedBenefit: 'Reduces turnovers in defensive third and secures clean access into midfield.',
        tradeOff: 'Direct distribution lowers possession control and increases second-ball aerial duels.',
      }
    );
  }

  if (opponentDefensiveDensity >= userFinalThirdPlayers + 2) {
    addCause(
      {
        id: 'crowded-final-third', phase: 'in_possession', severity: 'warning',
        title: 'Final third outnumbered by opponent settled block',
        explanation: 'The opponent protects the box with more bodies than the consistent runners arriving in the attacking third.',
        evidence: [`Final third players ${userFinalThirdPlayers}`, `Opponent defensive density ${opponentDefensiveDensity}`, `Box occupation ${u.boxOccupation}/100`],
        affectedSlots: user.phaseShape.playerCoords.filter(player => player.inPossession.y <= 30).map(player => player.slotId),
      },
      {
        id: 'move-low-block', phase: 'in_possession',
        action: 'Disorganize the block before crossing: incorporate switches of play, late runners, or selective overlaps.',
        expectedBenefit: 'Creates isolations and opens cutback channels rather than adding static attackers.',
        tradeOff: 'Late runners and overlaps diminish rest defence coverage upon possession turnover.',
      }
    );
  }

  if (u.restDefenceCoverage < 60 && o.counterattackThreat >= 60) {
    const exposed = userSlots.filter(slot => ['DC', 'DL', 'DR', 'DM'].includes(slot.position));
    addCause(
      {
        id: 'rest-defence-overload', phase: 'defensive_transition', severity: 'critical',
        title: 'Rest defence vulnerable to counter-attack channels',
        explanation: 'Too few players maintain defensive balance while attacking, while the opponent possesses strong vertical runners and distribution.',
        evidence: [`Rest defence ${user.phaseShape.restDefenceShape}`, `Coverage ${u.restDefenceCoverage}/100`, `Opponent counter ${o.counterattackThreat}/100`],
        affectedSlots: exposed.map(slot => slot.slotId),
      },
      {
        id: 'secure-rest-defence', phase: 'defensive_transition',
        action: 'Instruct one fullback or holding midfielder to stay back in rest defence.',
        expectedBenefit: 'Creates second-layer cover when the initial counter-press fails.',
        tradeOff: 'One overlap channel or box runner will be sacrificed.',
      }
    );
  }

  const averageWidth = (u.widthLeft + u.widthRight) / 2;
  if (averageWidth < 48 && o.blockCompactness >= 68) {
    addCause(
      {
        id: 'narrow-vs-compact', phase: 'in_possession', severity: 'warning',
        title: 'Attacking structure too narrow against compact block',
        explanation: 'The opponent maintains central density easily because natural width is not held consistently on both flanks.',
        evidence: [`Width L/R ${u.widthLeft}/${u.widthRight}`, `Opponent compactness ${o.blockCompactness}/100`],
        affectedSlots: slotsByPosition(userSlots, ['DL', 'DR', 'WBL', 'WBR', 'ML', 'MR', 'AML', 'AMR']).map(slot => slot.slotId),
      },
      {
        id: 'stretch-block', phase: 'in_possession',
        action: 'Maintain at least one natural width provider on each flank or focus overload then switch play.',
        expectedBenefit: 'Forces the opponent defensive block to stretch and unlocks half-spaces.',
        tradeOff: 'Extra width increases the distance required to counter-press after possession loss.',
      }
    );
  }

  if (u.blockCompactness < 55 && o.centralHalfSpaceOccupation >= 60) {
    addCause(
      {
        id: 'stretched-block', phase: 'out_of_possession', severity: 'critical',
        title: 'Excessive inter-line space exposed',
        explanation: 'The gap between the pressing line and defensive line grants opponent playmakers easy access into central pockets.',
        evidence: [`Compactness ${u.blockCompactness}/100`, `Opponent central occupation ${o.centralHalfSpaceOccupation}/100`],
        affectedSlots: slotsByPosition(userSlots, ['DM', 'MC', 'AMC', 'DC']).map(slot => slot.slotId),
      },
      {
        id: 'compress-block', phase: 'out_of_possession',
        action: 'Align line of engagement and defensive line closer to ensure the block moves cohesively.',
        expectedBenefit: 'Shrinks opponent pocket reception space between midfield and defense.',
        tradeOff: 'A higher line exposes space behind; a lower block reduces front-foot pressure.',
      }
    );
  }

  if (attackingTransitionScore >= 65) {
    rootCauses.push({
      id: 'transition-edge', phase: 'attacking_transition', severity: 'positive',
      title: 'Counter-attack channels offer clear edge',
      explanation: 'User vertical runners attack the opponent rest defence before their defensive block can settle.',
      evidence: [`Transition ${attackingTransitionScore}/100`, `Counter ${u.counterattackThreat}/100`, `Opponent rest defence ${o.restDefenceCoverage}/100`],
      affectedSlots: slotsByPosition(userSlots, ['AML', 'AMR', 'AMC', 'STC']).map(slot => slot.slotId),
    });
  }

  if (rootCauses.length === 0) {
    rootCauses.push({
      id: 'balanced-structures', phase: 'in_possession', severity: 'positive',
      title: 'Balanced structural matchup',
      explanation: 'Both tactical structures are evenly poised; individual execution and game state will decide the contest.',
      evidence: phases.map(phase => `${phase.label} ${phase.score}/100`),
      affectedSlots: [],
    });
  }

  const overallScore = clamp(
    inPossessionScore * 0.29 + defensiveTransitionScore * 0.27 + outOfPossessionScore * 0.25 + attackingTransitionScore * 0.19
  );
  const verdict: TacticalMatchupV2['verdict'] =
    overallScore >= 65 ? 'favourable' :
    overallScore >= 56 ? 'slight_edge' :
    overallScore >= 45 ? 'balanced' :
    overallScore >= 35 ? 'unfavourable' : 'severe_risk';
  const weakest = [...phases].sort((a, b) => a.score - b.score)[0];
  const headline = verdict === 'favourable'
    ? `Tactical structure holds clear advantage over ${opponent.name}`
    : verdict === 'slight_edge'
      ? `Slight tactical edge, but ${weakest.label.toLowerCase()} requires close management`
      : verdict === 'balanced'
        ? `Balanced matchup; ${weakest.label.toLowerCase()} will be the decisive factor`
        : verdict === 'unfavourable'
          ? `Structural weakness in ${weakest.label.toLowerCase()} makes this matchup unfavourable`
          : `Severe risk in ${weakest.label.toLowerCase()} threatens team structural balance`;
  const knownPlayers = user.dataCompleteness.dataConfidence;
  const confidence = clamp(55 + knownPlayers * 0.35 + Math.min(10, Math.abs(overallScore - 50) * 0.4), 40, 92);
  const vulnerabilities = analyzeFormationVulnerabilities(
    userSlots,
    snapshot.teamInstructions,
    user.phaseShape,
    opponent
  );

  return {
    overallScore,
    verdict,
    headline,
    confidence,
    phases,
    rootCauses: rootCauses.slice(0, 5),
    adjustments: adjustments.slice(0, 4),
    vulnerabilities,
  };
}
