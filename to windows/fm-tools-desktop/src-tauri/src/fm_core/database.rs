use rusqlite::{params, Connection};
use std::sync::Mutex;
use super::types::{PlayerRecord, ScoutFilterQuery, ScoutQueryResult};

pub struct InMemoryPlayerDb {
    conn: Mutex<Connection>,
    in_game_date: Mutex<String>,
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
                club_id INTEGER,
                club_name TEXT,
                age INTEGER,
                ca INTEGER,
                pa INTEGER,
                rpa REAL,
                nationality TEXT,
                is_eu_national INTEGER,
                condition INTEGER,
                sharpness INTEGER,
                wage_per_week INTEGER,
                contract_expires_year INTEGER,
                positions_json TEXT,
                left_foot INTEGER,
                right_foot INTEGER,
                personality TEXT,
                attributes_json TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_players_scout ON players (ca, pa, rpa, age, club_id);
            "
        )?;

        Ok(Self {
            conn: Mutex::new(conn),
            in_game_date: Mutex::new("Not Synced".to_string()),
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
                    id, person_address, full_name, club_id, club_name, age, ca, pa, rpa,
                    nationality, is_eu_national, condition, sharpness, wage_per_week,
                    contract_expires_year, positions_json, left_foot, right_foot, personality, attributes_json
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)"
            )?;

            for p in players {
                let positions_json = serde_json::to_string(&p.positions).unwrap_or_else(|_| "[]".to_string());
                let attributes_json = serde_json::to_string(&p.attributes).unwrap_or_else(|_| "{}".to_string());
                stmt.execute(params![
                    p.id,
                    p.person_address as i64,
                    p.full_name,
                    p.club_id,
                    p.club_name,
                    p.age,
                    p.ca,
                    p.pa,
                    p.rpa,
                    p.nationality,
                    if p.is_eu_national { 1 } else { 0 },
                    p.condition,
                    p.sharpness,
                    p.wage_per_week,
                    p.contract_expires_year,
                    positions_json,
                    p.left_foot,
                    p.right_foot,
                    p.personality,
                    attributes_json,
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
                conditions.push("(full_name LIKE ? OR club_name LIKE ?)".to_string());
                let pattern = format!("%{}%", search.trim());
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

        let select_sql = format!(
            "SELECT id, person_address, full_name, club_id, club_name, age, ca, pa, rpa,
                    nationality, is_eu_national, condition, sharpness, wage_per_week,
                    contract_expires_year, positions_json, left_foot, right_foot, personality, attributes_json
             FROM players {} ORDER BY rpa DESC, ca DESC LIMIT {} OFFSET {}",
            where_clause, limit, offset
        );

        let mut stmt = conn.prepare(&select_sql)?;
        let player_iter = stmt.query_map(&param_refs[..], |row| {
            let addr_i64: i64 = row.get(1)?;
            let is_eu_int: i32 = row.get(10)?;
            let pos_str: String = row.get(15)?;
            let attr_str: String = row.get(19)?;

            let positions = serde_json::from_str(&pos_str).unwrap_or_default();
            let attributes = serde_json::from_str(&attr_str).unwrap_or_default();

            Ok(PlayerRecord {
                id: row.get(0)?,
                person_address: addr_i64 as u64,
                full_name: row.get(2)?,
                club_id: row.get(3)?,
                club_name: row.get(4)?,
                age: row.get(5)?,
                ca: row.get(6)?,
                pa: row.get(7)?,
                rpa: row.get(8)?,
                nationality: row.get(9)?,
                is_eu_national: is_eu_int == 1,
                condition: row.get(11)?,
                sharpness: row.get(12)?,
                wage_per_week: row.get(13)?,
                contract_expires_year: row.get(14)?,
                positions,
                left_foot: row.get(16)?,
                right_foot: row.get(17)?,
                personality: row.get(18)?,
                attributes,
                ..Default::default()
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
}
