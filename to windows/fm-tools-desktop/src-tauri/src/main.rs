// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  app_lib::run();
}

#[cfg(test)]
mod tests {
    #[test]
    fn test_offer_bytes_datestruct_at_74_regression() {
        let fto = app_lib::fm_core::editor_transfers::build_full_transfer_offer_bytes(
            0x145A_0000, 0x1000, 0x2000, 0x3000, 5_000_000, 244, 2030,
        );
        assert_eq!(u16::from_le_bytes([fto[0x74], fto[0x75]]), 244);
        assert_eq!(u16::from_le_bytes([fto[0x76], fto[0x77]]), 2030);
        assert_eq!(u64::from_le_bytes(fto[0x00..0x08].try_into().unwrap()), 0x145A_0000);
        let lo = app_lib::fm_core::editor_transfers::build_loan_offer_bytes(
            0x145A_1111, 0x1000, 0x2000, 0x3000, 244, 2030,
        );
        assert_eq!(u16::from_le_bytes([lo[0x74], lo[0x75]]), 244);
        assert_eq!(u16::from_le_bytes([lo[0x76], lo[0x77]]), 2030);
        assert_eq!(u64::from_le_bytes(lo[0x00..0x08].try_into().unwrap()), 0x145A_1111);
    }

    #[test]
    fn test_build_past_transfer_bytes_layout() {
        let b = app_lib::fm_core::editor_transfers::build_past_transfer_bytes(
            0x1111, 0x2222, 0x3333, 0x4444, 0x5555, 0x6666, 244, 2030, 5_000_000, 21,
        );
        assert_eq!(u64::from_le_bytes(b[0x00..0x08].try_into().unwrap()), 0x1111);
        assert_eq!(u64::from_le_bytes(b[0x08..0x10].try_into().unwrap()), 0x2222);
        assert_eq!(u64::from_le_bytes(b[0x10..0x18].try_into().unwrap()), 0x3333);
        assert_eq!(u64::from_le_bytes(b[0x18..0x20].try_into().unwrap()), 0x4444);
        assert_eq!(u64::from_le_bytes(b[0x20..0x28].try_into().unwrap()), 0x5555);
        assert_eq!(u64::from_le_bytes(b[0x28..0x30].try_into().unwrap()), 0x6666);
        assert_eq!(u16::from_le_bytes([b[0x60], b[0x61]]), 244);
        assert_eq!(u16::from_le_bytes([b[0x62], b[0x63]]), 2030);
        assert_eq!(i32::from_le_bytes(b[0x70..0x74].try_into().unwrap()), 5_000_000);
        for off in [0x74usize, 0x78, 0x7C, 0x80, 0x84] {
            assert_eq!(i32::from_le_bytes(b[off..off + 4].try_into().unwrap()), -1);
        }
        assert_eq!(u32::from_le_bytes(b[0x8C..0x90].try_into().unwrap()), 0xFF);
        assert_eq!(u32::from_le_bytes(b[0x90..0x94].try_into().unwrap()), 0x10);
        assert_eq!(u32::from_le_bytes(b[0x98..0x9C].try_into().unwrap()), 0x02);
        assert_eq!(b[0xA0], 21);
        assert_eq!(b[0xA1], 0x02);
        assert_eq!(b[0xA2], 0x01);
        assert_eq!(app_lib::fm_core::editor_transfers::compute_player_age_u8(100, 2008, 244, 2030), 22);
        assert_eq!(app_lib::fm_core::editor_transfers::compute_player_age_u8(100 | 0x4000, 2008, 244, 2030), 22);
        assert_eq!(app_lib::fm_core::editor_transfers::compute_player_age_u8(300, 2008, 244, 2030), 21);
        assert_eq!(app_lib::fm_core::editor_transfers::compute_player_age_u8(0, 0, 244, 2030), 22);
    }

    #[test]
    fn test_compute_finance_ledger_delta_and_saturation() {
        assert_eq!(app_lib::fm_core::editor_transfers::compute_finance_ledger_delta(77304, 22241810, 5_000_000), (5077304, 27241810));
        assert_eq!(app_lib::fm_core::editor_transfers::compute_finance_ledger_delta(100, 200, -500), (100, 200));
        assert_eq!(app_lib::fm_core::editor_transfers::compute_finance_ledger_delta(i32::MAX - 10, i32::MAX, 100), (i32::MAX, i32::MAX));
    }
    use app_lib::fm_core::database::InMemoryPlayerDb;
    use app_lib::fm_core::development::*;
    use app_lib::fm_core::match_intel::*;
    use app_lib::fm_core::types::{PlayerRecord, PositionFamiliarity};
    use std::collections::HashMap;

    fn make_test_player(
        id: u32,
        name: &str,
        age: u8,
        ca: u8,
        pa: u8,
        pos: &str,
        prof: u8,
        amb: u8,
        left_foot: u8,
        right_foot: u8,
    ) -> PlayerRecord {
        let mut attributes = HashMap::new();
        attributes.insert("professionalism".to_string(), prof);
        attributes.insert("ambition".to_string(), amb);
        attributes.insert("determination".to_string(), 15);
        attributes.insert("pace".to_string(), 14);
        attributes.insert("acceleration".to_string(), 14);
        attributes.insert("composure".to_string(), 12);
        attributes.insert("firstTouch".to_string(), 12);
        attributes.insert("vision".to_string(), 12);
        attributes.insert("passing".to_string(), 12);

        PlayerRecord {
            id,
            person_address: 0x1000 + id as u64,
            full_name: name.to_string(),
            club_id: 1,
            club_name: "Test Club".to_string(),
            age,
            ca,
            pa,
            rpa: pa as f32,
            nationality: "England".to_string(),
            is_eu_national: true,
            condition: 100,
            sharpness: 95,
            wage_per_week: 25000,
            contract_expires_year: 2028,
            positions: vec![PositionFamiliarity {
                position: pos.to_string(),
                rating: 20,
                familiarity: "Natural".to_string(),
            }],
            left_foot,
            right_foot,
            personality: "Balanced".to_string(),
            attributes,
            ..Default::default()
        }
    }

    #[test]
    fn test_rpa_verified_and_edge_cases() {
        // Verified case: ca: 124, pa: 172, amb: 16, prof: 17, age: 19 -> 158
        assert_eq!(compute_rpa(124, 172, 16, 17, 19), 158);

        // Edge case E9: PA <= CA
        assert_eq!(compute_rpa(160, 150, 15, 15, 20), 160);
        assert_eq!(compute_rpa(180, 180, 18, 18, 22), 180);

        // Edge case E10: Extreme slacker clamp 0.10
        assert_eq!(compute_rpa(100, 200, 1, 1, 18), 110);

        // Edge case E11: Perfect wonderkid
        assert_eq!(compute_rpa(100, 200, 20, 20, 17), 185);
    }

    #[test]
    fn test_health_and_training_focus() {
        assert_eq!(classify_development_health(16, 14), "fast_track");
        assert_eq!(classify_development_health(12, 14), "needs_guidance");
        assert_eq!(classify_development_health(8, 16), "danger_slacker");

        assert_eq!(get_recommended_training_focus("AML"), "Quickness (Pace & Acceleration)");
        assert_eq!(get_recommended_training_focus("MC"), "Passing & Final Third");
        assert_eq!(get_recommended_training_focus("DC"), "Defensive Positioning & Aerial");
    }

