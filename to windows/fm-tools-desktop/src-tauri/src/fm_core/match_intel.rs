use super::database::InMemoryPlayerDb;
use super::scanner::{find_fm_process, KNOWN_BUILDS};
use super::driver::ProcessHandle;
use super::types::{
    OpponentExploits, OpponentWeakness, OppositionInstructionRecord, PlayerRecord,
    ScoutFilterQuery, TacticalTweakDecision,
};

/// Evaluates the 5 vulnerability vectors from opponent starting players.
pub fn evaluate_vulnerabilities(
    opponent_players: &[PlayerRecord],
    opponent_formation: &str,
    user_strikers: &[PlayerRecord],
) -> Vec<OpponentWeakness> {
    let mut weaknesses = Vec::new();

    // 1. Slow defenders check: Opponent CBs or FBs with Pace <= 11 or Pace Gap vs Striker >= 4
    let user_max_pace = user_strikers
        .iter()
        .map(|s| s.attributes.get("pace").copied().unwrap_or(12))
        .max()
        .unwrap_or(14);

    for p in opponent_players {
        let is_cb = p.positions.iter().any(|pos| pos.position == "DC" && pos.rating >= 15);
        let is_fb = p.positions.iter().any(|pos| (pos.position == "DR" || pos.position == "DL") && pos.rating >= 15);

        if is_cb || is_fb {
            let pace = p.attributes.get("pace").copied().unwrap_or(12);
            if pace <= 11 || (user_max_pace >= pace + 4) {
                weaknesses.push(OpponentWeakness {
                    title: format!("Slow Defender: {}", p.full_name),
                    description: format!(
                        "Defender possesses low pace ({}/20) creating a severe vulnerability behind the defensive line against quick forwards (Pace gap: {}).",
                        pace, user_max_pace.saturating_sub(pace)
                    ),
                    category: "slow_defense".to_string(),
                    target_player_name: Some(p.full_name.clone()),
                });
                break; // One primary slow defender alert is sufficient for top 3
            }
        }
    }

    // 2. Pressing Blunder (Nervous Outlet): CB or DM with Composure <= 10 or First Touch <= 10
    for p in opponent_players {
        let is_cb_or_dm = p.positions.iter().any(|pos| (pos.position == "DC" || pos.position == "DM") && pos.rating >= 15);
        if is_cb_or_dm {
            let composure = p.attributes.get("composure").copied().unwrap_or(12);
            let first_touch = p.attributes.get("firstTouch").copied().unwrap_or(12);
            if composure <= 10 || first_touch <= 10 {
                weaknesses.push(OpponentWeakness {
                    title: format!("Pressing Blunder Outlet: {}", p.full_name),
                    description: format!(
                        "Central defender/holding mid displays fragile composure ({}/20) and first touch ({}/20). Highly susceptible to aggressive pressing triggers.",
                        composure, first_touch
                    ),
                    category: "nervous_outlet".to_string(),
                    target_player_name: Some(p.full_name.clone()),
                });
                break;
            }
        }
    }

    // 3. Aerial Mismatch: Opponent CB Jumping Reach <= 12 vs user target striker Jumping Reach >= 14
    let user_max_jump = user_strikers
        .iter()
        .map(|s| s.attributes.get("jumpingReach").or_else(|| s.attributes.get("heading")).copied().unwrap_or(12))
        .max()
        .unwrap_or(15);

    if user_max_jump >= 14 {
        for p in opponent_players {
            let is_cb = p.positions.iter().any(|pos| pos.position == "DC" && pos.rating >= 15);
            if is_cb {
                let jump = p.attributes.get("jumpingReach").or_else(|| p.attributes.get("heading")).copied().unwrap_or(11);
                if jump <= 12 {
                    weaknesses.push(OpponentWeakness {
                        title: format!("Aerial Vulnerability: {}", p.full_name),
                        description: format!(
                            "Centre-back jumping reach ({}/20) is inferior to attacking aerial threat ({}/20). Prime target for floated deliveries.",
                            jump, user_max_jump
                        ),
                        category: "aerial_weakness".to_string(),
                        target_player_name: Some(p.full_name.clone()),
                    });
                    break;
                }
            }
        }
    }

    // 4. One-Footed Flank: Winger/FB dominant on one foot
    for p in opponent_players {
        let is_wide = p.positions.iter().any(|pos| {
            (pos.position == "AML" || pos.position == "AMR" || pos.position == "ML" || pos.position == "MR" || pos.position == "DL" || pos.position == "DR")
                && pos.rating >= 15
        });

        if is_wide {
            let right = p.right_foot;
            let left = p.left_foot;
            if right >= 16 && left <= 9 {
                weaknesses.push(OpponentWeakness {
                    title: format!("One-Footed Right: {}", p.full_name),
                    description: format!(
                        "Wide player heavily reliant on right foot ({}/20 vs left {}/20). Show onto left foot to eliminate crossing danger.",
                        right, left
                    ),
                    category: "one_footed_flank".to_string(),
                    target_player_name: Some(p.full_name.clone()),
                });
                break;
            } else if left >= 16 && right <= 9 {
                weaknesses.push(OpponentWeakness {
                    title: format!("One-Footed Left: {}", p.full_name),
                    description: format!(
                        "Wide player heavily reliant on left foot ({}/20 vs right {}/20). Show onto right foot to eliminate cut-inside angles.",
                        left, right
                    ),
                    category: "one_footed_flank".to_string(),
                    target_player_name: Some(p.full_name.clone()),
                });
                break;
            }
        }
    }

    // 5. Flank Vacuum: Narrow formation without natural wingers
    let is_narrow_formation = opponent_formation.contains("Narrow")
        || opponent_formation.contains("Diamond")
        || opponent_formation.contains("4-3-1-2")
        || opponent_formation.contains("5-3-2");

    if is_narrow_formation {
        weaknesses.push(OpponentWeakness {
            title: "Flank Vacuum (Narrow Shape)".to_string(),
            description: "Opponent formation lacks wide midfielders or wingers, leaving full-backs isolated against overloads.".to_string(),
            category: "flank_vacuum".to_string(),
            target_player_name: None,
        });
    }

    weaknesses.truncate(3);
    weaknesses
}

