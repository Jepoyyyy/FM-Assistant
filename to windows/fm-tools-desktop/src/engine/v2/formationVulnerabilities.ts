import { TacticSlot, TeamInstructions } from '../../types';
import {
  PhaseShape,
  LineSpacingAssessment,
  TacticalBlindSpot,
  TacticalReinforcement,
  AdaptiveSuggestion,
  FormationVulnerabilityAnalysis,
  VULNERABILITY_THRESHOLDS,
} from './types';

export interface VulnerabilityOpponentInput {
  id: string;
  name?: string;
  keyThreats?: string[];
  slots?: TacticSlot[];
  instructions?: TeamInstructions;
}

/**
 * Wilson score interval for binomial proportion with 95% confidence (z = 1.96).
 */
export function calculateWilsonBounds(probabilityPercent: number, sampleSize = 100): [number, number] {
  if (sampleSize <= 0) return [0, 0];
  const p = Math.max(0, Math.min(1, probabilityPercent / 100));
  const z = 1.96;
  const denom = 1 + (z * z) / sampleSize;
  const center = (p + (z * z) / (2 * sampleSize)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * sampleSize)) / sampleSize)) / denom;

  const lower = Math.round(Math.max(0, center - margin) * 1000) / 10;
  const upper = Math.round(Math.min(1, center + margin) * 1000) / 10;
  return [lower, upper];
}

/**
 * Evaluates vertical and lateral line spacing from 4-phase coordinates.
 */
export function calculateLineSpacing(
  phaseShape: PhaseShape,
  instructions: TeamInstructions
): LineSpacingAssessment {
  const coords = phaseShape.playerCoords;

  const defenders = coords.filter(p => ['DC', 'DR', 'DL', 'WBR', 'WBL'].includes(p.position));
  const coreDefenders = defenders.filter(p => p.position === 'DC' || p.duty === 'Defend' || p.roleId === 'ifb');
  const midfielders = coords.filter(p => ['DM', 'MC'].includes(p.position));
  const attackers = coords.filter(p => ['AMC', 'AML', 'AMR', 'STC'].includes(p.position));

  const avgDefY = coreDefenders.length
    ? coreDefenders.reduce((sum, p) => sum + p.inPossession.y, 0) / coreDefenders.length
    : (defenders.length ? defenders.reduce((sum, p) => sum + p.inPossession.y, 0) / defenders.length : 78);
  let defToMidGap = 42; // default severe gap if no midfielders
  let avgMidY = 55;

  if (midfielders.length > 0) {
    avgMidY = midfielders.reduce((sum, p) => sum + p.inPossession.y, 0) / midfielders.length;
    defToMidGap = Math.max(0, Math.round(avgDefY - avgMidY));
  }

  let midToAttGap = 38; // default gap if no attackers or midfielders
  if (attackers.length > 0 && midfielders.length > 0) {
    const avgAttY = attackers.reduce((sum, p) => sum + p.inPossession.y, 0) / attackers.length;
    midToAttGap = Math.max(0, Math.round(avgMidY - avgAttY));
  } else if (attackers.length > 0) {
    const avgAttY = attackers.reduce((sum, p) => sum + p.inPossession.y, 0) / attackers.length;
    midToAttGap = Math.max(0, Math.round(avgDefY - avgAttY));
  }

  // Lateral balance (difference between left side and right side numbers)
  const leftCount = coords.filter(p => p.position !== 'GK' && p.inPossession.x < 42).length;
  const rightCount = coords.filter(p => p.position !== 'GK' && p.inPossession.x > 58).length;
  const lateralBalance = Math.abs(leftCount - rightCount) * 12;

  // Spacing status evaluation
  let status: LineSpacingAssessment['status'] = 'optimal';
  let riskScore = 20;
  let description = 'Line spacing is compact and harmoniously connected.';

  if (
    defToMidGap >= VULNERABILITY_THRESHOLDS.criticalLineGapMin ||
    midToAttGap >= VULNERABILITY_THRESHOLDS.criticalLineGapMin + 5 ||
    midfielders.length === 0
  ) {
    status = 'severely_disconnected';
    riskScore = Math.min(95, 68 + Math.round((defToMidGap - 34) * 2.5) + (midfielders.length === 0 ? 15 : 0));
    description = 'Critical inter-line disconnection: excessive space in front of central defenders or between lines.';
  } else if (
    defToMidGap > VULNERABILITY_THRESHOLDS.optimalLineGapMax ||
    midToAttGap > VULNERABILITY_THRESHOLDS.optimalLineGapMax + 5 ||
    lateralBalance > VULNERABILITY_THRESHOLDS.lateralImbalanceThreshold
  ) {
    status = 'stretched';
    riskScore = Math.min(65, 45 + Math.round((defToMidGap - 26) * 2) + Math.round(lateralBalance * 0.3));
    description = 'Inter-line structure is slightly stretched; vulnerable to fast direct counter-attacks.';
  } else {
    riskScore = Math.max(12, Math.round(18 + (defToMidGap - 20) * 1.5 + lateralBalance * 0.2));
  }

  if (instructions.defensiveLine === 'higher' || instructions.defensiveLine === 'much_higher') {
    if (defToMidGap > VULNERABILITY_THRESHOLDS.optimalLineGapMax) {
      riskScore = Math.min(95, riskScore + 5);
    }
  }
  return {
    defToMidGap,
    midToAttGap,
    lateralBalance,
    status,
    riskScore,
    description,
  };
}