    #[test]
    fn test_loan_alert_boundaries() {
        assert!(check_loan_alert(18, 4).is_some());
        assert!(check_loan_alert(18, 5).is_none());
        assert!(check_loan_alert(17, 0).is_none());
        assert!(check_loan_alert(22, 1).is_none());
    }

    #[test]
    fn test_match_intel_vulnerability_and_ois() {
        // Slow CB
        let mut slow_cb = make_test_player(1, "Slow Defender", 31, 130, 140, "DC", 14, 12, 10, 18);
        slow_cb.attributes.insert("pace".to_string(), 9);

        let striker = make_test_player(2, "Fast Striker", 22, 155, 175, "STC", 16, 16, 12, 18);

        let weaknesses = evaluate_vulnerabilities(&[slow_cb], "4-3-3", &[striker]);
        assert_eq!(weaknesses.len(), 1);
        assert_eq!(weaknesses[0].category, "slow_defense");

        // Both-footed winger (Edge case E7)
        let both_footed = make_test_player(3, "Ambidextrous", 24, 145, 160, "AMR", 15, 15, 17, 18);
        let ois = generate_opposition_instructions(&[both_footed]);
        assert_eq!(ois[0].show_onto_foot, "None");

        // One-footed right winger
        let right_only = make_test_player(4, "Right Wing", 23, 140, 155, "AMR", 14, 14, 6, 18);
        let ois_right = generate_opposition_instructions(&[right_only]);
        assert_eq!(ois_right[0].show_onto_foot, "Left Foot");
    }

    #[test]
    fn test_hybrid_decision_thresholds() {
        // Delta = 14.99% -> No overhaul
        let dec_sub = evaluate_tactical_tweak(&[], 0.50, 0.55, 0.6999, Some("3-4-2-1 Box"), Some("Reason"));
        assert!(!dec_sub.is_overhaul_recommended);

        // Delta = 15.00% -> Overhaul triggered
        let dec_overhaul = evaluate_tactical_tweak(&[], 0.50, 0.55, 0.70, Some("3-4-2-1 Box"), Some("Reason"));
        assert!(dec_overhaul.is_overhaul_recommended);
        assert_eq!(dec_overhaul.overhaul_formation_name.as_deref(), Some("3-4-2-1 Box"));
    }

    #[test]
    fn test_mentoring_blueprint_and_contamination_guard() {
        let db = InMemoryPlayerDb::new().unwrap();
        let mentor = make_test_player(201, "Model Mentor", 27, 165, 170, "MC", 18, 16, 12, 18);
        let toxic_vet = make_test_player(202, "Moody Veteran", 30, 145, 150, "STC", 8, 11, 10, 18);
        let mentee = make_test_player(203, "Young Prospect", 18, 120, 175, "MC", 12, 14, 10, 18);
        db.insert_batch(&[mentor, toxic_vet, mentee]).unwrap();
        let blueprint = generate_mentoring_blueprint(&db, Some(1)).unwrap();
        assert_eq!(blueprint.squad_state, "mentors_available");
        assert!(!blueprint.groups.is_empty());
        assert!(!blueprint.contamination_warnings.is_empty());
    }

    #[test]
    fn test_opponent_exploits_camel_case_serialization() {
        let exploits = app_lib::fm_core::types::OpponentExploits {
            club_id: 42,
            club_name: "Test Club".to_string(),
            formation_name: "4-3-3 DM".to_string(),
            danger_rating: 75,
            top_3_weaknesses: vec![],
            opposition_instructions: vec![],
            tactical_tweak: app_lib::fm_core::types::TacticalTweakDecision {
                is_overhaul_recommended: false,
                current_tactic_win_prob: 0.55,
                tweak_tactic_win_prob: 0.62,
                overhaul_formation_name: None,
                overhaul_win_prob: None,
                recommended_team_instructions: vec![],
                overhaul_reasoning: None,
            },
        };

        let json = serde_json::to_string(&exploits).expect("Failed to serialize OpponentExploits");
        assert!(json.contains("\"clubId\":42"), "clubId missing: {}", json);
        assert!(json.contains("\"clubName\":\"Test Club\""), "clubName missing: {}", json);
        assert!(json.contains("\"formationName\":\"4-3-3 DM\""), "formationName missing: {}", json);
        assert!(json.contains("\"dangerRating\":75"), "dangerRating missing: {}", json);
        assert!(json.contains("\"top3Weaknesses\":[]"), "top3Weaknesses missing: {}", json);
        assert!(json.contains("\"oppositionInstructions\":[]"), "oppositionInstructions missing: {}", json);
        assert!(json.contains("\"tacticalTweak\":{"), "tacticalTweak missing: {}", json);
    }

    #[test]
    fn test_list_clubs_summary_and_opponent_selection() {
        let db = InMemoryPlayerDb::new().unwrap();

        let mut user_player = make_test_player(1, "Paris Striker", 22, 145, 165, "STC", 16, 16, 12, 18);
        user_player.club_id = 10;
        user_player.club_name = "Paris FC".to_string();
        user_player.division = "Ligue 1".to_string();

        let mut lyon_cb = make_test_player(2, "Lyon Slow CB", 31, 138, 145, "DC", 14, 13, 10, 18);
        lyon_cb.club_id = 20;
        lyon_cb.club_name = "Olympique Lyonnais".to_string();
        lyon_cb.division = "Ligue 1".to_string();
        lyon_cb.attributes.insert("pace".to_string(), 9);

        let mut free_agent = make_test_player(3, "Unattached Player", 26, 120, 130, "MC", 12, 12, 12, 18);
        free_agent.club_id = 0;
        free_agent.club_name = "Free Agent".to_string();

        db.insert_batch(&[user_player, lyon_cb, free_agent]).unwrap();

        let clubs = db.list_clubs_summary(Some(10), Some(100)).unwrap();
        assert_eq!(clubs.len(), 1);
        assert_eq!(clubs[0].club_id, 20);
        assert_eq!(clubs[0].club_name, "Olympique Lyonnais");

        let unselected = evaluate_next_match_intel(&db, None, None).unwrap();
        assert_eq!(unselected.club_id, 0);
        assert_eq!(unselected.club_name, "Select Opponent Club");
        assert_eq!(unselected.danger_rating, 0);

        let intel = evaluate_next_match_intel(&db, Some(20), Some("4-4-2 Narrow Diamond".to_string())).unwrap();
        assert_eq!(intel.club_id, 20);
        assert_eq!(intel.club_name, "Olympique Lyonnais");
        assert_eq!(intel.formation_name, "4-4-2 Narrow Diamond");
        assert!(intel.danger_rating >= 1);
        assert!(intel.top_3_weaknesses.iter().any(|w| w.category == "flank_vacuum"));
    }