/// Generates player-specific Opposition Instructions (OIs) with tactical reasoning.
pub fn generate_opposition_instructions(opponent_players: &[PlayerRecord]) -> Vec<OppositionInstructionRecord> {
    let mut ois = Vec::new();

    for p in opponent_players {
        let mut tight_marking = "Default".to_string();
        let mut trigger_press = "Default".to_string();
        let mut tackling = "Default".to_string();
        let mut show_onto_foot = "None".to_string();
        let mut reasons = Vec::new();

        let is_cb = p.positions.iter().any(|pos| pos.position == "DC" && pos.rating >= 15);
        let is_dm = p.positions.iter().any(|pos| pos.position == "DM" && pos.rating >= 15);
        let is_amc_mc = p.positions.iter().any(|pos| (pos.position == "AMC" || pos.position == "MC") && pos.rating >= 15);

        let composure = p.attributes.get("composure").copied().unwrap_or(12);
        let first_touch = p.attributes.get("firstTouch").copied().unwrap_or(12);
        let vision = p.attributes.get("vision").copied().unwrap_or(12);
        let passing = p.attributes.get("passing").copied().unwrap_or(12);
        let bravery = p.attributes.get("bravery").copied().unwrap_or(12);
        let injury_proneness = p.attributes.get("injuryProneness").copied().unwrap_or(10);

        // Rule 1: Nervous Outlet (CB/DM with composure <= 10 or first touch <= 10)
        if (is_cb || is_dm) && (composure <= 10 || first_touch <= 10) {
            trigger_press = "Always".to_string();
            reasons.push("Punish low composure/first touch in backline; force hurried clearances".to_string());
        }

        // Rule 2: Creative Maestro (AMC/MC with vision >= 14, passing >= 14, composure >= 13)
        if is_amc_mc && vision >= 14 && passing >= 14 && composure >= 13 {
            tight_marking = "Always".to_string();
            reasons.push("Deny time and space to primary playmaker to sever passing channels".to_string());
        }

        // Rule 3: Fragile / Low Bravery (Bravery <= 8 or InjuryProneness >= 14)
        if bravery <= 8 || injury_proneness >= 14 {
            tackling = "Harder".to_string();
            reasons.push("Exploit low bravery/injury hesitation in 50-50 duels".to_string());
        }

        // Rule 4: One-Footed Winger/FB
        if p.right_foot >= 16 && p.left_foot <= 9 {
            show_onto_foot = "Left Foot".to_string();
            reasons.push("Force onto weaker left foot to spoil crossing/shooting accuracy".to_string());
        } else if p.left_foot >= 16 && p.right_foot <= 9 {
            show_onto_foot = "Right Foot".to_string();
            reasons.push("Force onto weaker right foot to neutralize cutting inside".to_string());
        }

        let reasoning = if reasons.is_empty() {
            "Standard positional coverage to maintain team defensive shape.".to_string()
        } else {
            reasons.join("; ")
        };

        let pos_str = p.positions.iter().max_by_key(|pos| pos.rating).map(|pos| pos.position.as_str()).unwrap_or("M/AM");

        ois.push(OppositionInstructionRecord {
            player_uid: p.id,
            player_name: p.full_name.clone(),
            position: pos_str.to_string(),
            tight_marking,
            trigger_press,
            tackling,
            show_onto_foot,
            reasoning,
        });
    }

    ois
}

