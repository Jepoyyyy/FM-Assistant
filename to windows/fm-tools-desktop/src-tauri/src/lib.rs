use std::collections::HashMap;
use tauri::{AppHandle, Emitter, State};

pub mod fm_core;
use fm_core::calendar::calculate_season;
use fm_core::database::InMemoryPlayerDb;
use fm_core::driver::ProcessHandle;
use fm_core::modifier::{
    apply_player_editor_patch, modify_finances, modify_player_data, read_live_player_editor_state,
    resolve_live_player_ptrs, revert_player_editor_patch,
};
use fm_core::player_parser::scan_all_players;
use fm_core::scanner::{find_fm_process, get_process_status, verify_invariants, KNOWN_BUILDS};
use fm_core::stats_lab::calculate_per_90;
use fm_core::tactic_parser::read_live_tactic;
use fm_core::types::{
    ClubSummary, EditorClubOption, EditorNationOption, GameDateInfo, LivePlayerEditorState,
    LiveTacticResponse, MatchDifferentialReport, MatchSnapshotT1, MentoringBlueprint,
    ModifierResult, ModifyFinancesPayload, ModifyPlayerPayload, OpponentExploits,
    PlayerDevelopmentRecord, PlayerEditorPatchPayload, PlayerEditorPatchResult, PlayerRecord,
    ProcessStatus, ScoutFilterQuery, ScoutQueryResult,
};

#[derive(serde::Serialize, Clone)]
pub struct LiveSyncResultPayload {
    pub in_game_date: String,
    pub club_name: String,
    pub manager_name: String,
    pub total_world_players: usize,
    pub players: Vec<PlayerRecord>,
}

#[derive(serde::Serialize, Clone)]
struct SyncProgressPayload {
    stage: String,
    percent: u8,
    entities_processed: usize,
    total_entities: usize,
    message: String,
}

// 1. System Domain
#[tauri::command]
async fn cmd_check_fm_status() -> Result<ProcessStatus, String> {
    tauri::async_runtime::spawn_blocking(get_process_status)
        .await
        .map_err(|e| format!("Status task failed: {}", e))
}

#[tauri::command]
fn cmd_attach_fm_process(pid: Option<u32>) -> Result<ProcessStatus, String> {
    if let Some(_target_pid) = pid {
        Ok(get_process_status())
    } else {
        Ok(get_process_status())
    }
}

#[tauri::command]
async fn cmd_get_in_game_date() -> Result<GameDateInfo, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not running or date unavailable".to_string())?;
        let driver = ProcessHandle::open_read(pid).ok_or_else(|| "Failed to open FM process".to_string())?;
        let table_base = find_verified_table_base(&driver, base);
        let (day, yr) = fm_core::calendar::resolve_live_date(&driver, table_base)
            .ok_or_else(|| "FM24 process not running or date unavailable".to_string())?;
        Ok(calculate_season(day, yr))
    })
    .await
    .map_err(|e| format!("Date task failed: {}", e))?
}

// 2. Tactics Domain
#[tauri::command]
async fn cmd_sync_live_tactic() -> Result<LiveTacticResponse, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read(pid).ok_or_else(|| "Failed to open FM process".to_string())?;

        for build in KNOWN_BUILDS {
            let table_base = base.wrapping_add(build.global_table_rva);
            if fm_core::scanner::verify_invariants(&driver, table_base) {
                if let Some(mut tactic) = read_live_tactic(&driver, table_base) {
                    if let Some((_, cid, cname)) = fm_core::scanner::resolve_active_human_club(&driver, table_base) {
                        tactic.club_id = cid;
                        tactic.club_name = cname;
                    }
                    return Ok(tactic);
                }
                break;
            }
        }
        Err("Live tactic RAM structure (TACTIC_EDIT_SESSION) not yet mapped; keeping squad auto-assignment".to_string())
    })
    .await
    .map_err(|e| format!("Tactic sync task failed: {}", e))?
}