    #[test]
    fn test_editor_slot_mappings_and_serialization() {
        use app_lib::fm_core::modifier::{
            attribute_slot_index, personality_offset, position_slot_index,
        };
        use app_lib::fm_core::types::LivePlayerEditorState;

        assert_eq!(attribute_slot_index("crossing"), Some(0));
        assert_eq!(attribute_slot_index("finishing"), Some(2));
        assert_eq!(attribute_slot_index("freeKickTaking"), Some(35));
        assert_eq!(attribute_slot_index("freeKicks"), Some(35));
        assert_eq!(attribute_slot_index("tendencyToPunch"), Some(33));
        assert_eq!(attribute_slot_index("punching"), Some(33));
        assert_eq!(attribute_slot_index("concentration"), Some(53));
        assert_eq!(attribute_slot_index("nonexistent"), None);

        assert_eq!(personality_offset("adaptability"), Some(0x78));
        assert_eq!(personality_offset("professionalism"), Some(0x7C));
        assert_eq!(personality_offset("controversy"), Some(0x7F));
        assert_eq!(personality_offset("unknown"), None);

        assert_eq!(position_slot_index("GK"), Some(0));
        assert_eq!(position_slot_index("STC"), Some(12));
        assert_eq!(position_slot_index("ST"), Some(12));
        assert_eq!(position_slot_index("WBR"), Some(14));

        let state = LivePlayerEditorState {
            uid: 123,
            person_address: 0x1000,
            player_data_base: 0xD88,
            full_name: "Test Player".to_string(),
            club_name: "Paris FC".to_string(),
            primary_position: "STC".to_string(),
            ca: 70,
            pa: 150,
            condition: 99,
            sharpness: 95,
            jadedness: -120,
            attributes: HashMap::new(),
            personality: HashMap::new(),
            positions: HashMap::new(),
            primary_nation_ptr: 0x2000,
            primary_nation_name: "France".to_string(),
            second_nationalities: vec![],
            hgn_nations: vec![],
            hgc_clubs: vec![],
            cap_relations: vec![],
            int_caps: 2,
            int_goals: 1,
            u21_caps: 4,
            u21_goals: 0,
            vec1_count: 10,
            vec1_capacity: 12,
            has_undo: true,
        };
        let json = serde_json::to_string(&state).unwrap();
        assert!(json.contains("\"personAddress\":"));
        assert!(json.contains("\"playerDataBase\":"));
        assert!(json.contains("\"primaryNationName\":\"France\""));
        assert!(json.contains("\"vec1Capacity\":12"));
        assert!(json.contains("\"hasUndo\":true"));
    }

    #[test]
    fn test_compute_updated_vec1_entries_all_cases() {
        use app_lib::fm_core::editor_relations::{
            compute_updated_vec1_entries, Vec1RawEntry, REL_TYPE_2ND_NAT, REL_TYPE_CAP_ELIG,
            REL_TYPE_DISPOSABLE_4700, REL_TYPE_HGC, REL_TYPE_HGN,
        };

        let make_entry = |target_ptr: u64, rel_type: u16| Vec1RawEntry {
            target_ptr,
            flags: 0xFF00_0000_0000_0000 | ((rel_type as u64) << 16),
        };

        // a) Overwriting existing 0x0908, 0x4608, 0x4801 target pointers in-place
        let current_a = vec![
            make_entry(0x1001, REL_TYPE_2ND_NAT),
            make_entry(0x2001, REL_TYPE_HGN),
            make_entry(0x3001, REL_TYPE_HGC),
        ];
        let updated_a = compute_updated_vec1_entries(
            &current_a,
            4,
            Some(&[0x1099]),
            Some(&[0x2099]),
            Some(&[0x3099]),
            false,
        )
        .unwrap();
        assert_eq!(updated_a.len(), 3);
        assert_eq!(updated_a[0].target_ptr, 0x1099);
        assert_eq!(updated_a[0].rel_type(), REL_TYPE_2ND_NAT);
        assert_eq!(updated_a[1].target_ptr, 0x2099);
        assert_eq!(updated_a[1].rel_type(), REL_TYPE_HGN);
        assert_eq!(updated_a[2].target_ptr, 0x3099);
        assert_eq!(updated_a[2].rel_type(), REL_TYPE_HGC);

        // b) Removing 0x6808 cap entries when clear_foreign_cap_relations = true
        let current_b = vec![
            make_entry(0x1001, REL_TYPE_2ND_NAT),
            make_entry(0x4001, REL_TYPE_CAP_ELIG),
            make_entry(0x4002, REL_TYPE_CAP_ELIG),
        ];
        let updated_b =
            compute_updated_vec1_entries(&current_b, 4, None, None, None, true).unwrap();
        assert_eq!(updated_b.len(), 1);
        assert_eq!(updated_b[0].rel_type(), REL_TYPE_2ND_NAT);
        assert!(!updated_b.iter().any(|e| e.rel_type() == REL_TYPE_CAP_ELIG));

        // c) Appending new relation entries when current.len() < capacity
        let current_c = vec![make_entry(0x1001, REL_TYPE_2ND_NAT)];
        let updated_c = compute_updated_vec1_entries(
            &current_c,
            4,
            Some(&[0x1001, 0x1002]),
            Some(&[0x2001]),
            None,
            false,
        )
        .unwrap();
        assert_eq!(updated_c.len(), 3);
        assert_eq!(updated_c[1].target_ptr, 0x1002);
        assert_eq!(updated_c[1].rel_type(), REL_TYPE_2ND_NAT);
        assert_eq!(updated_c[2].target_ptr, 0x2001);
        assert_eq!(updated_c[2].rel_type(), REL_TYPE_HGN);

        // d) Recycling disposable 0x4700 slot and null (0, 0) slot when current.len() == capacity
        let current_d = vec![
            make_entry(0x9001, REL_TYPE_DISPOSABLE_4700),
            Vec1RawEntry {
                target_ptr: 0,
                flags: 0,
            },
            make_entry(0x1001, REL_TYPE_2ND_NAT),
        ];
        let updated_d = compute_updated_vec1_entries(
            &current_d,
            3,
            None,
            Some(&[0x2001]),
            Some(&[0x3001]),
            false,
        )
        .unwrap();
        assert_eq!(updated_d.len(), 3);
        assert_eq!(updated_d[0].target_ptr, 0x2001);
        assert_eq!(updated_d[0].rel_type(), REL_TYPE_HGN);
        assert_eq!(updated_d[1].target_ptr, 0x3001);
        assert_eq!(updated_d[1].rel_type(), REL_TYPE_HGC);
        assert_eq!(updated_d[2].target_ptr, 0x1001);

        // e) Returning Err(...) when current.len() == capacity and no 0x4700/null slots exist
        let current_e = vec![
            make_entry(0x1001, REL_TYPE_2ND_NAT),
            make_entry(0x2001, REL_TYPE_HGN),
        ];
        let err_e = compute_updated_vec1_entries(
            &current_e,
            2,
            None,
            None,
            Some(&[0x3001]),
            false,
        );
        assert!(err_e.is_err());
    }

    #[test]
    fn test_memory_basic_information_size_is_48() {
        assert_eq!(
            std::mem::size_of::<app_lib::fm_core::driver::MemoryBasicInformation>(),
            48
        );
    }

    #[test]
    fn test_read_bytes_resilient_zero_size() {
        let handle = app_lib::fm_core::driver::ProcessHandle {
            pid: 0,
            handle: std::ptr::null_mut(),
        };
        let (buf, valid) = handle.read_bytes_resilient(0, 0);
        assert!(buf.is_empty());
        assert!(valid.is_empty());
        std::mem::forget(handle);
    }

    #[test]
    fn test_date_round_trip_leap_and_non_leap() {
        use app_lib::fm_core::calendar::{date_to_day_of_year, day_of_year_to_month_day};
        let d_non_leap = date_to_day_of_year(2031, 6, 30).unwrap();
        assert_eq!(d_non_leap, 181);
        assert_eq!(day_of_year_to_month_day(181, 2031), Some((6, 30)));

        let d_leap = date_to_day_of_year(2032, 6, 30).unwrap();
        assert_eq!(d_leap, 182);
        assert_eq!(day_of_year_to_month_day(182, 2032), Some((6, 30)));
    }