/**
 * Detects formation blind spots across three core vectors:
 * 1. Inter-line disconnection
 * 2. Opponent tactical exploitation
 * 3. Line instability
 */
export function detectFormationBlindSpots(
  slots: TacticSlot[],
  instructions: TeamInstructions,
  phaseShape: PhaseShape,
  opponentArchetype?: VulnerabilityOpponentInput
): TacticalBlindSpot[] {
  const blindSpots: TacticalBlindSpot[] = [];

  const gkSlot = slots.find(s => s.position === 'GK');
  const dms = slots.filter(s => s.position === 'DM');
  const mcs = slots.filter(s => s.position === 'MC');
  const cbs = slots.filter(s => s.position === 'DC');
  const fullbacks = slots.filter(s => ['DR', 'DL', 'WBR', 'WBL'].includes(s.position));
  const strikers = slots.filter(s => s.position === 'STC');
  const amcs = slots.filter(s => s.position === 'AMC');

  const spacing = calculateLineSpacing(phaseShape, instructions);

  // 1. Inter-line disconnection: Deep Central Vacuum (Pocket in front of CBs)
  if (dms.length === 0 && (mcs.length === 0 || mcs.every(s => s.duty === 'Attack'))) {
    const prob = opponentArchetype?.id.includes('highpress') || opponentArchetype?.id.includes('tikitaka') ? 74 : 62;
    blindSpots.push({
      id: 'bs-deep-central-vacuum',
      category: 'interline_disconnection',
      zone: 'deep_central',
      title: 'Central Pocket Space (Zone 14 / In Front of CBs)',
      description: 'No defensive midfielder (DM) or holding player shields the space in front of the two central defenders when defending.',
      affectedSlots: cbs.map(s => s.slotId),
      severity: 'critical',
      exploitProbability: prob,
      confidenceInterval: calculateWilsonBounds(prob),
      triggerCondition: 'Opponent directs second balls or number 10 (AMC) into the inter-line pocket',
    });
  }

  // 2. Inter-line disconnection: Isolated Forward
  if (strikers.length > 0 && amcs.length === 0 && mcs.every(s => s.duty === 'Defend') && spacing.midToAttGap > 30) {
    const prob = 56;
    blindSpots.push({
      id: 'bs-isolated-forward',
      category: 'interline_disconnection',
      zone: 'box_edge',
      title: 'Isolated Forward Lacking Second-Wave Support',
      description: 'The distance between midfield and the forward line is too wide, leaving the striker easily surrounded by opponent center-backs without link-up outlets.',
      affectedSlots: strikers.map(s => s.slotId),
      severity: 'high',
      exploitProbability: prob,
      confidenceInterval: calculateWilsonBounds(prob),
      triggerCondition: 'Opponent settled block stays compact and cuts off direct passing lanes',
    });
  }

  // 3. Opponent Exploitation: Flank Exposure (Left Flank)
  const leftDefenders = fullbacks.filter(s => s.position === 'DL' || s.position === 'WBL');
  const leftAttacking = leftDefenders.some(s => s.duty === 'Attack');
  const leftCovered = dms.some(s => s.duty === 'Defend' && s.x < 48) || cbs.length >= 3;
  if (leftAttacking && !leftCovered) {
    const boost = opponentArchetype?.keyThreats?.some(t => t.toLowerCase().includes('sayap') || t.toLowerCase().includes('flank')) ? 15 : 0;
    const prob = Math.min(88, 58 + boost);
    blindSpots.push({
      id: 'bs-flank-left-exposure',
      category: 'opponent_exploitation',
      zone: 'left_flank',
      title: 'Left Flank Vulnerable to Fast Counter-Attacks',
      description: 'Left wing-back pushes aggressively into final third without a defensive midfielder or center-back shifting to cover the vacated wide channel.',
      affectedSlots: leftDefenders.map(s => s.slotId),
      severity: 'critical',
      exploitProbability: prob,
      confidenceInterval: calculateWilsonBounds(prob),
      triggerCondition: 'Opponent executes quick transition through a fast right winger',
    });
  }

  // 4. Opponent Exploitation: Flank Exposure (Right Flank)
  const rightDefenders = fullbacks.filter(s => s.position === 'DR' || s.position === 'WBR');
  const rightAttacking = rightDefenders.some(s => s.duty === 'Attack');
  const rightCovered = dms.some(s => s.duty === 'Defend' && s.x > 52) || slots.some(s => s.roleId === 'ifb') || cbs.length >= 3;
  if (rightAttacking && !rightCovered) {
    const boost = opponentArchetype?.keyThreats?.some(t => t.toLowerCase().includes('sayap') || t.toLowerCase().includes('flank')) ? 15 : 0;
    const prob = Math.min(88, 56 + boost);
    blindSpots.push({
      id: 'bs-flank-right-exposure',
      category: 'opponent_exploitation',
      zone: 'right_flank',
      title: 'Right Flank Channel Vacated & Uncovered',
      description: 'Right wing-back advances deep into attack with insufficient rest defence cover behind the line of the ball.',
      affectedSlots: rightDefenders.map(s => s.slotId),
      severity: 'critical',
      exploitProbability: prob,
      confidenceInterval: calculateWilsonBounds(prob),
      triggerCondition: 'Opponent launches direct diagonal balls into space behind the right fullback',
    });
  }

  // 5. Opponent Exploitation: Space Behind High Defensive Line
  const isHighLine = instructions.defensiveLine === 'higher' || instructions.defensiveLine === 'much_higher';
  const isSweeperKeeper = gkSlot?.roleId === 'sk';
  if (isHighLine && !isSweeperKeeper) {
    const boost = opponentArchetype?.id.includes('counter') ? 18 : 0;
    const prob = Math.min(85, 52 + boost);
    blindSpots.push({
      id: 'bs-behind-high-line',
      category: 'opponent_exploitation',
      zone: 'behind_high_line',
      title: 'Space Behind High Defensive Line Exposed',
      description: 'Defensive line is set high without an active Sweeper Keeper, granting space for opponent vertical runners to attack long through-balls.',
      affectedSlots: [...cbs.map(s => s.slotId), ...(gkSlot ? [gkSlot.slotId] : [])],
      severity: 'high',
      exploitProbability: prob,
      confidenceInterval: calculateWilsonBounds(prob),
      triggerCondition: 'Opponent plays direct over-the-top passes beating the high defensive line',
    });
  }

  // 6. Line Instability: Depleted Rest Defence (< 3 players)
  if (phaseShape.restDefenceCount < 3) {
    const prob = 70;
    blindSpots.push({
      id: 'bs-depleted-rest-defence',
      category: 'line_instability',
      zone: 'deep_central',
      title: 'Depleted Rest Defence Structure (< 3 Players)',
      description: `Only ${phaseShape.restDefenceCount} players stay back to secure defensive transitions during attacking phases, making the team vulnerable to counter-attacks.`,
      affectedSlots: cbs.map(s => s.slotId),
      severity: 'critical',
      exploitProbability: prob,
      confidenceInterval: calculateWilsonBounds(prob),
      triggerCondition: 'Turnover occurs in midfield during attacking transition',
    });
  }

  // 7. Line Instability: Lone Pivot Overrun
  if (dms.length === 1 && mcs.length === 0 && dms[0].duty !== 'Defend') {
    const prob = 58;
    blindSpots.push({
      id: 'bs-lone-pivot-overload',
      category: 'line_instability',
      zone: 'deep_central',
      title: 'Overburdened Lone Pivot Overrun',
      description: 'Only one holding midfielder without pure Defend duty; opponent central midfield triangles easily outnumber and bypass the lone pivot.',
      affectedSlots: [dms[0].slotId],
      severity: 'high',
      exploitProbability: prob,
      confidenceInterval: calculateWilsonBounds(prob),
      triggerCondition: 'Opponent applies organized midfield press and isolates the single holding midfielder',
    });
  }

  return blindSpots;
}