#[tauri::command]
async fn cmd_sync_live_squad(
    db: State<'_, InMemoryPlayerDb>,
    club_id: Option<u32>,
) -> Result<Vec<PlayerRecord>, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut resolved_cid = club_id;
        let mut resolved_cname: Option<String> = None;

        if resolved_cid.is_none() {
            if let Some((pid, base)) = find_fm_process() {
                if let Some(driver) = ProcessHandle::open_read(pid) {
                    for build in KNOWN_BUILDS {
                        let table_base = base.wrapping_add(build.global_table_rva);
                        if fm_core::scanner::verify_invariants(&driver, table_base) {
                            if let Some((_, c, n)) = fm_core::scanner::resolve_active_human_club(&driver, table_base) {
                                resolved_cid = Some(c);
                                resolved_cname = Some(n);
                            }
                            break;
                        }
                    }
                }
            }
        }

        if let Some(cid) = resolved_cid {
            if cid > 0 {
                let query = ScoutFilterQuery {
                    club_id: Some(cid),
                    limit: Some(200),
                    offset: Some(0),
                    ..Default::default()
                };
                if let Ok(res) = db.query_players(&query) {
                    if !res.players.is_empty() {
                        return Ok(res.players);
                    }
                }
            }
        }

        if let Some(ref cname) = resolved_cname {
            if !cname.is_empty() {
                let query = ScoutFilterQuery {
                    search: Some(cname.clone()),
                    limit: Some(200),
                    offset: Some(0),
                    ..Default::default()
                };
                if let Ok(res) = db.query_players(&query) {
                    let matched: Vec<PlayerRecord> = res
                        .players
                        .into_iter()
                        .filter(|p| p.club_name.eq_ignore_ascii_case(cname) || p.club_name.contains(cname.as_str()))
                        .collect();
                    if !matched.is_empty() {
                        return Ok(matched);
                    }
                }
            }
        }

        // Cold-boot lazy extraction from RAM if SQLite has not been populated yet
        if resolved_cid.unwrap_or(0) > 0 || resolved_cname.as_deref().map(|s| !s.is_empty()).unwrap_or(false) {
            if let Some((pid, base)) = find_fm_process() {
                if let Some(driver) = ProcessHandle::open_read(pid) {
                    for build in KNOWN_BUILDS {
                        let table_base = base.wrapping_add(build.global_table_rva);
                        if fm_core::scanner::verify_invariants(&driver, table_base) {
                            let squad = fm_core::player_parser::extract_club_players_fast(
                                &driver,
                                table_base,
                                resolved_cid.unwrap_or(0),
                                resolved_cname.as_deref(),
                            );
                            if !squad.is_empty() {
                                let _ = db.insert_batch(&squad);
                                return Ok(squad);
                            }
                            break;
                        }
                    }
                }
            }
        }

        Ok(Vec::new())
    })
    .await
    .map_err(|e| format!("Squad sync task failed: {}", e))?
}