/// Evaluates hybrid tactical decisions (Surgical micro-tweaks vs Structural Overhaul Alert).
pub fn evaluate_tactical_tweak(
    weaknesses: &[OpponentWeakness],
    current_win_prob: f32,
    tweak_win_prob: f32,
    overhaul_win_prob: f32,
    overhaul_formation: Option<&str>,
    overhaul_reason: Option<&str>,
) -> TacticalTweakDecision {
    let delta_basis_points = ((overhaul_win_prob - tweak_win_prob) * 10000.0).round();
    let is_overhaul_recommended = delta_basis_points >= 1500.0; // 15.00% threshold

    let mut recommended_tis = Vec::new();
    for w in weaknesses {
        match w.category.as_str() {
            "slow_defense" => {
                if !recommended_tis.contains(&"Pass Into Space".to_string()) {
                    recommended_tis.push("Pass Into Space".to_string());
                }
            }
            "aerial_weakness" => {
                if !recommended_tis.contains(&"Float Crosses".to_string()) {
                    recommended_tis.push("Float Crosses".to_string());
                }
            }
            "flank_vacuum" => {
                if !recommended_tis.contains(&"Focus Play Down Flanks".to_string()) {
                    recommended_tis.push("Focus Play Down Flanks".to_string());
                }
            }
            _ => {}
        }
    }

    if recommended_tis.is_empty() {
        recommended_tis.push("Work Ball Into Box".to_string());
    }

    TacticalTweakDecision {
        is_overhaul_recommended,
        current_tactic_win_prob: (current_win_prob * 100.0).round() / 100.0,
        tweak_tactic_win_prob: (tweak_win_prob * 100.0).round() / 100.0,
        overhaul_formation_name: if is_overhaul_recommended {
            overhaul_formation.map(|s| s.to_string())
        } else {
            None
        },
        overhaul_win_prob: if is_overhaul_recommended {
            Some((overhaul_win_prob * 100.0).round() / 100.0)
        } else {
            None
        },
        recommended_team_instructions: recommended_tis,
        overhaul_reasoning: if is_overhaul_recommended {
            overhaul_reason.map(|s| s.to_string())
        } else {
            None
        },
    }
}