/**
 * Identifies areas of structural strength and reinforcement.
 */
export function detectFormationReinforcements(
  slots: TacticSlot[],
  phaseShape: PhaseShape
): TacticalReinforcement[] {
  const reinforcements: TacticalReinforcement[] = [];

  const dms = slots.filter(s => s.position === 'DM');
  const cbs = slots.filter(s => s.position === 'DC');
  const ifbs = slots.filter(s => s.roleId === 'ifb');

  // Double Pivot Shield
  if (dms.length >= 2 || (dms.length === 1 && slots.some(s => s.position === 'MC' && s.duty === 'Defend'))) {
    reinforcements.push({
      id: 'rf-central-pivot-shield',
      zone: 'deep_central',
      title: 'Protected Central Midfield Shield',
      description: 'Two holding midfielders screen effectively, intercepting central passing lanes in front of the defensive line.',
      keySlots: dms.map(s => s.slotId),
      strengthRating: 86,
    });
  }

  // Inverted Fullback Back-3 Rest Defence
  if (ifbs.length > 0 || cbs.length >= 3) {
    reinforcements.push({
      id: 'rf-back-three-rest-defence',
      zone: 'deep_central',
      title: 'Solid 3-Man Rest Defence Foundation',
      description: `In-possession rest defence structure (${phaseShape.restDefenceShape}) provides comprehensive security against vertical counter-attacks.`,
      keySlots: [...cbs.map(s => s.slotId), ...ifbs.map(s => s.slotId)],
      strengthRating: 90,
    });
  }

  // Anchor / Holding Presence
  if (dms.some(s => s.roleId === 'anchor' || (s.roleId === 'half_back' && s.duty === 'Defend'))) {
    reinforcements.push({
      id: 'rf-anchor-lock',
      zone: 'deep_central',
      title: 'Disciplined Defensive Anchor Cover',
      description: 'Static holding midfielder locks down inter-line space and offers reliable protection for center-backs.',
      keySlots: dms.filter(s => s.roleId === 'anchor' || s.roleId === 'half_back').map(s => s.slotId),
      strengthRating: 84,
    });
  }

  return reinforcements;
}