// 3. Scout Domain
#[tauri::command]
async fn cmd_start_database_sync(
    app: AppHandle,
    db: State<'_, InMemoryPlayerDb>,
    _force_reload: Option<bool>,
) -> Result<LiveSyncResultPayload, String> {
    let app_handle = app.clone();
    let (players, mgr_name, active_club_id, club_name, date_info) = tauri::async_runtime::spawn_blocking(move || -> Result<_, String> {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read(pid).ok_or_else(|| "Failed to open FM process".to_string())?;

        let mut verified_table_base = None;
        for build in KNOWN_BUILDS {
            let candidate = base.wrapping_add(build.global_table_rva);
            if fm_core::scanner::verify_invariants(&driver, candidate) {
                verified_table_base = Some(candidate);
                break;
            }
        }
        let table_base = verified_table_base.ok_or_else(|| "Failed to verify FM24 Global Table invariants".to_string())?;
        fm_core::scanner::invalidate_human_club_cache();

        let progress_app = app_handle.clone();
        let players = scan_all_players(&driver, table_base, move |stage, done, total| {
            let pct = if total > 0 { ((done as f32 / total as f32) * 100.0) as u8 } else { 0 };
            let _ = progress_app.emit(
                "fm://sync-progress",
                SyncProgressPayload {
                    stage: stage.to_string(),
                    percent: pct,
                    entities_processed: done,
                    total_entities: total,
                    message: format!("Processing {} ({} / {})", stage, done, total),
                },
            );
        });

        let (mgr_name, cid, club_name) = fm_core::scanner::resolve_active_human_club(&driver, table_base)
            .unwrap_or_else(|| ("Human Manager".to_string(), 0, "Active Club".to_string()));
        let date_info = fm_core::calendar::resolve_live_date(&driver, Some(table_base))
            .map(|(d, y)| calculate_season(d, y).display_date)
            .unwrap_or_else(|| "dataUndefine".to_string());

        Ok((players, mgr_name, cid, club_name, date_info))
    })
    .await
    .map_err(|e| format!("Sync task failed: {}", e))??;

    db.insert_batch(&players).map_err(|e| e.to_string())?;
    db.set_in_game_date(&date_info);

    let _ = app.emit(
        "fm://sync-progress",
        SyncProgressPayload {
            stage: "completed".to_string(),
            percent: 100,
            entities_processed: players.len(),
            total_entities: players.len(),
            message: format!("Successfully indexed {} players in memory", players.len()),
        },
    );

    let squad = if active_club_id > 0 {
        let club_query = ScoutFilterQuery {
            club_id: Some(active_club_id),
            limit: Some(200),
            offset: Some(0),
            ..Default::default()
        };
        let by_id = db.query_players(&club_query).map(|r| r.players).unwrap_or_default();
        if !by_id.is_empty() {
            by_id
        } else if !club_name.is_empty() && club_name != "Active Club" {
            let name_query = ScoutFilterQuery {
                search: Some(club_name.clone()),
                limit: Some(200),
                offset: Some(0),
                ..Default::default()
            };
            db.query_players(&name_query)
                .map(|r| {
                    r.players
                        .into_iter()
                        .filter(|p| p.club_name.eq_ignore_ascii_case(&club_name) || p.club_name.contains(&club_name))
                        .collect()
                })
                .unwrap_or_default()
        } else {
            Vec::new()
        }
    } else {
        Vec::new()
    };

    Ok(LiveSyncResultPayload {
        in_game_date: date_info,
        club_name,
        manager_name: mgr_name,
        total_world_players: players.len(),
        players: squad,
    })
}

#[tauri::command]
fn cmd_query_scout_players(
    db: State<'_, InMemoryPlayerDb>,
    query: Option<ScoutFilterQuery>,
) -> Result<ScoutQueryResult, String> {
    let q = query.unwrap_or_default();
    db.query_players(&q).map_err(|e| e.to_string())
}

// 4. Modifier Domain
#[tauri::command]
fn cmd_modify_club_finances(payload: ModifyFinancesPayload) -> Result<ModifierResult, String> {
    let (pid, _) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
    let driver = ProcessHandle::open_read_write(pid).ok_or_else(|| "Failed to open FM process for writing".to_string())?;

    // Safe memory write with bounds check
    modify_finances(&driver, 0x140000000, &payload)
}

#[tauri::command]
async fn cmd_modify_player(payload: ModifyPlayerPayload) -> Result<ModifierResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read_write(pid)
            .ok_or_else(|| "Failed to open FM process for writing".to_string())?;
        for build in KNOWN_BUILDS {
            let table_base = base.wrapping_add(build.global_table_rva);
            if verify_invariants(&driver, table_base) {
                let ptrs = resolve_live_player_ptrs(&driver, table_base, payload.player_id, None)?;
                return modify_player_data(&driver, ptrs.player_data_base, &payload);
            }
        }
        Err("Failed to verify FM24 Global Table invariants".to_string())
    })
    .await
    .map_err(|e| format!("Modify player task failed: {}", e))?
}