/// Resolves the upcoming match intel and opponent exploits end-to-end.
pub fn evaluate_next_match_intel(db: &InMemoryPlayerDb) -> Result<OpponentExploits, String> {
    // 1. Resolve human manager and user club dynamically
    let mut resolved_user_club_id = None;

    if let Some((pid, base)) = find_fm_process() {
        if let Some(driver) = ProcessHandle::open_read(pid) {
            for build in KNOWN_BUILDS {
                let table_base = base.wrapping_add(build.global_table_rva);
                if let Some((_mgr, cid, _cname)) = super::scanner::resolve_active_human_club(&driver, table_base) {
                    resolved_user_club_id = Some(cid);
                    break;
                }
            }
        }
    }

    let user_club_id = resolved_user_club_id
        .or_else(|| db.get_dominant_club_id().ok())
        .unwrap_or(1);

    // 2. Query user club players & strikers for pace/aerial gap calculation
    let user_query = ScoutFilterQuery {
        club_id: Some(user_club_id),
        limit: Some(25),
        ..Default::default()
    };
    let mut user_players = db.query_players(&user_query).map(|r| r.players).unwrap_or_default();
    if user_players.is_empty() {
        if let Some((pid, base)) = find_fm_process() {
            if let Some(driver) = ProcessHandle::open_read(pid) {
                for build in KNOWN_BUILDS {
                    let table_base = base.wrapping_add(build.global_table_rva);
                    let club_name_opt = super::scanner::resolve_active_human_club(&driver, table_base).map(|(_, _, cn)| cn);
                    user_players = super::player_parser::extract_club_players_fast(&driver, table_base, user_club_id, club_name_opt.as_deref());
                    if !user_players.is_empty() {
                        let _ = db.insert_batch(&user_players);
                        break;
                    }
                }
            }
        }
    }
    let user_strikers: Vec<PlayerRecord> = user_players
        .iter()
        .filter(|p| p.positions.iter().any(|pos| pos.position == "STC" && pos.rating >= 15))
        .cloned()
        .collect();

    // 3. Resolve opponent club (distinct from user club)
    let (opponent_club_id, mut opponent_club_name) = match db.get_distinct_club_excluding(user_club_id) {
        Ok((cid, cname)) => (cid, cname),
        Err(_) => (0, String::new()),
    };
    let opponent_formation = "4-3-3 DM Wide".to_string();

    let query = ScoutFilterQuery {
        club_id: if opponent_club_id > 0 { Some(opponent_club_id) } else { None },
        limit: Some(18),
        ..Default::default()
    };
    let mut opponent_players = if opponent_club_id > 0 {
        db.query_players(&query).map(|r| r.players).unwrap_or_default()
    } else {
        Vec::new()
    };

    if opponent_players.is_empty() {
        if let Some((pid, base)) = find_fm_process() {
            if let Some(driver) = ProcessHandle::open_read(pid) {
                for build in KNOWN_BUILDS {
                    let table_base = base.wrapping_add(build.global_table_rva);
                    let rivals = super::player_parser::extract_club_players_fast(&driver, table_base, 0, Some("Marseille"));
                    if !rivals.is_empty() {
                        opponent_club_name = "Olympique de Marseille".to_string();
                        opponent_players = rivals;
                        let _ = db.insert_batch(&opponent_players);
                        break;
                    }
                }
            }
        }
    }

    if opponent_players.is_empty() {
        return Ok(OpponentExploits {
            club_id: 0,
            club_name: if user_players.is_empty() { "No Opponent (FM Disconnected)".to_string() } else { "Upcoming Opponent".to_string() },
            formation_name: "Awaiting Next Match".to_string(),
            danger_rating: 0,
            top_3_weaknesses: Vec::new(),
            opposition_instructions: Vec::new(),
            tactical_tweak: TacticalTweakDecision {
                is_overhaul_recommended: false,
                current_tactic_win_prob: 0.50,
                tweak_tactic_win_prob: 0.50,
                overhaul_formation_name: None,
                overhaul_win_prob: None,
                recommended_team_instructions: vec!["Sync database to load full league schedule".to_string()],
                overhaul_reasoning: None,
            },
        });
    }

    // 4. Evaluate 5 vulnerability vectors
    let top_3_weaknesses = evaluate_vulnerabilities(&opponent_players, &opponent_formation, &user_strikers);

    // 5. Generate automated OIs
    let opposition_instructions = generate_opposition_instructions(&opponent_players);

    // 6. Dynamic CA-based win probabilities & danger rating
    let user_avg_ca = if user_players.is_empty() {
        138.0f32
    } else {
        user_players.iter().map(|p| p.ca as f32).sum::<f32>() / user_players.len() as f32
    };

    let opp_avg_ca = if opponent_players.is_empty() {
        140.0f32
    } else {
        opponent_players.iter().map(|p| p.ca as f32).sum::<f32>() / opponent_players.len() as f32
    };

    let danger_rating = ((opp_avg_ca / 200.0) * 100.0).round().clamp(1.0, 99.0) as u8;

    let ca_diff = user_avg_ca - opp_avg_ca;
    let exponent = -ca_diff / 40.0;
    let base_win_prob = (1.0 / (1.0 + 10.0f32.powf(exponent))).clamp(0.15, 0.85);
    let tweak_win_prob = (base_win_prob + 0.08).clamp(0.20, 0.90);

    let is_narrow = opponent_formation.contains("Narrow") || opponent_formation.contains("Diamond");
    let (overhaul_win_prob, overhaul_formation, overhaul_reason) = if is_narrow {
        (
            (tweak_win_prob + 0.16).clamp(0.35, 0.95),
            Some("3-4-2-1 Box Midfield"),
            Some("Your current system is outnumbered in central midfield against their narrow formation. Overhaul to 3-4-2-1 Box provides a 4v3 central overload while retaining wide width."),
        )
    } else {
        (
            (tweak_win_prob + 0.05).clamp(0.25, 0.92),
            Some("4-2-3-1 Gegenpress"),
            Some("Minor formation shift offers marginal benefits."),
        )
    };

    let tweak_decision = evaluate_tactical_tweak(
        &top_3_weaknesses,
        base_win_prob,
        tweak_win_prob,
        overhaul_win_prob,
        overhaul_formation,
        overhaul_reason,
    );

    Ok(OpponentExploits {
        club_id: opponent_club_id,
        club_name: opponent_club_name,
        formation_name: opponent_formation,
        danger_rating,
        top_3_weaknesses,
        opposition_instructions,
        tactical_tweak: tweak_decision,
    })
}

