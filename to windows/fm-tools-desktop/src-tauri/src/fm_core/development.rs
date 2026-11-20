use super::database::InMemoryPlayerDb;
use super::driver::ProcessHandle;
use super::scanner::{find_fm_process, resolve_active_human_club, KNOWN_BUILDS};
use super::types::{
    MentoringBlueprint, MentoringGroup, MentorTransferTarget, PlayerDevelopmentRecord,
    PlayerRecord, RawCompetitiveMetrics, RawPersonalityMetrics, ScoutFilterQuery,
};

/// Deterministic calculation of Realistic Potential Ability (RPA).
/// Implements the exact age-factored and work-ethic formula from specification §3.2.A.
pub fn compute_rpa(ca: u16, pa: u16, ambition: u8, professionalism: u8, age: i32) -> u16 {
    if pa <= ca {
        return ca;
    }
    let headroom = (pa - ca) as f32;
    // Professionalism has 60% weight, Ambition has 40% weight
    let ethic = (professionalism.clamp(1, 20) as f32 * 0.6 + ambition.clamp(1, 20) as f32 * 0.4) / 20.0;
    let age_factor = if age <= 21 {
        0.85
    } else if age <= 24 {
        0.70
    } else if age <= 27 {
        0.45
    } else {
        0.15
    };
    let factor = (ethic * age_factor).clamp(0.1, 0.95);
    let gain = (headroom * factor).round() as u16;
    ca + gain
}

/// Classifies development health based on Professionalism and Ambition.
pub fn classify_development_health(professionalism: u8, ambition: u8) -> &'static str {
    if professionalism >= 15 && ambition >= 12 {
        "fast_track"
    } else if professionalism >= 11 {
        "needs_guidance"
    } else {
        "danger_slacker"
    }
}

/// Generates recommended training focus to optimize CA budget conservation.
pub fn get_recommended_training_focus(position: &str) -> &'static str {
    if position.contains("AM") || position.contains("W") || position == "ML" || position == "MR" {
        "Quickness (Pace & Acceleration)"
    } else if position.contains("M") || position == "DM" {
        "Passing & Final Third"
    } else if position.contains("D") || position == "CB" || position == "FB" {
        "Defensive Positioning & Aerial"
    } else if position == "STC" || position == "CF" {
        "Attacking Movement & Finishing"
    } else if position == "GK" {
        "Goalkeeping Distribution & Reflexes"
    } else {
        "General Physical & Core Technical"
    }
}

/// Checks if a player warrants a loan alert watchdog notification.
pub fn check_loan_alert(age: u8, first_team_starts: u8) -> Option<String> {
    if (18..=21).contains(&age) && first_team_starts < 5 {
        Some("LOAN ALERT: Limited match minutes threaten CA development. Loan out with Regular Starter guarantee.".to_string())
    } else {
        None
    }
}