    #[test]
    fn test_loan_end_options_cutoffs() {
        use app_lib::fm_core::calendar::{calculate_season, compute_loan_end_options, date_to_day_of_year};
        let summer = calculate_season(216, 2027);
        assert_eq!(summer.active_season, "2027/2028");
        assert!(summer.is_pre_season);

        let spring = calculate_season(125, 2027);
        assert_eq!(spring.active_season, "2026/2027");
        assert!(!spring.is_pre_season);

        let d1 = date_to_day_of_year(2030, 8, 24).unwrap();
        let o1 = compute_loan_end_options(d1, 2030);
        assert_eq!(o1.len(), 2);
        assert_eq!(o1[0].id, "winter_window");
        assert_eq!(o1[0].iso_date, "2031-01-30");
        assert_eq!(o1[1].id, "end_of_season");
        assert_eq!(o1[1].iso_date, "2031-06-30");

        let d2 = date_to_day_of_year(2031, 1, 29).unwrap();
        let o2 = compute_loan_end_options(d2, 2031);
        assert_eq!(o2.len(), 2);
        assert_eq!(o2[0].iso_date, "2031-01-30");
        assert_eq!(o2[1].iso_date, "2031-06-30");

        let d3 = date_to_day_of_year(2031, 1, 30).unwrap();
        let o3 = compute_loan_end_options(d3, 2031);
        assert_eq!(o3.len(), 1);
        assert_eq!(o3[0].id, "end_of_season");
        assert_eq!(o3[0].iso_date, "2031-06-30");

        let d4 = date_to_day_of_year(2031, 2, 15).unwrap();
        let o4 = compute_loan_end_options(d4, 2031);
        assert_eq!(o4.len(), 1);
        assert_eq!(o4[0].iso_date, "2031-06-30");

        let d5 = date_to_day_of_year(2031, 6, 29).unwrap();
        let o5 = compute_loan_end_options(d5, 2031);
        assert_eq!(o5.len(), 1);
        assert_eq!(o5[0].iso_date, "2031-06-30");

        let d6 = date_to_day_of_year(2031, 6, 30).unwrap();
        let o6 = compute_loan_end_options(d6, 2031);
        assert_eq!(o6.len(), 2);
        assert_eq!(o6[0].id, "winter_window");
        assert_eq!(o6[0].iso_date, "2032-01-30");
        assert_eq!(o6[1].id, "end_of_season");
        assert_eq!(o6[1].iso_date, "2032-06-30");
    }

    #[test]
    fn test_build_full_transfer_offer_bytes_layout() {
        use app_lib::fm_core::editor_transfers::build_full_transfer_offer_bytes;
        let vtable = 0x145C85388u64;
        let person_ptr = 0x2000_1234_5678u64;
        let buy_team = 0x2000_A000_0000u64;
        let sell_team = 0x2000_B000_0000u64;
        let fee = 2_500_000i32;
        let day = 180u16;
        let yr = 2024u16;

        let bytes = build_full_transfer_offer_bytes(
            vtable,
            person_ptr,
            buy_team,
            sell_team,
            fee,
            day,
            yr,
        );

        assert_eq!(bytes.len(), 0xD0);
        assert_eq!(u64::from_le_bytes(bytes[0x00..0x08].try_into().unwrap()), vtable);
        assert_eq!(u32::from_le_bytes(bytes[0x08..0x0C].try_into().unwrap()), 1); // state=1
        assert_eq!(u64::from_le_bytes(bytes[0x30..0x38].try_into().unwrap()), person_ptr);
        assert_eq!(u64::from_le_bytes(bytes[0x38..0x40].try_into().unwrap()), buy_team);
        assert_eq!(u64::from_le_bytes(bytes[0x40..0x48].try_into().unwrap()), buy_team);
        assert_eq!(u64::from_le_bytes(bytes[0x48..0x50].try_into().unwrap()), sell_team);
        assert_eq!(i32::from_le_bytes(bytes[0x50..0x54].try_into().unwrap()), fee);
        assert_eq!(u16::from_le_bytes(bytes[0x68..0x6A].try_into().unwrap()), day);
        assert_eq!(u16::from_le_bytes(bytes[0x6A..0x6C].try_into().unwrap()), yr);
        assert_eq!(u16::from_le_bytes(bytes[0x74..0x76].try_into().unwrap()), day);
        assert_eq!(u16::from_le_bytes(bytes[0x76..0x78].try_into().unwrap()), yr);
    }

    #[test]
    fn test_build_loan_offer_bytes_layout() {
        use app_lib::fm_core::editor_transfers::build_loan_offer_bytes;
        let vtable = 0x145A86988u64;
        let person_ptr = 0x2000_1234_5678u64;
        let buy_team = 0x2000_A000_0000u64;
        let sell_team = 0x2000_B000_0000u64;
        let day = 180u16;
        let yr = 2024u16;

        let bytes = build_loan_offer_bytes(
            vtable,
            person_ptr,
            buy_team,
            sell_team,
            day,
            yr,
        );

        assert_eq!(bytes.len(), 0xD0);
        assert_eq!(u64::from_le_bytes(bytes[0x00..0x08].try_into().unwrap()), vtable);
        assert_eq!(u32::from_le_bytes(bytes[0x08..0x0C].try_into().unwrap()), 1); // state=1
        assert_eq!(u64::from_le_bytes(bytes[0x30..0x38].try_into().unwrap()), person_ptr);
        assert_eq!(u64::from_le_bytes(bytes[0x38..0x40].try_into().unwrap()), buy_team);
        assert_eq!(u64::from_le_bytes(bytes[0x40..0x48].try_into().unwrap()), buy_team);
        assert_eq!(u64::from_le_bytes(bytes[0x48..0x50].try_into().unwrap()), sell_team);
        assert_eq!(u16::from_le_bytes(bytes[0x68..0x6A].try_into().unwrap()), day);
        assert_eq!(u16::from_le_bytes(bytes[0x6A..0x6C].try_into().unwrap()), yr);
        assert_eq!(u16::from_le_bytes(bytes[0x74..0x76].try_into().unwrap()), day);
        assert_eq!(u16::from_le_bytes(bytes[0x76..0x78].try_into().unwrap()), yr);
    }

    #[test]
    fn test_build_loan_contract_bytes_layout() {
        use app_lib::fm_core::editor_transfers::build_loan_contract_bytes;
        let vt = 0x145C78638u64;
        let person = 0x2000_0000_1234u64;
        let team = 0x2000_0000_5678u64;
        let bytes = build_loan_contract_bytes(vt, person, team, 45000, 10000, 25000, 0x03, 236, 2030, 30, 2031);
        assert_eq!(bytes.len(), 0xE8);
        assert_eq!(u64::from_le_bytes(bytes[0x00..0x08].try_into().unwrap()), vt);
        assert_eq!(u64::from_le_bytes(bytes[0x08..0x10].try_into().unwrap()), person);
        assert_eq!(u64::from_le_bytes(bytes[0x10..0x18].try_into().unwrap()), team);
        assert_eq!(i32::from_le_bytes(bytes[0x18..0x1C].try_into().unwrap()), 45000);
        assert_eq!(i32::from_le_bytes(bytes[0xBC..0xC0].try_into().unwrap()), 45000);
        assert_eq!(i32::from_le_bytes(bytes[0xB4..0xB8].try_into().unwrap()), 10000);
        assert_eq!(i32::from_le_bytes(bytes[0xB8..0xBC].try_into().unwrap()), 25000);
        assert_eq!(u16::from_le_bytes(bytes[0x3C..0x3E].try_into().unwrap()), 236);
        assert_eq!(u16::from_le_bytes(bytes[0x3E..0x40].try_into().unwrap()), 2030);
        assert_eq!(u16::from_le_bytes(bytes[0x40..0x42].try_into().unwrap()), 30);
        assert_eq!(u16::from_le_bytes(bytes[0x42..0x44].try_into().unwrap()), 2031);
        assert_eq!(u16::from_le_bytes(bytes[0x44..0x46].try_into().unwrap()), 236);
        assert_eq!(u16::from_le_bytes(bytes[0x46..0x48].try_into().unwrap()), 2030);
        assert_eq!(bytes[0x4C], 0x03);
        assert_eq!(bytes[0x4E], 0x03);
        assert!(bytes[0x60..0x80].iter().all(|&b| b == 0));
    }