/**
 * Generates concrete actionable adaptive suggestions with predicted numeric delta.
 */
export function generateAdaptiveSuggestions(
  blindSpots: TacticalBlindSpot[],
  slots: TacticSlot[],
  instructions: TeamInstructions
): AdaptiveSuggestion[] {
  const suggestions: AdaptiveSuggestion[] = [];

  for (const spot of blindSpots) {
    if (spot.id === 'bs-flank-left-exposure') {
      const targetSlot = slots.find(s => s.position === 'DL' || s.position === 'WBL');
      if (targetSlot) {
        suggestions.push({
          id: `adj-${spot.id}`,
          targetBlindSpotId: spot.id,
          title: 'Shift Left Fullback to Inverted Full-Back (Defend)',
          actionSummary: 'Change DL role to Inverted Full-Back (Defend) to tuck into a 3-man backline in possession.',
          category: 'role_duty_tweak',
          predictedImpact: {
            riskReduction: -28,
            xgConcededDelta: -0.22,
            transitionStabilityBoost: 18,
            tradeOffDescription: 'Reduces crossing and natural overlap presence from the left flank.',
          },
          applyTweak: {
            slotTweaks: [{ slotId: targetSlot.slotId, roleId: 'ifb', duty: 'Defend' }],
          },
        });
      }
    } else if (spot.id === 'bs-flank-right-exposure') {
      const targetSlot = slots.find(s => s.position === 'DR' || s.position === 'WBR');
      if (targetSlot) {
        suggestions.push({
          id: `adj-${spot.id}`,
          targetBlindSpotId: spot.id,
          title: 'Drop Right Back Duty to Support',
          actionSummary: 'Change right-back duty to Support to hold halfway-line positioning during build-up.',
          category: 'role_duty_tweak',
          predictedImpact: {
            riskReduction: -24,
            xgConcededDelta: -0.19,
            transitionStabilityBoost: 15,
            tradeOffDescription: 'Less frequent deep penetrative runs into the box from the right flank.',
          },
          applyTweak: {
            slotTweaks: [{ slotId: targetSlot.slotId, duty: 'Support' }],
          },
        });
      }
    } else if (spot.id === 'bs-behind-high-line') {
      const gk = slots.find(s => s.position === 'GK');
      const targetLine = instructions.defensiveLine === 'much_higher' ? 'standard' : 'lower';
      suggestions.push({
        id: `adj-${spot.id}`,
        targetBlindSpotId: spot.id,
        title: 'Activate Sweeper Keeper (Support) & Optimize Defensive Line',
        actionSummary: 'Assign goalkeeper as Sweeper Keeper to sweep through-balls behind the defensive line.',
        category: 'structure_shift',
        predictedImpact: {
          riskReduction: -26,
          xgConcededDelta: -0.24,
          transitionStabilityBoost: 16,
          tradeOffDescription: 'Goalkeeper ventures outside the penalty area, requiring high anticipation and acceleration.',
        },
        applyTweak: {
          slotTweaks: gk ? [{ slotId: gk.slotId, roleId: 'sk', duty: 'Support' }] : undefined,
          instructionTweaks: { defensiveLine: targetLine },
        },
      });
    } else if (spot.id === 'bs-deep-central-vacuum' || spot.id === 'bs-lone-pivot-overload') {
      const mc = slots.find(s => s.position === 'MC');
      if (mc) {
        suggestions.push({
          id: `adj-${spot.id}`,
          targetBlindSpotId: spot.id,
          title: 'Assign Central Midfielder as Anchor (Defend)',
          actionSummary: 'Change one central midfielder to a holding DM role or Defend duty to protect the pocket.',
          category: 'role_duty_tweak',
          predictedImpact: {
            riskReduction: -32,
            xgConcededDelta: -0.28,
            transitionStabilityBoost: 22,
            tradeOffDescription: 'Removes one vertical penetrative runner into the opponent box.',
          },
          applyTweak: {
            slotTweaks: [{ slotId: mc.slotId, duty: 'Defend' }],
          },
        });
      }
    } else if (spot.id === 'bs-depleted-rest-defence') {
      suggestions.push({
        id: `adj-${spot.id}`,
        targetBlindSpotId: spot.id,
        title: 'Reinforce Rest Defence (Minimum 3 Players)',
        actionSummary: 'Instruct one fullback or midfielder to hold position during attacking phases.',
        category: 'instruction_adjustment',
        predictedImpact: {
          riskReduction: -30,
          xgConcededDelta: -0.25,
          transitionStabilityBoost: 24,
          tradeOffDescription: 'Fewer attacking bodies arriving in the penalty box on first-wave attacks.',
        },
        applyTweak: {
          instructionTweaks: { whenLostPossession: 'regroup' },
        },
      });
    } else if (spot.id === 'bs-isolated-forward') {
      const st = slots.find(s => s.position === 'STC');
      if (st) {
        suggestions.push({
          id: `adj-${spot.id}`,
          targetBlindSpotId: spot.id,
          title: 'Switch Striker to Deep-Lying Forward (Support)',
          actionSummary: 'Instruct striker to drop deep to link midfield with the wings.',
          category: 'role_duty_tweak',
          predictedImpact: {
            riskReduction: -18,
            xgConcededDelta: -0.12,
            transitionStabilityBoost: 14,
            tradeOffDescription: 'Fewer static box targets for early crosses.',
          },
          applyTweak: {
            slotTweaks: [{ slotId: st.slotId, roleId: 'dlf', duty: 'Support' }],
          },
        });
      }
    }
  }

  return suggestions;
}