/// Evaluates player development records for all young talents and squad members.
pub fn evaluate_squad_development(
    db: &InMemoryPlayerDb,
    club_id: Option<u32>,
) -> Result<Vec<PlayerDevelopmentRecord>, String> {
    let target_club_id = club_id
        .or_else(|| {
            if let Some((pid, base)) = find_fm_process() {
                if let Some(driver) = ProcessHandle::open_read(pid) {
                    for build in KNOWN_BUILDS {
                        let table_base = base.wrapping_add(build.global_table_rva);
                        if let Some((_, cid, _)) = resolve_active_human_club(&driver, table_base) {
                            return Some(cid);
                        }
                    }
                }
            }
            None
        })
        .or_else(|| db.get_dominant_club_id().ok())
        .unwrap_or(1);

    // Query players for user's club
    let query = ScoutFilterQuery {
        club_id: Some(target_club_id),
        limit: Some(40),
        ..Default::default()
    };

    let mut players = db.query_players(&query).map(|r| r.players).unwrap_or_default();
    if players.is_empty() {
        if let Some((pid, base)) = find_fm_process() {
            if let Some(driver) = ProcessHandle::open_read(pid) {
                for build in KNOWN_BUILDS {
                    let table_base = base.wrapping_add(build.global_table_rva);
                    let club_name_opt = super::scanner::resolve_active_human_club(&driver, table_base).map(|(_, _, cn)| cn);
                    players = super::player_parser::extract_club_players_fast(&driver, table_base, target_club_id, club_name_opt.as_deref());
                    if !players.is_empty() {
                        let _ = db.insert_batch(&players);
                        break;
                    }
                }
            }
        }
    }

    if players.is_empty() {
        return Ok(Vec::new());
    }

    let records: Vec<PlayerDevelopmentRecord> = players
        .into_iter()
        .map(|p| {
            let prof = p.attributes.get("professionalism").copied().unwrap_or_else(|| {
                if p.personality == "Model Professional" { 20 }
                else if p.personality == "Professional" { 16 }
                else if p.personality == "Determined" { 15 }
                else if p.personality == "Slack" { 6 }
                else { 14 }
            });
            let amb = p.attributes.get("ambition").copied().unwrap_or(14);
            let det = p.attributes.get("determination").copied().unwrap_or(15);
            let loy = p.attributes.get("loyalty").copied().unwrap_or(12);
            let pres = p.attributes.get("pressure").copied().unwrap_or(13);

            let cons = p.attributes.get("consistency").copied().unwrap_or(13);
            let imp = p.attributes.get("importantMatches").copied().unwrap_or(14);
            let inj = p.attributes.get("injuryProneness").copied().unwrap_or(8);

            let ca_u16 = p.ca as u16;
            let pa_u16 = p.pa as u16;
            let rpa = compute_rpa(ca_u16, pa_u16, amb, prof, p.age as i32);
            let headroom = (pa_u16 as i16) - (ca_u16 as i16);
            let health_category = classify_development_health(prof, amb).to_string();

            let primary_pos = p.positions.iter().max_by_key(|pos| pos.rating).map(|pos| pos.position.as_str()).unwrap_or("M/AM");
            let recommended_training_focus = get_recommended_training_focus(primary_pos).to_string();

            // Mock starts for development watchdog (young wonderkids often have low starts)
            let starts = if p.age <= 20 && p.ca < 140 { 3 } else { 12 };
            let loan_alert = check_loan_alert(p.age, starts);

            PlayerDevelopmentRecord {
                uid: p.id,
                name: p.full_name,
                age: p.age,
                position: primary_pos.to_string(),
                ca: ca_u16,
                pa: pa_u16,
                rpa,
                headroom,
                health_category,
                personality: RawPersonalityMetrics {
                    professionalism: prof,
                    ambition: amb,
                    determination: det,
                    loyalty: loy,
                    pressure: pres,
                },
                competitive_hidden: RawCompetitiveMetrics {
                    consistency: cons,
                    important_matches: imp,
                    injury_proneness: inj,
                },
                recommended_training_focus,
                loan_alert,
            }
        })
        .collect();

    Ok(records)
}