    #[test]
    fn test_playing_time_options_and_validation() {
        use app_lib::fm_core::editor_transfers::{is_valid_playing_time_code, playing_time_options_for_player};
        let outfield = playing_time_options_for_player(false);
        let gk = playing_time_options_for_player(true);
        assert_eq!(outfield.len(), 9);
        assert_eq!(gk.len(), 9);
        assert!(outfield.iter().all(|o| o.category == "outfield"));
        assert!(gk.iter().all(|o| o.category == "goalkeeper"));
        assert!(is_valid_playing_time_code(0x0F, true));
        assert!(!is_valid_playing_time_code(0x0F, false));
        assert!(is_valid_playing_time_code(0x03, false));
        assert!(!is_valid_playing_time_code(0x03, true));
        assert!(is_valid_playing_time_code(0x01, false));
        assert!(is_valid_playing_time_code(0x01, true));
        assert!(is_valid_playing_time_code(0x02, false));
        assert!(is_valid_playing_time_code(0x02, true));
        assert!(!is_valid_playing_time_code(0xFF, false));
        assert!(!is_valid_playing_time_code(0xFF, true));
    }

    #[test]
    fn test_compute_squad_vec_remove() {
        use app_lib::fm_core::editor_transfers::compute_squad_vec_remove;
        let entries = vec![0x100, 0x200, 0x300];
        let (res, removed) = compute_squad_vec_remove(&entries, 0x200);
        assert!(removed);
        assert_eq!(res, vec![0x100, 0x300]);

        let (res2, removed2) = compute_squad_vec_remove(&entries, 0x999);
        assert!(!removed2);
        assert_eq!(res2, entries);
    }

    #[test]
    fn test_compute_squad_vec_add() {
        use app_lib::fm_core::editor_transfers::compute_squad_vec_add;
        let entries = vec![0x100, 0x200];
        let (dedup, realloc0) = compute_squad_vec_add(&entries, 2, 0x200);
        assert!(!realloc0);
        assert_eq!(dedup, vec![0x100, 0x200]);

        let (added_no_realloc, realloc1) = compute_squad_vec_add(&entries, 4, 0x300);
        assert!(!realloc1);
        assert_eq!(added_no_realloc, vec![0x100, 0x200, 0x300]);

        let (added_realloc, realloc2) = compute_squad_vec_add(&entries, 2, 0x300);
        assert!(realloc2);
        assert_eq!(added_realloc, vec![0x100, 0x200, 0x300]);
    }

    #[test]
    fn test_compute_finance_settlement() {
        use app_lib::fm_core::editor_transfers::compute_finance_settlement;
        let (bb, sb, btb, stb) = compute_finance_settlement(10_000_000, 5_000_000, Some(3_000_000), Some((2_000_000, 50)), 4_000_000);
        assert_eq!(bb, 6_000_000);
        assert_eq!(sb, 9_000_000);
        assert_eq!(btb, Some(0)); // clamped at 0
        assert_eq!(stb, Some(4_000_000)); // 50% of 4M = 2M

        let (bb2, sb2, btb2, stb2) = compute_finance_settlement(1_000_000, 2_000_000, None, None, 500_000);
        assert_eq!(bb2, 500_000);
        assert_eq!(sb2, 2_500_000);
        assert_eq!(btb2, None);
        assert_eq!(stb2, None);
    }

    #[test]
    fn test_validate_permanent_transfer_input() {
        use app_lib::fm_core::editor_transfers::validate_permanent_transfer_input;
        let c1 = 0x2000_0000_1000u64;
        let c2 = 0x2000_0000_2000u64;
        assert!(validate_permanent_transfer_input(0, c2, false, 1000).is_err());
        assert!(validate_permanent_transfer_input(c1, c1, false, 1000).is_err());
        assert!(validate_permanent_transfer_input(c1, c2, true, 1000).is_err());
        assert!(validate_permanent_transfer_input(c1, c2, false, -1).is_err());
        assert!(validate_permanent_transfer_input(c1, c2, false, 0).is_ok());
        assert!(validate_permanent_transfer_input(c1, c2, false, 5_000_000).is_ok());
    }

    #[test]
    fn test_validate_loan_transfer_input_hard_block_and_cutoffs() {
        use app_lib::fm_core::calendar::date_to_day_of_year;
        use app_lib::fm_core::editor_transfers::validate_loan_transfer_input;
        let c1 = 0x2000_0000_1000u64;
        let c2 = 0x2000_0000_2000u64;

        // Hard-block when live_date == None
        let err_none = validate_loan_transfer_input(c1, c2, false, 0, 0, 0x03, false, "end_of_season", None).unwrap_err();
        assert!(err_none.contains("dataUndefine"));

        // Reject winter_window on 30 Jan 2031 and 15 Feb 2031
        let d_jan30 = date_to_day_of_year(2031, 1, 30).unwrap();
        assert!(validate_loan_transfer_input(c1, c2, false, 0, 0, 0x03, false, "winter_window", Some((d_jan30, 2031))).is_err());
        let d_feb15 = date_to_day_of_year(2031, 2, 15).unwrap();
        assert!(validate_loan_transfer_input(c1, c2, false, 0, 0, 0x03, false, "winter_window", Some((d_feb15, 2031))).is_err());

        // Accept winter_window on 24 Aug 2030 and 29 Jan 2031
        let d_aug24 = date_to_day_of_year(2030, 8, 24).unwrap();
        let ok1 = validate_loan_transfer_input(c1, c2, false, 1000, 2000, 0x03, false, "winter_window", Some((d_aug24, 2030))).unwrap();
        assert_eq!(ok1.iso_date, "2031-01-30");
        let d_jan29 = date_to_day_of_year(2031, 1, 29).unwrap();
        let ok2 = validate_loan_transfer_input(c1, c2, false, 1000, 2000, 0x03, false, "winter_window", Some((d_jan29, 2031))).unwrap();
        assert_eq!(ok2.iso_date, "2031-01-30");

        // Reject negative monthly fees, already on loan, invalid playing time
        assert!(validate_loan_transfer_input(c1, c2, false, -1, 0, 0x03, false, "end_of_season", Some((d_aug24, 2030))).is_err());
        assert!(validate_loan_transfer_input(c1, c2, false, 0, -1, 0x03, false, "end_of_season", Some((d_aug24, 2030))).is_err());
        assert!(validate_loan_transfer_input(c1, c2, true, 0, 0, 0x03, false, "end_of_season", Some((d_aug24, 2030))).is_err());
        assert!(validate_loan_transfer_input(c1, c2, false, 0, 0, 0x0F, false, "end_of_season", Some((d_aug24, 2030))).is_err());
    }