#[cfg(test)]
fn generate_fallback_opponent_players() -> Vec<PlayerRecord> {
    vec![
        create_test_player(101, "Kyle Walker", 33, 150, 160, "DR", 17, 16, 12, 14, 18, 12, 8),
        create_test_player(102, "Rúben Dias", 27, 168, 175, "DC", 13, 11, 16, 15, 17, 12, 18),
        create_test_player(103, "Harry Maguire", 31, 142, 152, "DC", 10, 9, 17, 9, 14, 16, 8), // Slow CB + low composure
        create_test_player(104, "Joško Gvardiol", 22, 160, 178, "DL", 15, 14, 15, 14, 16, 19, 7),
        create_test_player(105, "Rodri", 28, 178, 180, "DM", 12, 12, 16, 18, 18, 15, 14),
        create_test_player(106, "Kevin De Bruyne", 33, 180, 185, "MC", 13, 12, 11, 19, 19, 16, 17), // Maestro
        create_test_player(107, "Bernardo Silva", 30, 172, 175, "AMC", 14, 15, 9, 17, 18, 8, 18),
        create_test_player(108, "Jack Grealish", 29, 162, 168, "AML", 15, 16, 9, 14, 16, 7, 19), // One-footed right
        create_test_player(109, "Erling Haaland", 24, 190, 195, "STC", 19, 18, 19, 17, 18, 15, 17),
        create_test_player(110, "Phil Foden", 24, 176, 184, "AMR", 16, 17, 10, 16, 17, 19, 8), // One-footed left
        create_test_player(111, "Ederson", 31, 166, 172, "GK", 14, 13, 12, 16, 17, 15, 18),
    ]
}