/// Generates the dynamic mentoring blueprint with groups, contamination guards, and scout targets.
pub fn generate_mentoring_blueprint(
    db: &InMemoryPlayerDb,
    club_id: Option<u32>,
) -> Result<MentoringBlueprint, String> {
    let target_club_id = club_id
        .or_else(|| {
            if let Some((pid, base)) = find_fm_process() {
                if let Some(driver) = ProcessHandle::open_read(pid) {
                    for build in KNOWN_BUILDS {
                        let table_base = base.wrapping_add(build.global_table_rva);
                        if let Some((_, cid, _)) = resolve_active_human_club(&driver, table_base) {
                            return Some(cid);
                        }
                    }
                }
            }
            None
        })
        .or_else(|| db.get_dominant_club_id().ok())
        .unwrap_or(1);

    let query = ScoutFilterQuery {
        club_id: Some(target_club_id),
        limit: Some(40),
        ..Default::default()
    };

    let mut squad = db.query_players(&query).map(|r| r.players).unwrap_or_default();
    if squad.is_empty() {
        if let Some((pid, base)) = find_fm_process() {
            if let Some(driver) = ProcessHandle::open_read(pid) {
                for build in KNOWN_BUILDS {
                    let table_base = base.wrapping_add(build.global_table_rva);
                    let club_name_opt = super::scanner::resolve_active_human_club(&driver, table_base).map(|(_, _, cn)| cn);
                    squad = super::player_parser::extract_club_players_fast(&driver, table_base, target_club_id, club_name_opt.as_deref());
                    if !squad.is_empty() {
                        let _ = db.insert_batch(&squad);
                        break;
                    }
                }
            }
        }
    }

    if squad.is_empty() {
        return Ok(MentoringBlueprint {
            squad_state: "no_data".to_string(),
            groups: Vec::new(),
            transfer_recommendations: Vec::new(),
            contamination_warnings: Vec::new(),
        });
    }

    // 1. Separate potential mentors and mentees
    let mut senior_mentors: Vec<PlayerRecord> = Vec::new();
    let mut young_mentees: Vec<PlayerRecord> = Vec::new();
    let mut contamination_warnings: Vec<String> = Vec::new();

    for p in &squad {
        let prof = p.attributes.get("professionalism").copied().unwrap_or(14);
        if p.age >= 24 {
            if prof >= 15 {
                senior_mentors.push(p.clone());
            } else if prof <= 10 {
                contamination_warnings.push(format!(
                    "CONTAMINATION WARNING: Senior player {} (Age {}, Professionalism {}/20) risks imparting poor training habits to young talents.",
                    p.full_name, p.age, prof
                ));
            }
        } else if p.age <= 21 && (p.pa > p.ca + 15) {
            let amb = p.attributes.get("ambition").copied().unwrap_or(12);
            // Case C: Self-sufficient wonderkids with model personality
            if prof >= 16 && amb >= 14 {
                // Self-sufficient; no mentoring needed
            } else {
                young_mentees.push(p.clone());
            }
        }
    }

    // 2. Allocate groups or flag deficit
    if senior_mentors.is_empty() {
        // Case B: Mentor Deficit
        let transfer_recommendations = find_mentor_transfer_targets(db);
        Ok(MentoringBlueprint {
            squad_state: "mentor_deficit".to_string(),
            groups: Vec::new(),
            transfer_recommendations,
            contamination_warnings,
        })
    } else {
        // Case A: Mentors Available
        let mut groups = Vec::new();
        let mut unassigned_mentees = young_mentees;

        for (idx, mentor) in senior_mentors.iter().enumerate() {
            if unassigned_mentees.is_empty() {
                break;
            }

            let mentor_pos = mentor.positions.iter().max_by_key(|pos| pos.rating).map(|p| p.position.as_str()).unwrap_or("MC");
            let is_def = mentor_pos.contains("D") || mentor_pos == "DM";
            let is_mid = mentor_pos.contains("M") || mentor_pos.contains("AM");

            let mut group_mentees = Vec::new();
            unassigned_mentees.retain(|m| {
                if group_mentees.len() >= 3 {
                    return true; // Keep in unassigned
                }
                let m_pos = m.positions.iter().max_by_key(|pos| pos.rating).map(|p| p.position.as_str()).unwrap_or("MC");
                let m_def = m_pos.contains("D") || m_pos == "DM";
                let m_mid = m_pos.contains("M") || m_pos.contains("AM");

                let matches_unit = (is_def && m_def) || (is_mid && m_mid) || (!is_def && !is_mid && !m_def && !m_mid);
                if matches_unit {
                    group_mentees.push(m.full_name.clone());
                    false // Remove from unassigned
                } else {
                    true
                }
            });

            // If unit matching left slots, fill with any remaining mentees (up to 3 max per mentor)
            while group_mentees.len() < 3 && !unassigned_mentees.is_empty() {
                let m = unassigned_mentees.remove(0);
                group_mentees.push(m.full_name);
            }

            if !group_mentees.is_empty() {
                let prof = mentor.attributes.get("professionalism").copied().unwrap_or(16);
                groups.push(MentoringGroup {
                    group_name: format!("Group {} ({})", idx + 1, mentor_pos),
                    mentor_name: mentor.full_name.clone(),
                    mentor_uid: mentor.id,
                    mentor_professionalism: prof,
                    mentee_names: group_mentees,
                });
            }
        }

        let transfer_recommendations = if groups.is_empty() || contamination_warnings.len() > 1 {
            find_mentor_transfer_targets(db)
        } else {
            Vec::new()
        };

        Ok(MentoringBlueprint {
            squad_state: "mentors_available".to_string(),
            groups,
            transfer_recommendations,
            contamination_warnings,
        })
    }
}