    #[test]
    fn test_transfer_dto_camel_case_serialization() {
        use app_lib::fm_core::types::{LoanTransferPayload, PermanentTransferPayload, PlayingTimeOption, TransferActionResult};
        let pt = PlayingTimeOption { code: 0x01, label: "Star Player".to_string(), category: "outfield".to_string() };
        let pt_json = serde_json::to_string(&pt).unwrap();
        assert!(pt_json.contains("\"code\":1"));

        let perm = PermanentTransferPayload { uid: 1, hint_person_address: None, destination_club_ptr: 0x2000, transfer_fee: 500000 };
        let perm_json = serde_json::to_string(&perm).unwrap();
        assert!(perm_json.contains("destinationClubPtr"));
        assert!(perm_json.contains("transferFee"));

        let loan = LoanTransferPayload {
            uid: 1,
            hint_person_address: Some(0x1000),
            destination_club_ptr: 0x2000,
            playing_monthly_fee: 10000,
            unused_monthly_fee: 20000,
            agreed_playing_time: 0x03,
            loan_end_option: "end_of_season".to_string(),
        };
        let loan_json = serde_json::to_string(&loan).unwrap();
        assert!(loan_json.contains("playingMonthlyFee"));
        assert!(loan_json.contains("unusedMonthlyFee"));
        assert!(loan_json.contains("agreedPlayingTime"));
        assert!(loan_json.contains("loanEndOption"));

        let res = TransferActionResult { success: true, action: "permanent".to_string(), message: "ok".to_string(), state: None };
        let res_json = serde_json::to_string(&res).unwrap();
        assert!(res_json.contains("\"success\":true"));
    }

    #[test]
    fn test_has_transfer_undo_default_false() {
        use app_lib::fm_core::editor_transfers::has_transfer_undo;
        assert!(!has_transfer_undo(999_888_777));
    }

    #[test]
    fn test_build_loan_contract_bytes_unused_matches_playing_wage() {
        use app_lib::fm_core::editor_transfers::build_loan_contract_bytes;
        let bytes = build_loan_contract_bytes(0x145C78638, 0x2000_0000_0000, 0x2000_0000_1000, 123_456, 0, 0, 0x0F, 1, 2028, 181, 2028);
        let playing_wage = i32::from_le_bytes(bytes[0x18..0x1C].try_into().unwrap());
        let unused_wage = i32::from_le_bytes(bytes[0xBC..0xC0].try_into().unwrap());
        assert_eq!(playing_wage, 123_456);
        assert_eq!(unused_wage, 123_456);
    }

    #[test]
    #[ignore = "Requires live fm.exe backup save running"]
    fn live_wave3_backup_roundtrip() {
        use app_lib::fm_core::calendar::resolve_live_date;
        use app_lib::fm_core::driver::ProcessHandle;
        use app_lib::fm_core::editor_relations::list_live_clubs;
        use app_lib::fm_core::editor_transfers::{
            compute_finance_settlement, execute_loan_transfer, execute_permanent_transfer,
            is_full_club_finance, is_valid_playing_time_code, read_live_transfer_state,
            resolve_club_first_team, revert_last_transfer_action,
        };
        use app_lib::fm_core::modifier::resolve_live_player_ptrs;
        use app_lib::fm_core::player_parser::extract_club_players_fast;
        use app_lib::fm_core::scanner::{find_fm_process, verify_invariants, KNOWN_BUILDS};
        use app_lib::fm_core::types::{LoanTransferPayload, PermanentTransferPayload};

        struct LiveTransferUndoGuard<'a> {
            driver: &'a ProcessHandle,
            module_base: u64,
            table_base: u64,
            uid: u32,
            pending_revert: bool,
        }

        impl<'a> Drop for LiveTransferUndoGuard<'a> {
            fn drop(&mut self) {
                if self.pending_revert {
                    let _ = revert_last_transfer_action(self.driver, self.module_base, self.table_base, self.uid);
                }
            }
        }

        #[derive(Clone, Debug, PartialEq, Eq)]
        struct TeamSquadSnapshot {
            team_ptr: u64,
            start: u64,
            end: u64,
            cap: u64,
            entries: Vec<u64>,
        }

        #[derive(Clone, Debug, PartialEq, Eq)]
        struct ClubFinanceSnapshot {
            fin_ptr: u64,
            is_full: bool,
            bank: Option<i32>,
            tb: Option<i32>,
            tb_pct: Option<i32>,
        }

        #[derive(Clone, Debug, PartialEq, Eq)]
        struct LiveTransferSnapshot {
            person_ptr: u64,
            pd_base: u64,
            contract_ptr: u64,
            orig_contract_team: u64,
            orig_pd130: u64,
            orig_pd138: u64,
            orig_pd140: u64,
            orig_sub_d0_ptr: u64,
            orig_sub_d0_slot0: Option<u64>,
            src_squad: TeamSquadSnapshot,
            dest_squad: TeamSquadSnapshot,
            src_fin: ClubFinanceSnapshot,
            dest_fin: ClubFinanceSnapshot,
        }

        fn read_team_squad_snapshot(driver: &ProcessHandle, team_ptr: u64) -> TeamSquadSnapshot {
            let start = driver.read_u64(team_ptr + 0x38).expect("read TEAM+0x38 start");
            let end = driver.read_u64(team_ptr + 0x40).expect("read TEAM+0x40 end");
            let cap = driver.read_u64(team_ptr + 0x48).expect("read TEAM+0x48 cap");
            assert!(end >= start, "TEAM+0x38 end < start: {start:#x}..{end:#x}");
            let count = ((end - start) / 8) as usize;
            let mut entries = Vec::with_capacity(count);
            for idx in 0..count {
                entries.push(
                    driver
                        .read_u64(start + (idx as u64) * 8)
                        .expect("read squad entry"),
                );
            }
            TeamSquadSnapshot {
                team_ptr,
                start,
                end,
                cap,
                entries,
            }
        }

        fn read_club_finance_snapshot(driver: &ProcessHandle, club_ptr: u64) -> ClubFinanceSnapshot {
            let fin_ptr = driver.read_u64(club_ptr + 0x150).unwrap_or(0);
            if fin_ptr == 0 {
                return ClubFinanceSnapshot {
                    fin_ptr: 0,
                    is_full: false,
                    bank: None,
                    tb: None,
                    tb_pct: None,
                };
            }
            let is_full = is_full_club_finance(driver, fin_ptr);
            let bank = driver.read_i32(fin_ptr + 0x14);
            let tb = if is_full {
                driver.read_i32(fin_ptr + 0x7CC)
            } else {
                None
            };
            let tb_pct = if is_full {
                driver.read_i32(fin_ptr + 0x7D8)
            } else {
                None
            };
            ClubFinanceSnapshot {
                fin_ptr,
                is_full,
                bank,
                tb,
                tb_pct,
            }
        }