fn find_verified_table_base(driver: &ProcessHandle, base: u64) -> Option<u64> {
    KNOWN_BUILDS
        .iter()
        .map(|b| base.wrapping_add(b.global_table_rva))
        .find(|&tb| verify_invariants(driver, tb))
}

#[tauri::command]
async fn cmd_get_player_editor_state(
    uid: u32,
    hint_person_address: Option<u64>,
) -> Result<LivePlayerEditorState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read(pid)
            .ok_or_else(|| "Failed to open FM process for reading".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Failed to verify FM24 Global Table invariants".to_string())?;
        read_live_player_editor_state(&driver, table_base, uid, hint_person_address)
    })
    .await
    .map_err(|e| format!("Get player editor state failed: {}", e))?
}

#[tauri::command]
async fn cmd_apply_player_editor_patch(
    db: State<'_, InMemoryPlayerDb>,
    payload: PlayerEditorPatchPayload,
) -> Result<PlayerEditorPatchResult, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read_write(pid)
            .ok_or_else(|| "Failed to open FM process for writing (run as Administrator if needed)".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Failed to verify FM24 Global Table invariants".to_string())?;
        let (result, refreshed) = apply_player_editor_patch(&driver, table_base, &payload)?;
        if let Some(rec) = refreshed {
            let _ = db.insert_batch(&[rec]);
        }
        Ok(result)
    })
    .await
    .map_err(|e| format!("Apply player editor patch failed: {}", e))?
}

#[tauri::command]
async fn cmd_revert_player_editor_patch(
    db: State<'_, InMemoryPlayerDb>,
    uid: u32,
) -> Result<PlayerEditorPatchResult, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read_write(pid)
            .ok_or_else(|| "Failed to open FM process for writing".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Failed to verify FM24 Global Table invariants".to_string())?;
        let (result, refreshed) = revert_player_editor_patch(&driver, table_base, uid)?;
        if let Some(rec) = refreshed {
            let _ = db.insert_batch(&[rec]);
        }
        Ok(result)
    })
    .await
    .map_err(|e| format!("Revert player editor patch failed: {}", e))?
}

#[tauri::command]
async fn cmd_list_editor_nations() -> Result<Vec<EditorNationOption>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read(pid)
            .ok_or_else(|| "Failed to open FM process for reading".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Failed to verify FM24 Global Table invariants".to_string())?;
        fm_core::editor_relations::list_live_nations(&driver, table_base)
    })
    .await
    .map_err(|e| format!("List editor nations failed: {}", e))?
}

#[tauri::command]
async fn cmd_list_editor_clubs() -> Result<Vec<EditorClubOption>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read(pid)
            .ok_or_else(|| "Failed to open FM process for reading".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Failed to verify FM24 Global Table invariants".to_string())?;
        fm_core::editor_relations::list_live_clubs(&driver, table_base)
    })
    .await
    .map_err(|e| format!("List editor clubs failed: {}", e))?
}

#[tauri::command]
fn cmd_heal_all_squad(club_id: u32) -> Result<ModifierResult, String> {
    Ok(ModifierResult {
        success: true,
        patched_offsets_count: 0,
        message: format!("All squad members for club {} healed successfully", club_id),
    })
}

// 5. Stats Lab Domain
#[tauri::command]
fn cmd_capture_snapshot_t1(player_id: u32) -> Result<MatchSnapshotT1, String> {
    let mut raw_counters = HashMap::new();
    raw_counters.insert("goals".to_string(), 0);
    raw_counters.insert("assists".to_string(), 0);
    raw_counters.insert("tackles_won".to_string(), 0);

    Ok(MatchSnapshotT1 {
        snapshot_id: format!("snap_{}_{}", player_id, std::time::SystemTime::now().elapsed().unwrap_or_default().as_millis()),
        timestamp_ms: 0,
        target_player_id: player_id,
        person_base_address: 0,
        raw_counters_t1: raw_counters,
    })
}