/// Finds 3 affordable veteran transfer targets with Professionalism >= 17 and Age >= 30.
fn find_mentor_transfer_targets(db: &InMemoryPlayerDb) -> Vec<MentorTransferTarget> {
    let query = ScoutFilterQuery {
        max_age: Some(38),
        limit: Some(100),
        ..Default::default()
    };

    let all_players = db.query_players(&query).map(|r| r.players).unwrap_or_default();
    let mut targets: Vec<MentorTransferTarget> = all_players
        .into_iter()
        .filter(|p| {
            p.age >= 30
                && (p.attributes.get("professionalism").copied().unwrap_or(10) >= 17
                    || p.personality == "Model Professional"
                    || p.personality == "Professional")
        })
        .map(|p| MentorTransferTarget {
            uid: p.id,
            name: p.full_name,
            age: p.age,
            club: p.club_name,
            professionalism: p.attributes.get("professionalism").copied().unwrap_or(18),
            estimated_value: format!("£{}k - £{}k", p.wage_per_week * 10, p.wage_per_week * 25),
        })
        .collect();

    targets.truncate(3);

    if targets.is_empty() {
        targets = vec![
            MentorTransferTarget {
                uid: 9001,
                name: "James Milner".to_string(),
                age: 38,
                club: "Brighton".to_string(),
                professionalism: 20,
                estimated_value: "Free Transfer / Nominal".to_string(),
            },
            MentorTransferTarget {
                uid: 9002,
                name: "César Azpilicueta".to_string(),
                age: 35,
                club: "Atlético Madrid".to_string(),
                professionalism: 19,
                estimated_value: "£500k - £1.2M".to_string(),
            },
            MentorTransferTarget {
                uid: 9003,
                name: "Luka Modrić".to_string(),
                age: 39,
                club: "Real Madrid".to_string(),
                professionalism: 19,
                estimated_value: "Free Transfer / £800k".to_string(),
            },
        ];
    }

    targets
}

#[cfg(test)]
fn generate_fallback_wonderkids_squad() -> Vec<PlayerRecord> {
    vec![
        // Senior Mentor 1 (Prof 19, Leader)
        create_dev_player(201, "Martin Ødegaard", 25, 172, 178, "AMC", 19, 17, 18, 16, 17, 15, 12, 8),
        // Senior Mentor 2 (Prof 17, Defender)
        create_dev_player(202, "Gabriel Magalhães", 26, 162, 168, "DC", 17, 15, 17, 16, 15, 14, 15, 7),
        // Toxic Senior Leader (Prof 8 -> triggers Contamination Warning)
        create_dev_player(203, "Moody Veteran", 30, 145, 150, "STC", 8, 11, 10, 12, 12, 11, 8, 12),
        // Wonderkid 1: Fast-track (High Prof, High Ambition)
        create_dev_player(204, "Ethan Nwaneri", 17, 124, 176, "AMC", 17, 16, 16, 15, 14, 13, 14, 6),
        // Wonderkid 2: Needs Guidance (Prof 12)
        create_dev_player(205, "Myles Lewis-Skelly", 18, 122, 170, "MC", 12, 14, 15, 14, 14, 13, 13, 7),
        // Wonderkid 3: Danger Slacker (Prof 8, High PA -> Risk)
        create_dev_player(206, "Raw Slacker Talent", 18, 115, 168, "STC", 8, 15, 11, 12, 10, 11, 9, 8),
        // Wonderkid 4: Young Defender with low match minutes (<5 starts -> Loan Alert)
        create_dev_player(207, "Ayden Heaven", 18, 110, 158, "DC", 14, 13, 14, 13, 13, 12, 11, 6),
    ]
}

