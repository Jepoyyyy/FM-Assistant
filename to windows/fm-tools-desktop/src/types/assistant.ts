export interface OpponentWeakness {
  title: string;
  description: string;
  category: 'slow_defense' | 'nervous_outlet' | 'aerial_weakness' | 'one_footed_flank' | 'flank_vacuum' | string;
  targetPlayerName?: string;
}

export interface OppositionInstructionRecord {
  playerUid: number;
  playerName: string;
  position: string;
  tightMarking: 'Always' | 'Never' | 'Default' | string;
  triggerPress: 'Always' | 'Never' | 'Default' | string;
  tackling: 'Harder' | 'Ease Off' | 'Default' | string;
  showOntoFoot: 'Left Foot' | 'Right Foot' | 'Weaker Foot' | 'None' | string;
  reasoning: string;
}

export interface TacticalTweakDecision {
  isOverhaulRecommended: boolean;
  currentTacticWinProb: number;
  tweakTacticWinProb: number;
  overhaulFormationName?: string;
  overhaulWinProb?: number;
  recommendedTeamInstructions: string[];
  overhaulReasoning?: string;
}

export interface ClubSummary {
  clubId: number;
  clubName: string;
  division: string;
  playerCount: number;
  avgCa: number;
}

export interface MatchIntelQueryOptions {
  opponentClubId?: number;
  opponentFormation?: string;
}

export interface OpponentExploits {
  clubId: number;
  clubName: string;
  formationName: string;
  dangerRating: number; // 1 - 100
  top3Weaknesses: OpponentWeakness[];
  oppositionInstructions: OppositionInstructionRecord[];
  tacticalTweak: TacticalTweakDecision;
}

export interface RawPersonalityMetrics {
  professionalism: number;
  ambition: number;
  determination: number;
  loyalty: number;
  pressure: number;
}

export interface RawCompetitiveMetrics {
  consistency: number;
  importantMatches: number;
  injuryProneness: number;
}

export interface PlayerDevelopmentRecord {
  uid: number;
  name: string;
  age: number;
  position: string;
  ca: number;
  pa: number;
  rpa: number;
  headroom: number;
  healthCategory: 'fast_track' | 'needs_guidance' | 'danger_slacker' | string;
  personality: RawPersonalityMetrics;
  competitiveHidden: RawCompetitiveMetrics;
  recommendedTrainingFocus: string;
  loanAlert?: string;
}

export interface MentoringGroup {
  groupName: string;
  mentorName: string;
  mentorUid: number;
  mentorProfessionalism: number;
  menteeNames: string[];
}

export interface MentorTransferTarget {
  uid: number;
  name: string;
  age: number;
  club: string;
  professionalism: number;
  estimatedValue: string;
}

export interface MentoringBlueprint {
  squadState: 'mentors_available' | 'mentor_deficit' | string;
  groups: MentoringGroup[];
  transferRecommendations: MentorTransferTarget[];
  contaminationWarnings: string[];
}
