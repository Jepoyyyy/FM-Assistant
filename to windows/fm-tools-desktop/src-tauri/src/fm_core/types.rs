use super::calendar::LoanEndDateOption;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessStatus {
    pub is_connected: bool,
    pub pid: Option<u32>,
    pub module_base: Option<u64>,
    pub build_version: Option<String>,
    pub invariants_valid: bool,
    pub active_manager_name: Option<String>,
    pub active_club_id: Option<u32>,
    pub active_club_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameDateInfo {
    pub day_of_year: u16,
    pub year: u16,
    pub display_date: String,
    pub iso_date: String,
    pub active_season: String,
    pub is_pre_season: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PositionFamiliarity {
    pub position: String,
    pub rating: u8,
    #[serde(default)]
    pub familiarity: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PlayerRecord {
    pub id: u32,
    pub person_address: u64,
    pub full_name: String,
    #[serde(default)]
    pub legal_full_name: Option<String>,
    pub club_id: u32,
    pub club_name: String,
    #[serde(default)]
    pub division: String,
    pub age: u8,
    pub ca: u8,
    pub pa: u8,
    pub rpa: f32,
    pub nationality: String,
    #[serde(default)]
    pub nation_code: String,
    pub is_eu_national: bool,
    pub condition: u8,
    pub sharpness: u8,
    pub wage_per_week: u32,
    #[serde(default)]
    pub display_value: i32,
    #[serde(default)]
    pub height_cm: u16,
    #[serde(default)]
    pub weight_kg: u16,
    pub contract_expires_year: u16,
    #[serde(default)]
    pub contract_expiry: Option<String>,
    #[serde(default)]
    pub is_on_loan: bool,
    pub positions: Vec<PositionFamiliarity>,
    pub left_foot: u8,
    pub right_foot: u8,
    pub personality: String,
    pub attributes: HashMap<String, u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveTacticSlot {
    pub slot_index: u8,
    pub position_code: String,
    pub pitch_x: f32,
    pub pitch_y: f32,
    pub assigned_player_id: Option<u32>,
    pub role_id: u16,
    pub duty_id: u8,
    pub mentality: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveTacticResponse {
    pub club_id: u32,
    pub club_name: String,
    pub formation_name: String,
    pub mentality: String,
    pub slots: Vec<LiveTacticSlot>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoutFilterQuery {
    pub search: Option<String>,
    pub position: Option<String>,
    #[serde(alias = "min_ca")]
    pub min_ca: Option<u8>,
    #[serde(alias = "min_pa")]
    pub min_pa: Option<u8>,
    #[serde(alias = "min_rpa")]
    pub min_rpa: Option<f32>,
    #[serde(alias = "max_age")]
    pub max_age: Option<u8>,
    #[serde(alias = "min_headroom")]
    pub min_headroom: Option<u8>,
    pub foot: Option<String>,
    #[serde(alias = "wonderkids_only")]
    pub wonderkids_only: Option<bool>,
    #[serde(alias = "min_pace")]
    pub min_pace: Option<u8>,
    #[serde(alias = "min_finishing")]
    pub min_finishing: Option<u8>,
    #[serde(alias = "min_tackling")]
    pub min_tackling: Option<u8>,
    #[serde(alias = "min_passing")]
    pub min_passing: Option<u8>,
    #[serde(alias = "transfer_type")]
    pub transfer_type: Option<String>,
    #[serde(alias = "sort_by")]
    pub sort_by: Option<String>,
    #[serde(alias = "sort_direction")]
    pub sort_direction: Option<String>,
    #[serde(alias = "club_id")]
    pub club_id: Option<u32>,
    pub limit: Option<usize>,
    pub offset: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScoutQueryResult {
    pub total_database: usize,
    pub total_filtered: usize,
    pub offset: usize,
    pub limit: usize,
    pub players: Vec<PlayerRecord>,
    pub in_game_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModifyFinancesPayload {
    pub club_id: u32,
    pub new_transfer_budget: Option<i64>,
    pub new_wage_budget_weekly: Option<i64>,
    pub new_bank_balance: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModifyPlayerPayload {
    pub player_id: u32,
    pub set_condition_100: bool,
    pub set_sharpness_100: bool,
    pub heal_injuries: bool,
    pub ca_override: Option<u8>,
    pub pa_override: Option<u8>,
    pub attributes_patch: Option<HashMap<String, u8>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModifierResult {
    pub success: bool,
    pub patched_offsets_count: u32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchSnapshotT1 {
    pub snapshot_id: String,
    pub timestamp_ms: u64,
    pub target_player_id: u32,
    pub person_base_address: u64,
    pub raw_counters_t1: HashMap<String, i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchDifferentialReport {
    pub player_id: u32,
    pub player_name: String,
    pub minutes_played_delta: u16,
    pub delta_counters: HashMap<String, i32>,
    pub metrics_per_90: HashMap<String, f32>,
}

// =========================================================================
// PHASE 1 PILOT: ASSISTANT HELPER DTOS (MATCH INTEL & DEVELOPMENT)
// =========================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpponentExploits {
    pub club_id: u32,
    pub club_name: String,
    pub formation_name: String,
    pub danger_rating: u8, // 1 - 100
    pub top_3_weaknesses: Vec<OpponentWeakness>,
    pub opposition_instructions: Vec<OppositionInstructionRecord>,
    pub tactical_tweak: TacticalTweakDecision,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpponentWeakness {
    pub title: String,
    pub description: String,
    pub category: String, // "slow_defense" | "nervous_outlet" | "aerial_weakness" | "one_footed_flank" | "flank_vacuum"
    pub target_player_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OppositionInstructionRecord {
    pub player_uid: u32,
    pub player_name: String,
    pub position: String,
    pub tight_marking: String, // "Always" | "Never" | "Default"
    pub trigger_press: String, // "Always" | "Never" | "Default"
    pub tackling: String,      // "Harder" | "Ease Off" | "Default"
    pub show_onto_foot: String,// "Left Foot" | "Right Foot" | "Weaker Foot" | "None"
    pub reasoning: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TacticalTweakDecision {
    pub is_overhaul_recommended: bool,
    pub current_tactic_win_prob: f32,
    pub tweak_tactic_win_prob: f32,
    pub overhaul_formation_name: Option<String>,
    pub overhaul_win_prob: Option<f32>,
    pub recommended_team_instructions: Vec<String>,
    pub overhaul_reasoning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerDevelopmentRecord {
    pub uid: u32,
    pub name: String,
    pub age: u8,
    pub position: String,
    pub ca: u16,
    pub pa: u16,
    pub rpa: u16,
    pub headroom: i16,
    pub health_category: String, // "fast_track" | "needs_guidance" | "danger_slacker"
    pub personality: RawPersonalityMetrics,
    pub competitive_hidden: RawCompetitiveMetrics,
    pub recommended_training_focus: String,
    pub loan_alert: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawPersonalityMetrics {
    pub professionalism: u8,
    pub ambition: u8,
    pub determination: u8,
    pub loyalty: u8,
    pub pressure: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawCompetitiveMetrics {
    pub consistency: u8,
    pub important_matches: u8,
    pub injury_proneness: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MentoringBlueprint {
    pub squad_state: String, // "mentors_available" | "mentor_deficit"
    pub groups: Vec<MentoringGroup>,
    pub transfer_recommendations: Vec<MentorTransferTarget>,
    pub contamination_warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MentoringGroup {
    pub group_name: String,
    pub mentor_name: String,
    pub mentor_uid: u32,
    pub mentor_professionalism: u8,
    pub mentee_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClubSummary {
    pub club_id: u32,
    pub club_name: String,
    pub division: String,
    pub player_count: usize,
    pub avg_ca: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorNationOption {
    pub nation_ptr: u64,
    pub name: String,
    pub code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorClubOption {
    pub club_ptr: u64,
    pub club_id: u32,
    pub name: String,
    pub short_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorRelationEntry {
    pub slot_index: usize,
    pub rel_type: u16,
    pub target_ptr: u64,
    pub target_name: String,
    pub flags: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LivePlayerEditorState {
    pub uid: u32,
    pub person_address: u64,
    pub player_data_base: u64,
    pub full_name: String,
    pub club_name: String,
    pub primary_position: String,
    pub ca: u16,
    pub pa: u16,
    pub condition: u8,
    pub sharpness: u8,
    pub jadedness: i16,
    pub attributes: HashMap<String, u8>,
    pub personality: HashMap<String, u8>,
    pub positions: HashMap<String, u8>,
    pub primary_nation_ptr: u64,
    pub primary_nation_name: String,
    pub second_nationalities: Vec<EditorRelationEntry>,
    pub hgn_nations: Vec<EditorRelationEntry>,
    pub hgc_clubs: Vec<EditorRelationEntry>,
    pub cap_relations: Vec<EditorRelationEntry>,
    pub int_caps: u8,
    pub int_goals: u8,
    pub u21_caps: u8,
    pub u21_goals: u8,
    pub vec1_count: usize,
    pub vec1_capacity: usize,
    pub has_undo: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerEditorPatchPayload {
    pub uid: u32,
    pub hint_person_address: Option<u64>,
    pub ca: Option<u16>,
    pub pa: Option<u16>,
    pub condition: Option<u8>,
    pub sharpness: Option<u8>,
    pub jadedness: Option<i16>,
    pub attributes_patch: Option<HashMap<String, u8>>,
    pub personality_patch: Option<HashMap<String, u8>>,
    pub positions_patch: Option<HashMap<String, u8>>,
    pub int_caps: Option<u8>,
    pub int_goals: Option<u8>,
    pub u21_caps: Option<u8>,
    pub u21_goals: Option<u8>,
    pub primary_nation_ptr: Option<u64>,
    pub second_nation_ptrs: Option<Vec<u64>>,
    pub hgn_nation_ptrs: Option<Vec<u64>>,
    pub hgc_club_ptrs: Option<Vec<u64>>,
    pub clear_foreign_cap_relations: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerEditorPatchResult {
    pub success: bool,
    pub patched_fields_count: u32,
    pub message: String,
    pub state: Option<LivePlayerEditorState>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MentorTransferTarget {
    pub uid: u32,
    pub name: String,
    pub age: u8,
    pub club: String,
    pub professionalism: u8,
    pub estimated_value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayingTimeOption {
    pub code: u8,
    pub label: String,
    pub category: String, // "outfield" | "goalkeeper"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveTransferState {
    pub uid: u32,
    pub person_address: u64,
    pub player_data_base: u64,
    pub full_name: String,
    pub primary_position: String,
    pub is_goalkeeper: bool,
    pub current_club_ptr: u64,
    pub current_club_id: u32,
    pub current_club_name: String,
    pub current_team_ptr: u64,
    pub current_wage_per_week: u32,
    pub contract_expiry: Option<String>,
    pub is_on_loan: bool,
    pub loan_club_ptr: Option<u64>,
    pub loan_club_name: Option<String>,
    pub loan_end_date: Option<String>,
    pub loan_playing_monthly_fee: Option<i32>,
    pub loan_unused_monthly_fee: Option<i32>,
    pub loan_agreed_playing_time: Option<u8>,
    pub in_game_date: String,
    pub in_game_iso_date: Option<String>,
    pub loan_end_options: Vec<LoanEndDateOption>,
    pub playing_time_options: Vec<PlayingTimeOption>,
    pub has_transfer_undo: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PermanentTransferPayload {
    pub uid: u32,
    pub hint_person_address: Option<u64>,
    pub destination_club_ptr: u64,
    pub transfer_fee: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoanTransferPayload {
    pub uid: u32,
    pub hint_person_address: Option<u64>,
    pub destination_club_ptr: u64,
    pub playing_monthly_fee: i32,
    pub unused_monthly_fee: i32,
    pub agreed_playing_time: u8,
    pub loan_end_option: String, // "winter_window" | "end_of_season"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferActionResult {
    pub success: bool,
    pub action: String,
    pub message: String,
    pub state: Option<LiveTransferState>,
}