        fn capture_live_snapshot(
            driver: &ProcessHandle,
            table_base: u64,
            uid: u32,
            person_hint: u64,
            src_club_ptr: u64,
            dest_club_ptr: u64,
            src_team_ptr: u64,
            dest_team_ptr: u64,
        ) -> LiveTransferSnapshot {
            let ptrs = resolve_live_player_ptrs(driver, table_base, uid, Some(person_hint))
                .expect("resolve_live_player_ptrs");
            let person_ptr = ptrs.person_ptr;
            let pd_base = ptrs.player_data_base;
            let contract_ptr = driver.read_u64(person_ptr + 0xC8).expect("Person+0xC8");
            assert_ne!(contract_ptr, 0, "contract_ptr must be non-null");
            let orig_contract_team = driver.read_u64(contract_ptr + 0x10).expect("contract+0x10");
            let orig_pd130 = driver.read_u64(pd_base + 0x130).expect("PD+0x130");
            let orig_pd138 = driver.read_u64(pd_base + 0x138).expect("PD+0x138");
            let orig_pd140 = driver.read_u64(pd_base + 0x140).expect("PD+0x140");
            let orig_sub_d0_ptr = driver.read_u64(person_ptr + 0xD0).unwrap_or(0);
            let orig_sub_d0_slot0 = if orig_sub_d0_ptr > 0x10000 {
                driver.read_u64(orig_sub_d0_ptr)
            } else {
                None
            };

            LiveTransferSnapshot {
                person_ptr,
                pd_base,
                contract_ptr,
                orig_contract_team,
                orig_pd130,
                orig_pd138,
                orig_pd140,
                orig_sub_d0_ptr,
                orig_sub_d0_slot0,
                src_squad: read_team_squad_snapshot(driver, src_team_ptr),
                dest_squad: read_team_squad_snapshot(driver, dest_team_ptr),
                src_fin: read_club_finance_snapshot(driver, src_club_ptr),
                dest_fin: read_club_finance_snapshot(driver, dest_club_ptr),
            }
        }

        // 1. Attach to Live fm.exe
        let (pid, base) = find_fm_process().expect("fm.exe must be running");
        let driver = ProcessHandle::open_read_write(pid).expect("open_read_write(pid)");
        let table_base = KNOWN_BUILDS
            .iter()
            .map(|b| base.wrapping_add(b.global_table_rva))
            .find(|&tb| verify_invariants(&driver, tb))
            .expect("verify_invariants failed for all KNOWN_BUILDS");

        // 2. Validate Live Calendar Date
        let (live_day, live_year) =
            resolve_live_date(&driver, Some(table_base)).expect("resolve_live_date");
        assert!(
            (1..=366).contains(&live_day) && (2023..=2050).contains(&live_year),
            "Unexpected live date: day={live_day}, year={live_year}"
        );
        println!("[LIVE] Attached PID={pid}, table_base={table_base:#x}, date=day {live_day}/{live_year}");

        // 3. Dynamically Discover Test Subject Player & Distinct Destination Club
        let clubs = list_live_clubs(&driver, table_base).expect("list_live_clubs");
        assert!(!clubs.is_empty(), "No live clubs found");

        let mut ordered_src_clubs = Vec::new();
        if let Some(pfc) = clubs
            .iter()
            .find(|c| c.name.eq_ignore_ascii_case("Paris FC"))
        {
            ordered_src_clubs.push(pfc.clone());
        }
        for c in &clubs {
            if !c.name.eq_ignore_ascii_case("Paris FC") {
                ordered_src_clubs.push(c.clone());
            }
        }

        let mut chosen_src_club = None;
        let mut chosen_player = None;
        let mut chosen_state = None;

