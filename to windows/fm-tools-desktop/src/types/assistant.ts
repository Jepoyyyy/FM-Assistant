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

export interface EditorNationOption {
  nationPtr: number;
  name: string;
  code: string;
}

export interface EditorClubOption {
  clubPtr: number;
  clubId: number;
  name: string;
  shortName: string;
}

export interface EditorRelationEntry {
  slotIndex: number;
  relType: number;
  targetPtr: number;
  targetName: string;
  flags: number;
}

export interface LivePlayerEditorState {
  uid: number;
  personAddress: number;
  playerDataBase: number;
  fullName: string;
  clubName: string;
  primaryPosition: string;
  ca: number;
  pa: number;
  condition: number;
  sharpness: number;
  jadedness: number;
  attributes: Record<string, number>;
  personality: Record<string, number>;
  positions: Record<string, number>;
  primaryNationPtr: number;
  primaryNationName: string;
  secondNationalities: EditorRelationEntry[];
  hgnNations: EditorRelationEntry[];
  hgcClubs: EditorRelationEntry[];
  capRelations: EditorRelationEntry[];
  intCaps: number;
  intGoals: number;
  u21Caps: number;
  u21Goals: number;
  vec1Count: number;
  vec1Capacity: number;
  hasUndo: boolean;
}

export interface PlayerEditorPatchPayload {
  uid: number;
  hintPersonAddress?: number;
  ca?: number;
  pa?: number;
  condition?: number;
  sharpness?: number;
  jadedness?: number;
  attributesPatch?: Record<string, number>;
  personalityPatch?: Record<string, number>;
  positionsPatch?: Record<string, number>;
  intCaps?: number;
  intGoals?: number;
  u21Caps?: number;
  u21Goals?: number;
  primaryNationPtr?: number;
  secondNationPtrs?: number[];
  hgnNationPtrs?: number[];
  hgcClubPtrs?: number[];
  clearForeignCapRelations?: boolean;
}

export interface PlayerEditorPatchResult {
  success: boolean;
  patchedFieldsCount: number;
  message: string;
  state?: LivePlayerEditorState | null;
}


export interface LoanEndDateOption {
  id: 'winter_window' | 'end_of_season' | string;
  label: string;
  dayOfYear: number;
  year: number;
  isoDate: string;
  displayDate: string;
}

export interface PlayingTimeOption {
  code: number;
  label: string;
  category: 'outfield' | 'goalkeeper' | string;
}

export interface LiveTransferState {
  uid: number;
  personAddress: number;
  playerDataBase: number;
  fullName: string;
  primaryPosition: string;
  isGoalkeeper: boolean;
  currentClubPtr: number;
  currentClubId: number;
  currentClubName: string;
  currentTeamPtr: number;
  currentWagePerWeek: number;
  contractExpiry?: string | null;
  isOnLoan: boolean;
  loanClubPtr?: number | null;
  loanClubName?: string | null;
  loanEndDate?: string | null;
  loanPlayingMonthlyFee?: number | null;
  loanUnusedMonthlyFee?: number | null;
  loanAgreedPlayingTime?: number | null;
  inGameDate: string;
  inGameIsoDate?: string | null;
  loanEndOptions: LoanEndDateOption[];
  playingTimeOptions: PlayingTimeOption[];
  hasTransferUndo: boolean;
}

export interface PermanentTransferPayload {
  uid: number;
  hintPersonAddress?: number;
  destinationClubPtr: number;
  transferFee: number;
}

export interface LoanTransferPayload {
  uid: number;
  hintPersonAddress?: number;
  destinationClubPtr: number;
  playingMonthlyFee: number;
  unusedMonthlyFee: number;
  agreedPlayingTime: number;
  loanEndOption: string;
}

export interface TransferActionResult {
  success: boolean;
  action: string;
  message: string;
  state?: LiveTransferState | null;
}