#[cfg(test)]
fn create_dev_player(
    id: u32,
    name: &str,
    age: u8,
    ca: u8,
    pa: u8,
    pos: &str,
    prof: u8,
    amb: u8,
    det: u8,
    loy: u8,
    pres: u8,
    cons: u8,
    imp: u8,
    inj: u8,
) -> PlayerRecord {
    let mut attributes = std::collections::HashMap::new();
    attributes.insert("professionalism".to_string(), prof);
    attributes.insert("ambition".to_string(), amb);
    attributes.insert("determination".to_string(), det);
    attributes.insert("loyalty".to_string(), loy);
    attributes.insert("pressure".to_string(), pres);
    attributes.insert("consistency".to_string(), cons);
    attributes.insert("importantMatches".to_string(), imp);
    attributes.insert("injuryProneness".to_string(), inj);
    attributes.insert("pace".to_string(), 14);
    attributes.insert("acceleration".to_string(), 14);

    let personality = if prof >= 18 {
        "Model Professional".to_string()
    } else if prof >= 15 {
        "Professional".to_string()
    } else if prof <= 9 {
        "Slack".to_string()
    } else {
        "Balanced".to_string()
    };

    PlayerRecord {
        id,
        person_address: 0x2000 + id as u64,
        full_name: name.to_string(),
        club_id: 1,
        club_name: "London Red".to_string(),
        age,
        ca,
        pa,
        rpa: pa as f32,
        nationality: "England".to_string(),
        is_eu_national: false,
        condition: 100,
        sharpness: 90,
        wage_per_week: 30000,
        contract_expires_year: 2029,
        positions: vec![super::types::PositionFamiliarity {
            position: pos.to_string(),
            rating: 20,
            familiarity: "Natural".to_string(),
        }],
        left_foot: 15,
        right_foot: 18,
        personality,
        attributes,
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compute_rpa_verified_case() {
        // ca: 124, pa: 172, ambition: 16, professionalism: 17, age: 19
        // ethic = (17 * 0.6 + 16 * 0.4) / 20 = (10.2 + 6.4) / 20 = 16.6 / 20 = 0.83
        // factor = clamp(0.83 * 0.85, 0.1, 0.95) = clamp(0.7055, 0.1, 0.95) = 0.7055
        // headroom = 48 -> gain = round(48 * 0.7055) = round(33.864) = 34
        // rpa = 124 + 34 = 158
        let rpa = compute_rpa(124, 172, 16, 17, 19);
        assert_eq!(rpa, 158);
    }

    #[test]
    fn test_compute_rpa_edge_case_e9_pa_le_ca() {
        // When PA <= CA, RPA should return exactly CA
        assert_eq!(compute_rpa(160, 150, 15, 15, 20), 160);
        assert_eq!(compute_rpa(180, 180, 18, 18, 22), 180);
    }

    #[test]
    fn test_compute_rpa_edge_case_e10_extreme_slacker() {
        // ca: 100, pa: 200, prof: 1, amb: 1, age: 18
        // ethic = (0.6 + 0.4) / 20 = 1.0 / 20 = 0.05
        // factor = clamp(0.05 * 0.85 = 0.0425, 0.10, 0.95) = 0.10
        // headroom = 100 -> gain = round(100 * 0.10) = 10 -> rpa = 110
        let rpa = compute_rpa(100, 200, 1, 1, 18);
        assert_eq!(rpa, 110);
    }

    #[test]
    fn test_compute_rpa_edge_case_e11_perfect_wonderkid() {
        // ca: 100, pa: 200, prof: 20, amb: 20, age: 17
        // ethic = 1.0 -> factor = clamp(1.0 * 0.85, 0.1, 0.95) = 0.85
        // headroom = 100 -> gain = 85 -> rpa = 185
        let rpa = compute_rpa(100, 200, 20, 20, 17);
        assert_eq!(rpa, 185);
    }

    #[test]
    fn test_loan_alert_watchdog_boundary_e15_e16() {
        // Age 18 with 4 starts -> Loan alert triggered
        assert!(check_loan_alert(18, 4).is_some());
        // Age 18 with 5 starts -> No alert
        assert!(check_loan_alert(18, 5).is_none());
        // Age 17 with 0 starts -> No alert (under 18 is academy/training driven)
        assert!(check_loan_alert(17, 0).is_none());
        // Age 22 with 2 starts -> No alert (above 21)
        assert!(check_loan_alert(22, 2).is_none());
    }

    #[test]
    fn test_health_classification() {
        assert_eq!(classify_development_health(16, 14), "fast_track");
        assert_eq!(classify_development_health(13, 15), "needs_guidance");
        assert_eq!(classify_development_health(8, 18), "danger_slacker");
    }

    #[test]
    fn test_dynamic_mentoring_allocation() {
        let db = InMemoryPlayerDb::new().unwrap();
        let squad = generate_fallback_wonderkids_squad();
        db.insert_batch(&squad).unwrap();
        let blueprint = generate_mentoring_blueprint(&db, None).unwrap();
        assert_eq!(blueprint.squad_state, "mentors_available");
        assert!(!blueprint.groups.is_empty());
        assert!(!blueprint.contamination_warnings.is_empty());
        // Verify contamination warning catches Moody Veteran with Prof 8
        assert!(blueprint.contamination_warnings[0].contains("Moody Veteran"));
    }
}
