use rusqlite::{params, Connection};
use std::sync::{Arc, Mutex};
use super::types::{ClubSummary, PlayerRecord, ScoutFilterQuery, ScoutQueryResult};

#[derive(Clone)]
pub struct InMemoryPlayerDb {
    conn: Arc<Mutex<Connection>>,
    in_game_date: Arc<Mutex<String>>,
}

impl InMemoryPlayerDb {
    pub fn new() -> Result<Self, rusqlite::Error> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS players (
                id INTEGER PRIMARY KEY,
                person_address INTEGER,
                full_name TEXT,
                legal_full_name TEXT,
                club_id INTEGER,
                club_name TEXT,
                division TEXT,
                age INTEGER,
                ca INTEGER,
                pa INTEGER,
                rpa REAL,
                nationality TEXT,
                nation_code TEXT,
                is_eu_national INTEGER,
                condition INTEGER,
                sharpness INTEGER,
                wage_per_week INTEGER,
                display_value INTEGER,
                height_cm INTEGER,
                weight_kg INTEGER,
                contract_expires_year INTEGER,
                contract_expiry TEXT,
                is_on_loan INTEGER,
                positions_json TEXT,
                left_foot INTEGER,
                right_foot INTEGER,
                personality TEXT,
                attributes_json TEXT,
                pace INTEGER,
                finishing INTEGER,
                tackling INTEGER,
                passing INTEGER
            );
            CREATE INDEX IF NOT EXISTS idx_players_scout ON players (ca, pa, rpa, age, club_id);
            CREATE INDEX IF NOT EXISTS idx_players_attrs ON players (pace, finishing, tackling, passing, wage_per_week);
            "
        )?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            in_game_date: Arc::new(Mutex::new("Not Synced".to_string())),
        })
    }

    pub fn set_in_game_date(&self, date: &str) {
        if let Ok(mut guard) = self.in_game_date.lock() {
            *guard = date.to_string();
        }
    }

    pub fn insert_batch(&self, players: &[PlayerRecord]) -> Result<(), rusqlite::Error> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare(
                "INSERT OR REPLACE INTO players (
                    id, person_address, full_name, legal_full_name, club_id, club_name, division,
                    age, ca, pa, rpa, nationality, nation_code, is_eu_national, condition, sharpness,
                    wage_per_week, display_value, height_cm, weight_kg, contract_expires_year,
                    contract_expiry, is_on_loan, positions_json, left_foot, right_foot, personality,
                    attributes_json, pace, finishing, tackling, passing
                ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
                    ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32
                )"
            )?;

            for p in players {
                let positions_json = serde_json::to_string(&p.positions).unwrap_or_else(|_| "[]".to_string());
                let attributes_json = serde_json::to_string(&p.attributes).unwrap_or_else(|_| "{}".to_string());
                let pace = p.attributes.get("pace").copied().unwrap_or(0);
                let finishing = p.attributes.get("finishing").copied().unwrap_or(0);
                let tackling = p.attributes.get("tackling").copied().unwrap_or(0);
                let passing = p.attributes.get("passing").copied().unwrap_or(0);
                stmt.execute(params![
                    p.id,
                    p.person_address as i64,
                    p.full_name,
                    p.legal_full_name,
                    p.club_id,
                    p.club_name,
                    p.division,
                    p.age,
                    p.ca,
                    p.pa,
                    p.rpa,
                    p.nationality,
                    p.nation_code,
                    if p.is_eu_national { 1 } else { 0 },
                    p.condition,
                    p.sharpness,
                    p.wage_per_week,
                    p.display_value,
                    p.height_cm,
                    p.weight_kg,
                    p.contract_expires_year,
                    p.contract_expiry,
                    if p.is_on_loan { 1 } else { 0 },
                    positions_json,
                    p.left_foot,
                    p.right_foot,
                    p.personality,
                    attributes_json,
                    pace,
                    finishing,
                    tackling,
                    passing,
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn query_players(&self, query: &ScoutFilterQuery) -> Result<ScoutQueryResult, rusqlite::Error> {
        let conn = self.conn.lock().unwrap();

        let total_database: usize = conn.query_row("SELECT COUNT(*) FROM players", [], |r| r.get(0))?;

        let mut conditions: Vec<String> = Vec::new();
        let mut params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

        if let Some(search) = &query.search {
            if !search.trim().is_empty() {
                conditions.push("(full_name LIKE ? OR club_name LIKE ? OR nationality LIKE ?)".to_string());
                let pattern = format!("%{}%", search.trim());
                params.push(Box::new(pattern.clone()));
                params.push(Box::new(pattern.clone()));
                params.push(Box::new(pattern));
            }
        }

        if let Some(pos) = &query.position {
            if !pos.trim().is_empty() && pos != "ALL" {
                conditions.push("positions_json LIKE ?".to_string());
                params.push(Box::new(format!("%\"position\":\"{}\"%", pos.trim())));
            }
        }

        if let Some(min_ca) = query.min_ca {
            if min_ca > 0 {
                conditions.push("ca >= ?".to_string());
                params.push(Box::new(min_ca));
            }
        }

        if let Some(min_pa) = query.min_pa {
            if min_pa > 0 {
                conditions.push("pa >= ?".to_string());
                params.push(Box::new(min_pa));
            }
        }

        if let Some(min_rpa) = query.min_rpa {
            if min_rpa > 0.0 {
                conditions.push("rpa >= ?".to_string());
                params.push(Box::new(min_rpa));
            }
        }

        if let Some(max_age) = query.max_age {
            if max_age > 0 {
                conditions.push("age <= ?".to_string());
                params.push(Box::new(max_age));
            }
        }

        if let Some(min_headroom) = query.min_headroom {
            if min_headroom > 0 {
                conditions.push("(pa - ca) >= ?".to_string());
                params.push(Box::new(min_headroom as i32));
            }
        }

        if let Some(foot) = &query.foot {
            match foot.as_str() {
                "both" => conditions.push("(left_foot >= 15 AND right_foot >= 15)".to_string()),
                "left" => conditions.push("left_foot >= 15".to_string()),
                "right" => conditions.push("right_foot >= 15".to_string()),
                _ => {}
            }
        }

        if query.wonderkids_only == Some(true) {
            conditions.push("(age <= 21 AND (pa >= 155 OR rpa >= 145))".to_string());
        }

        if let Some(min_pace) = query.min_pace {
            if min_pace > 0 {
                conditions.push("pace >= ?".to_string());
                params.push(Box::new(min_pace));
            }
        }

        if let Some(min_finishing) = query.min_finishing {
            if min_finishing > 0 {
                conditions.push("finishing >= ?".to_string());
                params.push(Box::new(min_finishing));
            }
        }

        if let Some(min_tackling) = query.min_tackling {
            if min_tackling > 0 {
                conditions.push("tackling >= ?".to_string());
                params.push(Box::new(min_tackling));
            }
        }

        if let Some(min_passing) = query.min_passing {
            if min_passing > 0 {
                conditions.push("passing >= ?".to_string());
                params.push(Box::new(min_passing));
            }
        }

        if let Some(transfer_type) = &query.transfer_type {
            match transfer_type.as_str() {
                "permanent" => {
                    conditions.push(
                        "((age >= 18 OR is_eu_national = 1) AND wage_per_week <= 2500 AND (club_name = '' OR club_name = 'Free Agent' OR display_value <= 1000000))"
                            .to_string(),
                    );
                }
                "loan" => {
                    conditions.push(
                        "((age >= 18 OR is_eu_national = 1) AND club_name != '' AND club_name != 'Free Agent' AND age <= 23 AND wage_per_week <= 5000 AND (pa >= 140 OR ca >= 65))"
                            .to_string(),
                    );
                }
                _ => {}
            }
        }

        if let Some(club_id) = query.club_id {
            conditions.push("club_id = ?".to_string());
            params.push(Box::new(club_id));
        }

        let where_clause = if conditions.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", conditions.join(" AND "))
        };

        let count_sql = format!("SELECT COUNT(*) FROM players {}", where_clause);
        let param_refs: Vec<&dyn rusqlite::ToSql> = params.iter().map(|p| p.as_ref()).collect();

        let total_filtered: usize = conn.query_row(&count_sql, &param_refs[..], |r| r.get(0))?;

        let limit = query.limit.unwrap_or(50);
        let offset = query.offset.unwrap_or(0);

        let sort_col = match query.sort_by.as_deref() {
            Some("pa") => "pa",
            Some("ca") => "ca",
            Some("headroom") => "(pa - ca)",
            Some("value") => "display_value",
            Some("age") => "age",
            Some("name") => "full_name",
            _ => "rpa",
        };
        let sort_dir = if query.sort_direction.as_deref() == Some("asc") {
            "ASC"
        } else {
            "DESC"
        };

        let select_sql = format!(
            "SELECT id, person_address, full_name, legal_full_name, club_id, club_name, division,
                    age, ca, pa, rpa, nationality, nation_code, is_eu_national, condition, sharpness,
                    wage_per_week, display_value, height_cm, weight_kg, contract_expires_year,
                    contract_expiry, is_on_loan, positions_json, left_foot, right_foot, personality, attributes_json
             FROM players {} ORDER BY {} {}, ca DESC LIMIT {} OFFSET {}",
            where_clause, sort_col, sort_dir, limit, offset
        );

        let mut stmt = conn.prepare(&select_sql)?;
        let player_iter = stmt.query_map(&param_refs[..], |row| {
            let addr_i64: i64 = row.get(1)?;
            let is_eu_int: i32 = row.get(13)?;
            let is_loan_int: i32 = row.get(22)?;
            let pos_str: String = row.get(23)?;
            let attr_str: String = row.get(27)?;

            let positions = serde_json::from_str(&pos_str).unwrap_or_default();
            let attributes = serde_json::from_str(&attr_str).unwrap_or_default();

            Ok(PlayerRecord {
                id: row.get(0)?,
                person_address: addr_i64 as u64,
                full_name: row.get(2)?,
                legal_full_name: row.get(3)?,
                club_id: row.get(4)?,
                club_name: row.get(5)?,
                division: row.get::<_, Option<String>>(6)?.unwrap_or_default(),
                age: row.get(7)?,
                ca: row.get(8)?,
                pa: row.get(9)?,
                rpa: row.get(10)?,
                nationality: row.get(11)?,
                nation_code: row.get::<_, Option<String>>(12)?.unwrap_or_default(),
                is_eu_national: is_eu_int == 1,
                condition: row.get(14)?,
                sharpness: row.get(15)?,
                wage_per_week: row.get(16)?,
                display_value: row.get(17)?,
                height_cm: row.get(18)?,
                weight_kg: row.get(19)?,
                contract_expires_year: row.get(20)?,
                contract_expiry: row.get(21)?,
                is_on_loan: is_loan_int == 1,
                positions,
                left_foot: row.get(24)?,
                right_foot: row.get(25)?,
                personality: row.get(26)?,
                attributes,
            })
        })?;

        let mut players = Vec::new();
        for p in player_iter {
            if let Ok(player) = p {
                players.push(player);
            }
        }

        let in_game_date = self
            .in_game_date
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| "Live Calendar".to_string());

        Ok(ScoutQueryResult {
            total_database,
            total_filtered,
            offset,
            limit,
            players,
            in_game_date,
        })
    }

    pub fn get_dominant_club_id(&self) -> Result<u32, rusqlite::Error> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT club_id FROM players WHERE club_id > 0 GROUP BY club_id ORDER BY COUNT(*) DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
    }

    pub fn get_distinct_club_excluding(&self, excluded_club_id: u32) -> Result<(u32, String), rusqlite::Error> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT club_id, club_name FROM players WHERE club_id > 0 AND club_id != ?1 GROUP BY club_id ORDER BY COUNT(*) DESC LIMIT 1",
            rusqlite::params![excluded_club_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
    }

    pub fn list_clubs_summary(
        &self,
        exclude_club_id: Option<u32>,
        limit: Option<usize>,
    ) -> Result<Vec<ClubSummary>, rusqlite::Error> {
        let conn = self.conn.lock().unwrap();
        let limit_val = limit.unwrap_or(500) as i64;

        let map_row = |r: &rusqlite::Row| -> Result<ClubSummary, rusqlite::Error> {
            let avg_raw: f64 = r.get(4)?;
            Ok(ClubSummary {
                club_id: r.get(0)?,
                club_name: r.get(1)?,
                division: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                player_count: r.get::<_, i64>(3)? as usize,
                avg_ca: ((avg_raw * 10.0).round() / 10.0) as f32,
            })
        };

        let mut clubs = Vec::new();
        if let Some(eid) = exclude_club_id.filter(|&id| id > 0) {
            let mut stmt = conn.prepare(
                "SELECT club_id, club_name, MAX(COALESCE(division, '')) AS division, COUNT(*) AS player_count, AVG(CAST(ca AS REAL)) AS avg_ca
                 FROM players
                 WHERE club_id > 0 AND TRIM(club_name) != '' AND club_name != 'Free Agent' AND club_id != ?1
                 GROUP BY club_id
                 ORDER BY avg_ca DESC, player_count DESC
                 LIMIT ?2",
            )?;
            let rows = stmt.query_map(params![eid as i64, limit_val], map_row)?;
            for row in rows {
                clubs.push(row?);
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT club_id, club_name, MAX(COALESCE(division, '')) AS division, COUNT(*) AS player_count, AVG(CAST(ca AS REAL)) AS avg_ca
                 FROM players
                 WHERE club_id > 0 AND TRIM(club_name) != '' AND club_name != 'Free Agent'
                 GROUP BY club_id
                 ORDER BY avg_ca DESC, player_count DESC
                 LIMIT ?1",
            )?;
            let rows = stmt.query_map(params![limit_val], map_row)?;
            for row in rows {
                clubs.push(row?);
            }
        }
        Ok(clubs)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fm_core::types::PositionFamiliarity;
    use std::collections::HashMap;

    #[test]
    fn test_sqlite_in_memory_scout_query() {
        let db = InMemoryPlayerDb::new().expect("Failed to create in-memory db");
        let sample = vec![
            PlayerRecord {
                id: 1,
                person_address: 0x1000,
                full_name: "Kylian Mbappé".to_string(),
                club_id: 1,
                club_name: "Real Madrid".to_string(),
                age: 26,
                ca: 188,
                pa: 195,
                rpa: 194.5,
                nationality: "France".to_string(),
                is_eu_national: true,
                condition: 100,
                sharpness: 100,
                wage_per_week: 400000,
                contract_expires_year: 2029,
                positions: vec![PositionFamiliarity { position: "STC".to_string(), rating: 20, familiarity: "Natural".to_string() }],
                left_foot: 15,
                right_foot: 20,
                personality: "Ambitious".to_string(),
                attributes: HashMap::new(),
                ..Default::default()
            },
            PlayerRecord {
                id: 2,
                person_address: 0x2000,
                full_name: "Endrick".to_string(),
                club_id: 1,
                club_name: "Real Madrid".to_string(),
                age: 18,
                ca: 145,
                pa: 180,
                rpa: 178.0,
                nationality: "Brazil".to_string(),
                is_eu_national: false,
                condition: 98,
                sharpness: 90,
                wage_per_week: 50000,
                contract_expires_year: 2030,
                positions: vec![PositionFamiliarity { position: "STC".to_string(), rating: 19, familiarity: "Natural".to_string() }],
                left_foot: 20,
                right_foot: 12,
                personality: "Determined".to_string(),
                attributes: HashMap::new(),
                ..Default::default()
            },
        ];

        db.insert_batch(&sample).expect("Failed to insert sample");

        // 1. Filter by min_ca >= 150
        let query = ScoutFilterQuery {
            min_ca: Some(150),
            ..Default::default()
        };
        let res = db.query_players(&query).expect("Query failed");
        assert_eq!(res.total_database, 2);
        assert_eq!(res.total_filtered, 1);
        assert_eq!(res.players[0].full_name, "Kylian Mbappé");

        // 2. Filter by search "endrick"
        let search_query = ScoutFilterQuery {
            search: Some("endrick".to_string()),
            ..Default::default()
        };
        let search_res = db.query_players(&search_query).expect("Search failed");
        assert_eq!(search_res.total_filtered, 1);
        assert_eq!(search_res.players[0].full_name, "Endrick");
    }

    #[test]
    fn test_sqlite_camelcase_filters_and_sorting() {
        let db = InMemoryPlayerDb::new().expect("Failed to create in-memory db");
        db.set_in_game_date("7 Jan 2037");

        let mut attrs1 = HashMap::new();
        attrs1.insert("pace".to_string(), 18);
        attrs1.insert("passing".to_string(), 14);

        let mut attrs2 = HashMap::new();
        attrs2.insert("pace".to_string(), 13);
        attrs2.insert("passing".to_string(), 17);

        let sample = vec![
            PlayerRecord {
                id: 10,
                full_name: "Fast Wing".to_string(),
                club_id: 5,
                club_name: "Paris FC".to_string(),
                division: "Ligue 1".to_string(),
                age: 19,
                ca: 120,
                pa: 170,
                rpa: 158.0,
                nationality: "France".to_string(),
                is_eu_national: true,
                wage_per_week: 2000,
                display_value: 500000,
                left_foot: 16,
                right_foot: 16,
                positions: vec![PositionFamiliarity { position: "AML".to_string(), rating: 20, familiarity: "Natural".to_string() }],
                attributes: attrs1,
                ..Default::default()
            },
            PlayerRecord {
                id: 11,
                full_name: "Deep Mid".to_string(),
                club_id: 5,
                club_name: "Paris FC".to_string(),
                division: "Ligue 1".to_string(),
                age: 26,
                ca: 145,
                pa: 155,
                rpa: 150.0,
                nationality: "Spain".to_string(),
                is_eu_national: true,
                wage_per_week: 40000,
                display_value: 15000000,
                left_foot: 8,
                right_foot: 20,
                positions: vec![PositionFamiliarity { position: "MC".to_string(), rating: 20, familiarity: "Natural".to_string() }],
                attributes: attrs2,
                ..Default::default()
            },
        ];
        db.insert_batch(&sample).unwrap();

        let json = r#"{"wonderkidsOnly":true,"foot":"both","minHeadroom":40,"minPace":16,"sortBy":"headroom","sortDirection":"desc"}"#;
        let query: ScoutFilterQuery = serde_json::from_str(json).expect("Failed camelCase deserialize");
        let res = db.query_players(&query).unwrap();
        assert_eq!(res.in_game_date, "7 Jan 2037");
        assert_eq!(res.total_filtered, 1);
        assert_eq!(res.players[0].full_name, "Fast Wing");
        assert_eq!(res.players[0].division, "Ligue 1");

        let perm_query: ScoutFilterQuery = serde_json::from_str(r#"{"transferType":"permanent","sortBy":"age","sortDirection":"asc"}"#).unwrap();
        let perm_res = db.query_players(&perm_query).unwrap();
        assert_eq!(perm_res.total_filtered, 1);
        assert_eq!(perm_res.players[0].id, 10);
    }
}