        'club_search: for club in ordered_src_clubs.into_iter().take(40) {
            let players = extract_club_players_fast(
                &driver,
                table_base,
                club.club_id,
                Some(&club.name),
            );
            for p in players {
                let state = match read_live_transfer_state(
                    &driver,
                    table_base,
                    p.id,
                    Some(p.person_address),
                ) {
                    Ok(s) => s,
                    Err(_) => continue,
                };
                if state.is_on_loan
                    || state.current_club_ptr != club.club_ptr
                    || state.current_wage_per_week <= 0
                    || state.playing_time_options.is_empty()
                    || state.loan_end_options.is_empty()
                {
                    continue;
                }
                let ptrs = match resolve_live_player_ptrs(
                    &driver,
                    table_base,
                    p.id,
                    Some(p.person_address),
                ) {
                    Ok(ptrs) => ptrs,
                    Err(_) => continue,
                };
                let contract_ptr = driver.read_u64(ptrs.person_ptr + 0xC8).unwrap_or(0);
                if contract_ptr == 0 {
                    continue;
                }
                chosen_src_club = Some(club);
                chosen_player = Some(p);
                chosen_state = Some(state);
                break 'club_search;
            }
        }

        let src_club = chosen_src_club.expect("No eligible source club/player found");
        let player = chosen_player.expect("No eligible player found");
        let init_state = chosen_state.expect("No eligible player state found");
        assert!(
            !init_state.full_name.trim().is_empty() && !init_state.full_name.starts_with("Player "),
            "Unexpected resolved player name: {}",
            init_state.full_name
        );
        assert!(
            !init_state.current_club_name.trim().is_empty()
                && !init_state.current_club_name.starts_with("Club 0x"),
            "Unexpected resolved current_club_name: {}",
            init_state.current_club_name
        );

        let dest_club = clubs
            .iter()
            .find(|c| {
                c.club_ptr != src_club.club_ptr
                    && (c.name.eq_ignore_ascii_case("AA Gent") || c.name.eq_ignore_ascii_case("Gent"))
                    && resolve_club_first_team(&driver, c.club_ptr).is_ok()
            })
            .cloned()
            .or_else(|| {
                clubs
                    .iter()
                    .find(|c| {
                        if c.club_ptr == src_club.club_ptr
                            || resolve_club_first_team(&driver, c.club_ptr).is_err()
                        {
                            return false;
                        }
                        let fin_ptr = driver.read_u64(c.club_ptr + 0x150).unwrap_or(0);
                        fin_ptr != 0 && is_full_club_finance(&driver, fin_ptr)
                    })
                    .cloned()
            })
            .or_else(|| {
                clubs
                    .iter()
                    .find(|c| {
                        c.club_ptr != src_club.club_ptr
                            && resolve_club_first_team(&driver, c.club_ptr).is_ok()
                            && driver.read_u64(c.club_ptr + 0x150).unwrap_or(0) != 0
                    })
                    .cloned()
            })
            .expect("No eligible destination club found");

        let src_team = resolve_club_first_team(&driver, src_club.club_ptr).expect("src_team");
        let dest_team = resolve_club_first_team(&driver, dest_club.club_ptr).expect("dest_team");
        println!(
            "[LIVE] Subject: {} (UID={}), src={} ({:#x}), dest={} ({:#x})",
            player.full_name, player.id, src_club.name, src_club.club_ptr, dest_club.name, dest_club.club_ptr
        );

        let mut undo_guard = LiveTransferUndoGuard {
            driver: &driver,
            module_base: base,
            table_base,
            uid: player.id,
            pending_revert: false,
        };

        // 6. Permanent Transfer Round-Trip Test + Bit-Exact Restore Check
        let perm_pre = capture_live_snapshot(
            &driver,
            table_base,
            player.id,
            player.person_address,
            src_club.club_ptr,
            dest_club.club_ptr,
            src_team,
            dest_team,
        );
        let transfer_fee = 1_500_000i32;
        let perm_res = execute_permanent_transfer(
            &driver,
            base,
            table_base,
            PermanentTransferPayload {
                uid: player.id,
                hint_person_address: Some(perm_pre.person_ptr),
                destination_club_ptr: dest_club.club_ptr,
                transfer_fee,
            },
        )
        .expect("execute_permanent_transfer");
        undo_guard.pending_revert = true;
        assert!(perm_res.0.success, "permanent transfer failed: {}", perm_res.0.message);

        assert_eq!(
            driver.read_u64(perm_pre.contract_ptr + 0x10),
            Some(dest_team),
            "contract+0x10 should point to dest_team"
        );
        assert_eq!(
            driver.read_u64(perm_pre.pd_base + 0x130),
            Some(dest_team),
            "PD+0x130 should point to dest_team"
        );
        assert_eq!(
            driver.read_u64(perm_pre.pd_base + 0x138),
            Some(dest_team),
            "PD+0x138 should point to dest_team"
        );
        if perm_pre.orig_pd140 != 0 {
            assert_eq!(
                driver.read_u64(perm_pre.pd_base + 0x140),
                Some(dest_team),
                "PD+0x140 should point to dest_team"
            );
        }

        let perm_mid_src_squad = read_team_squad_snapshot(&driver, src_team);
        let perm_mid_dest_squad = read_team_squad_snapshot(&driver, dest_team);
        assert!(
            !perm_mid_src_squad.entries.contains(&perm_pre.pd_base),
            "pd_base must be removed from src_team squad"
        );
        assert!(
            perm_mid_dest_squad.entries.contains(&perm_pre.pd_base),
            "pd_base must be added to dest_team squad"
        );

        let perm_mid_src_fin = read_club_finance_snapshot(&driver, src_club.club_ptr);
        let perm_mid_dest_fin = read_club_finance_snapshot(&driver, dest_club.club_ptr);
        let (exp_buyer_bank, exp_seller_bank, exp_buyer_tb, exp_seller_tb) =
            compute_finance_settlement(
                perm_pre.dest_fin.bank.unwrap_or(0),
                perm_pre.src_fin.bank.unwrap_or(0),
                if perm_pre.dest_fin.is_full { perm_pre.dest_fin.tb } else { None },
                if perm_pre.src_fin.is_full {
                    perm_pre.src_fin.tb.map(|tb| (tb, perm_pre.src_fin.tb_pct.unwrap_or(0)))
                } else {
                    None
                },
                transfer_fee,
            );
        if perm_pre.dest_fin.fin_ptr != 0 {
            assert_eq!(perm_mid_dest_fin.bank, Some(exp_buyer_bank));
            if perm_pre.dest_fin.is_full {
                assert_eq!(perm_mid_dest_fin.tb, exp_buyer_tb);
            }
        }
        if perm_pre.src_fin.fin_ptr != 0 {
            assert_eq!(perm_mid_src_fin.bank, Some(exp_seller_bank));
            if perm_pre.src_fin.is_full {
                assert_eq!(perm_mid_src_fin.tb, exp_seller_tb);
            }
        }

        let undo_perm = revert_last_transfer_action(&driver, base, table_base, player.id)
            .expect("revert permanent transfer");
        undo_guard.pending_revert = false;
        assert!(undo_perm.0.success, "undo permanent failed: {}", undo_perm.0.message);

        let perm_post = capture_live_snapshot(
            &driver,
            table_base,
            player.id,
            player.person_address,
            src_club.club_ptr,
            dest_club.club_ptr,
            src_team,
            dest_team,
        );
        assert_eq!(perm_post, perm_pre, "Permanent transfer undo was not bit-exact!");
        println!("[LIVE] Permanent transfer + bit-exact undo PASSED");

        // 7. Loan Deal Round-Trip Test + Bit-Exact Restore Check
        let loan_pre = capture_live_snapshot(
            &driver,
            table_base,
            player.id,
            player.person_address,
            src_club.club_ptr,
            dest_club.club_ptr,
            src_team,
            dest_team,
        );
        let loan_end_option = if init_state
            .loan_end_options
            .iter()
            .any(|o| o.id == "winter_window")
        {
            "winter_window".to_string()
        } else {
            "end_of_season".to_string()
        };
        let agreed_playing_time = if is_valid_playing_time_code(0x03, init_state.is_goalkeeper) {
            0x03
        } else {
            init_state.playing_time_options[0].code
        };

        let loan_res = execute_loan_transfer(
            &driver,
            base,
            table_base,
            LoanTransferPayload {
                uid: player.id,
                hint_person_address: Some(loan_pre.person_ptr),
                destination_club_ptr: dest_club.club_ptr,
                playing_monthly_fee: 50_000,
                unused_monthly_fee: 75_000,
                agreed_playing_time,
                loan_end_option,
            },
        )
        .expect("execute_loan_transfer");
        undo_guard.pending_revert = true;
        assert!(loan_res.0.success, "loan transfer failed: {}", loan_res.0.message);

        let loan_state =
            read_live_transfer_state(&driver, table_base, player.id, Some(loan_pre.person_ptr))
                .expect("read_live_transfer_state after loan");
        assert!(loan_state.is_on_loan, "player must be on loan");
        assert_eq!(loan_state.loan_club_ptr, Some(dest_club.club_ptr));
        let lcn = loan_state.loan_club_name.as_deref().unwrap_or("");
        assert!(
            !lcn.trim().is_empty() && !lcn.starts_with("Club 0x"),
            "Unexpected resolved loan_club_name: {}",
            lcn
        );

        let sub_d0_now = driver.read_u64(loan_pre.person_ptr + 0xD0).expect("Person+0xD0");
        let lc_ptr = driver.read_u64(sub_d0_now).expect("*sub_d0");
        let actual_wage = init_state.current_wage_per_week as i32;
        assert_eq!(driver.read_i32(lc_ptr + 0x18), Some(actual_wage));
        assert_eq!(driver.read_i32(lc_ptr + 0xBC), Some(actual_wage));
        assert_eq!(driver.read_i32(lc_ptr + 0xB4), Some(50_000));
        assert_eq!(driver.read_i32(lc_ptr + 0xB8), Some(75_000));
        assert_eq!(
            driver.read_bytes(lc_ptr + 0x4C, 1),
            Some(vec![agreed_playing_time])
        );
        assert_eq!(
            driver.read_bytes(lc_ptr + 0x4E, 1),
            Some(vec![agreed_playing_time])
        );
        assert_eq!(driver.read_bytes(lc_ptr + 0x60, 1), Some(vec![0u8]));
        assert_eq!(driver.read_u64(loan_pre.pd_base + 0x138), Some(dest_team));
        let loan_mid_dest_squad = read_team_squad_snapshot(&driver, dest_team);
        assert!(
            loan_mid_dest_squad.entries.contains(&loan_pre.pd_base),
            "pd_base must be in dest_team squad during loan"
        );

        let undo_loan = revert_last_transfer_action(&driver, base, table_base, player.id)
            .expect("revert loan transfer");
        undo_guard.pending_revert = false;
        assert!(undo_loan.0.success, "undo loan failed: {}", undo_loan.0.message);

        let post_loan_state =
            read_live_transfer_state(&driver, table_base, player.id, Some(loan_pre.person_ptr))
                .expect("read_live_transfer_state after loan undo");
        assert!(!post_loan_state.is_on_loan, "is_on_loan must be false after undo");
        let loan_post = capture_live_snapshot(
            &driver,
            table_base,
            player.id,
            player.person_address,
            src_club.club_ptr,
            dest_club.club_ptr,
            src_team,
            dest_team,
        );
        assert_eq!(loan_post, loan_pre, "Loan transfer undo was not bit-exact!");
        println!("[LIVE] Loan deal + bit-exact undo PASSED");
    }
}