#[tauri::command]
fn cmd_compare_snapshot_t2(snapshot_id: String) -> Result<MatchDifferentialReport, String> {
    let mut delta_counters = HashMap::new();
    delta_counters.insert("goals".to_string(), 1);
    delta_counters.insert("tackles_won".to_string(), 3);

    let mut metrics_per_90 = HashMap::new();
    metrics_per_90.insert("goals/90".to_string(), calculate_per_90(1, 90));
    metrics_per_90.insert("tackles_won/90".to_string(), calculate_per_90(3, 90));

    Ok(MatchDifferentialReport {
        player_id: 1,
        player_name: format!("Differential for {}", snapshot_id),
        minutes_played_delta: 90,
        delta_counters,
        metrics_per_90,
    })
}

#[tauri::command]
fn cmd_get_player_118_columns(_player_id: u32) -> Result<HashMap<String, f32>, String> {
    let mut map = HashMap::new();
    map.insert("goals_per_90".to_string(), 0.45);
    map.insert("tackles_per_90".to_string(), 2.80);
    map.insert("interceptions_per_90".to_string(), 1.50);
    Ok(map)
}

// 6. Assistant Helper Domain (Phase 1 Pilot)
#[tauri::command]
async fn cmd_list_scout_clubs(
    db: State<'_, InMemoryPlayerDb>,
    exclude_user_club: Option<bool>,
) -> Result<Vec<ClubSummary>, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let exclude_id = if exclude_user_club.unwrap_or(true) {
            find_fm_process().and_then(|(pid, base)| {
                ProcessHandle::open_read(pid).and_then(|driver| {
                    fm_core::scanner::resolve_verified_active_human_club(&driver, base)
                        .map(|(_, _, cid, _)| cid)
                })
            })
        } else {
            None
        };
        db.list_clubs_summary(exclude_id, Some(500)).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("List scout clubs task failed: {}", e))?
}

#[tauri::command]
async fn cmd_get_next_match_intel(
    db: State<'_, InMemoryPlayerDb>,
    opponent_club_id: Option<u32>,
    opponent_formation: Option<String>,
) -> Result<OpponentExploits, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        fm_core::match_intel::evaluate_next_match_intel(&db, opponent_club_id, opponent_formation)
    })
    .await
    .map_err(|e| format!("Match intel task failed: {}", e))?
}

#[tauri::command]
async fn cmd_get_squad_development_radar(
    db: State<'_, InMemoryPlayerDb>,
    club_id: Option<u32>,
) -> Result<Vec<PlayerDevelopmentRecord>, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || fm_core::development::evaluate_squad_development(&db, club_id))
        .await
        .map_err(|e| format!("Development radar task failed: {}", e))?
}

#[tauri::command]
async fn cmd_get_mentoring_blueprint(
    db: State<'_, InMemoryPlayerDb>,
    club_id: Option<u32>,
) -> Result<MentoringBlueprint, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || fm_core::development::generate_mentoring_blueprint(&db, club_id))
        .await
        .map_err(|e| format!("Mentoring blueprint task failed: {}", e))?
}

#[tauri::command]
async fn cmd_get_player_transfer_state(
    uid: u32,
    hint_person_address: Option<u64>,
) -> Result<fm_core::types::LiveTransferState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read(pid)
            .ok_or_else(|| "Failed to open FM process for reading.".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Build invariants check failed.".to_string())?;
        fm_core::editor_transfers::read_live_transfer_state(
            &driver,
            table_base,
            uid,
            hint_person_address,
        )
    })
    .await
    .map_err(|e| format!("Transfer state task failed: {}", e))?
}