#[cfg(test)]
fn create_test_player(
    id: u32,
    name: &str,
    age: u8,
    ca: u8,
    pa: u8,
    position: &str,
    pace: u8,
    accel: u8,
    jump: u8,
    pass: u8,
    vision: u8,
    left_foot: u8,
    right_foot: u8,
) -> PlayerRecord {
    let mut attributes = std::collections::HashMap::new();
    attributes.insert("pace".to_string(), pace);
    attributes.insert("acceleration".to_string(), accel);
    attributes.insert("jumpingReach".to_string(), jump);
    attributes.insert("heading".to_string(), jump);
    attributes.insert("passing".to_string(), pass);
    attributes.insert("vision".to_string(), vision);
    attributes.insert("composure".to_string(), if id == 103 { 9 } else { 15 });
    attributes.insert("firstTouch".to_string(), if id == 103 { 9 } else { 14 });
    attributes.insert("bravery".to_string(), if id == 104 { 7 } else { 15 });
    attributes.insert("injuryProneness".to_string(), if id == 106 { 15 } else { 8 });

    PlayerRecord {
        id,
        person_address: 0x1000 + id as u64,
        full_name: name.to_string(),
        club_id: 2,
        club_name: "Manchester Blue".to_string(),
        age,
        ca,
        pa,
        rpa: pa as f32,
        nationality: "England".to_string(),
        is_eu_national: false,
        condition: 100,
        sharpness: 95,
        wage_per_week: 150000,
        contract_expires_year: 2028,
        positions: vec![super::types::PositionFamiliarity {
            position: position.to_string(),
            rating: 20,
            familiarity: "Natural".to_string(),
        }],
        left_foot,
        right_foot,
        personality: "Determined".to_string(),
        attributes,
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_vulnerability_detection_slow_defenders() {
        let opponent = vec![
            create_test_player(1, "Slow CB", 32, 130, 140, "DC", 9, 8, 15, 10, 10, 10, 18),
        ];
        let strikers = vec![
            create_test_player(10, "Fast Striker", 21, 150, 175, "STC", 16, 17, 14, 10, 10, 10, 18),
        ];

        let weaknesses = evaluate_vulnerabilities(&opponent, "4-3-3", &strikers);
        assert!(!weaknesses.is_empty());
        assert_eq!(weaknesses[0].category, "slow_defense");
        assert_eq!(weaknesses[0].target_player_name.as_deref(), Some("Slow CB"));
    }

    #[test]
    fn test_vulnerability_detection_pressing_blunder() {
        // Test composure <= 10 explicitly
        let mut p = create_test_player(3, "Nervous CB", 25, 130, 140, "DC", 14, 14, 13, 10, 10, 10, 18);
        p.attributes.insert("composure".to_string(), 8);
        p.attributes.insert("firstTouch".to_string(), 9);

        let weaknesses2 = evaluate_vulnerabilities(&[p], "4-3-3", &[]);
        assert_eq!(weaknesses2.len(), 1);
        assert_eq!(weaknesses2[0].category, "nervous_outlet");
        assert_eq!(weaknesses2[0].target_player_name.as_deref(), Some("Nervous CB"));
    }

    #[test]
    fn test_vulnerability_detection_one_footed_flank() {
        let right_winger = create_test_player(4, "Right Only Winger", 23, 140, 160, "AMR", 15, 16, 10, 12, 12, 6, 19);
        let weaknesses = evaluate_vulnerabilities(&[right_winger], "4-3-3", &[]);
        assert_eq!(weaknesses.len(), 1);
        assert_eq!(weaknesses[0].category, "one_footed_flank");
        assert!(weaknesses[0].description.contains("Show onto left foot"));
    }

    #[test]
    fn test_both_footed_winger_edge_case_e7() {
        // Edge case E7: LeftFoot = 16, RightFoot = 16
        let both_footed = create_test_player(5, "Dual Foot Winger", 25, 150, 165, "AML", 15, 15, 10, 14, 14, 16, 16);
        let weaknesses = evaluate_vulnerabilities(&[both_footed.clone()], "4-3-3", &[]);
        // Should NOT trigger one-footed flank weakness
        assert!(weaknesses.iter().all(|w| w.category != "one_footed_flank"));

        let ois = generate_opposition_instructions(&[both_footed]);
        assert_eq!(ois[0].show_onto_foot, "None");
    }

    #[test]
    fn test_ois_generation_maestro_and_fragile() {
        // AMC maestro with vision 16, passing 16, composure 15
        let mut maestro = create_test_player(6, "Playmaker AMC", 28, 165, 170, "AMC", 12, 12, 10, 16, 16, 14, 18);
        maestro.attributes.insert("composure".to_string(), 15);
        maestro.attributes.insert("bravery".to_string(), 6); // Fragile too

        let ois = generate_opposition_instructions(&[maestro]);
        assert_eq!(ois.len(), 1);
        assert_eq!(ois[0].tight_marking, "Always");
        assert_eq!(ois[0].tackling, "Harder");
    }

    #[test]
    fn test_hybrid_decision_threshold_edge_case_e8() {
        // Delta = 14.99% -> No overhaul
        let decision_sub = evaluate_tactical_tweak(&[], 0.50, 0.55, 0.6999, Some("3-4-2-1 Box"), Some("Test"));
        assert!(!decision_sub.is_overhaul_recommended);
        assert!(decision_sub.overhaul_formation_name.is_none());

        // Delta = 15.00% -> Overhaul triggered
        let decision_overhaul = evaluate_tactical_tweak(&[], 0.50, 0.55, 0.70, Some("3-4-2-1 Box"), Some("Severe central midfield deficit"));
        assert!(decision_overhaul.is_overhaul_recommended);
        assert_eq!(decision_overhaul.overhaul_formation_name.as_deref(), Some("3-4-2-1 Box"));
        assert!(decision_overhaul.overhaul_win_prob.is_some());
    }
}