/**
 * Comprehensive master evaluator for formation vulnerabilities.
 */
export function analyzeFormationVulnerabilities(
  slots: TacticSlot[],
  instructions: TeamInstructions,
  phaseShape: PhaseShape,
  opponentArchetype?: VulnerabilityOpponentInput
): FormationVulnerabilityAnalysis {
  const lineSpacing = calculateLineSpacing(phaseShape, instructions);
  const blindSpots = detectFormationBlindSpots(slots, instructions, phaseShape, opponentArchetype);
  const reinforcements = detectFormationReinforcements(slots, phaseShape);
  const adaptiveSuggestions = generateAdaptiveSuggestions(blindSpots, slots, instructions);

  // Compute aggregate vulnerability score: 0 (completely secure) to 100 (extremely vulnerable)
  const maxBlindSpotProb = blindSpots.length
    ? Math.max(...blindSpots.map(b => b.exploitProbability))
    : 15;

  const reinforcementDampener = Math.min(25, reinforcements.length * 7);

  const rawScore =
    lineSpacing.riskScore * 0.35 +
    maxBlindSpotProb * 0.45 +
    (blindSpots.length * 4) -
    reinforcementDampener;

  const overallVulnerabilityScore = Math.max(5, Math.min(95, Math.round(rawScore)));

  return {
    lineSpacing,
    blindSpots,
    reinforcements,
    adaptiveSuggestions,
    overallVulnerabilityScore,
  };
}