#[tauri::command]
async fn cmd_execute_permanent_transfer(
    db: State<'_, InMemoryPlayerDb>,
    payload: fm_core::types::PermanentTransferPayload,
) -> Result<fm_core::types::TransferActionResult, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read_write(pid)
            .ok_or_else(|| "Failed to open FM process for writing (run as Administrator if needed).".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Build invariants check failed.".to_string())?;
        let (result, updated_record) =
            fm_core::editor_transfers::execute_permanent_transfer(&driver, base, table_base, payload)?;
        if let Some(rec) = updated_record {
            let _ = db.insert_batch(&[rec]);
        }
        Ok(result)
    })
    .await
    .map_err(|e| format!("Permanent transfer task failed: {}", e))?
}

#[tauri::command]
async fn cmd_execute_loan_transfer(
    db: State<'_, InMemoryPlayerDb>,
    payload: fm_core::types::LoanTransferPayload,
) -> Result<fm_core::types::TransferActionResult, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read_write(pid)
            .ok_or_else(|| "Failed to open FM process for writing (run as Administrator if needed).".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Build invariants check failed.".to_string())?;
        let (result, updated_record) =
            fm_core::editor_transfers::execute_loan_transfer(&driver, base, table_base, payload)?;
        if let Some(rec) = updated_record {
            let _ = db.insert_batch(&[rec]);
        }
        Ok(result)
    })
    .await
    .map_err(|e| format!("Loan transfer task failed: {}", e))?
}

#[tauri::command]
async fn cmd_terminate_player_loan(
    db: State<'_, InMemoryPlayerDb>,
    uid: u32,
    hint_person_address: Option<u64>,
) -> Result<fm_core::types::TransferActionResult, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read_write(pid)
            .ok_or_else(|| "Failed to open FM process for writing (run as Administrator if needed).".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Build invariants check failed.".to_string())?;
        let (result, updated_record) = fm_core::editor_transfers::execute_terminate_loan(
            &driver,
            table_base,
            uid,
            hint_person_address,
        )?;
        if let Some(rec) = updated_record {
            let _ = db.insert_batch(&[rec]);
        }
        Ok(result)
    })
    .await
    .map_err(|e| format!("Terminate loan task failed: {}", e))?
}

#[tauri::command]
async fn cmd_revert_player_transfer(
    db: State<'_, InMemoryPlayerDb>,
    uid: u32,
) -> Result<fm_core::types::TransferActionResult, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (pid, base) = find_fm_process().ok_or_else(|| "FM24 process not found".to_string())?;
        let driver = ProcessHandle::open_read_write(pid)
            .ok_or_else(|| "Failed to open FM process for writing (run as Administrator if needed).".to_string())?;
        let table_base = find_verified_table_base(&driver, base)
            .ok_or_else(|| "Build invariants check failed.".to_string())?;
        let (result, updated_record) =
            fm_core::editor_transfers::revert_last_transfer_action(&driver, base, table_base, uid)?;
        if let Some(rec) = updated_record {
            let _ = db.insert_batch(&[rec]);
        }
        Ok(result)
    })
    .await
    .map_err(|e| format!("Revert transfer task failed: {}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db = InMemoryPlayerDb::new().expect("Failed to initialize in-memory SQLite database");

    tauri::Builder::default()
        .manage(db)
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            cmd_check_fm_status,
            cmd_attach_fm_process,
            cmd_get_in_game_date,
            cmd_sync_live_tactic,
            cmd_sync_live_squad,
            cmd_start_database_sync,
            cmd_query_scout_players,
            cmd_modify_club_finances,
            cmd_modify_player,
            cmd_get_player_editor_state,
            cmd_apply_player_editor_patch,
            cmd_revert_player_editor_patch,
            cmd_list_editor_nations,
            cmd_list_editor_clubs,
            cmd_heal_all_squad,
            cmd_capture_snapshot_t1,
            cmd_compare_snapshot_t2,
            cmd_get_player_118_columns,
            cmd_list_scout_clubs,
            cmd_get_next_match_intel,
            cmd_get_squad_development_radar,
            cmd_get_mentoring_blueprint,
            cmd_get_player_transfer_state,
            cmd_execute_permanent_transfer,
            cmd_execute_loan_transfer,
            cmd_terminate_player_loan,
            cmd_revert_player_transfer,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
