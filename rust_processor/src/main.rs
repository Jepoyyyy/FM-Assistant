use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::BufReader;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NumericScalars {
    pub ca: Option<i32>,
    pub pa: Option<i32>,
    #[serde(rename = "conditionRaw")]
    pub condition_raw: Option<i32>,
    #[serde(rename = "fitnessRaw")]
    pub fitness_raw: Option<i32>,
    #[serde(rename = "birthDay")]
    pub birth_day: Option<i32>,
    #[serde(rename = "birthYear")]
    pub birth_year: Option<i32>,
    #[serde(rename = "joinDay")]
    pub join_day: Option<i32>,
    #[serde(rename = "joinYear")]
    pub join_year: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PointersHex {
    #[serde(rename = "nationPtr")]
    pub nation_ptr: Option<String>,
    #[serde(rename = "cityPtr")]
    pub city_ptr: Option<String>,
    #[serde(rename = "clubPtr")]
    pub club_ptr: Option<String>,
    #[serde(rename = "contractPtr")]
    pub contract_ptr: Option<String>,
    #[serde(rename = "formPtr")]
    pub form_ptr: Option<String>,
    #[serde(rename = "matchPtr")]
    pub match_ptr: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawEntity {
    #[serde(rename = "addressHex")]
    pub address_hex: String,
    #[serde(rename = "nameVarchar")]
    pub name_varchar: Option<String>,
    pub uid: Option<u64>,
    #[serde(rename = "numericScalars")]
    pub numeric_scalars: Option<NumericScalars>,
    #[serde(rename = "pointersHex")]
    pub pointers_hex: Option<PointersHex>,
    #[serde(rename = "positionsRaw", default)]
    pub positions_raw: Vec<u8>,
    #[serde(rename = "attributesRaw", default)]
    pub attributes_raw: Vec<u8>,
}

#[derive(Debug, Serialize)]
pub struct SummaryReport {
    pub total_raw_entities: usize,
    pub total_chunks_processed: usize,
    pub exact_address_duplicates_removed: usize,
    pub subobject_0xa0_pairs_merged: usize,
    pub total_unique_clean_entities: usize,
    pub total_pemain: usize,
    pub total_staf_non_pemain: usize,
    pub total_penghargaan_award: usize,
    pub total_klub: usize,
    pub total_kompetisi: usize,
    pub total_stadion_fasilitas: usize,
    pub total_token_ui: usize,
    pub total_lain_lain: usize,
    pub sample_top_players: Vec<PlayerSample>,
    pub sample_top_staff: Vec<StaffSample>,
}

#[derive(Debug, Serialize)]
pub struct PlayerSample {
    pub name: String,
    pub uid: u64,
    pub ca: i32,
    pub pa: i32,
    pub address: String,
}

#[derive(Debug, Serialize)]
pub struct StaffSample {
    pub name: String,
    pub uid: u64,
    pub address: String,
}

fn parse_hex_address(hex_str: &str) -> u64 {
    let clean = hex_str.trim_start_matches("0x").trim_start_matches("0X");
    u64::from_str_radix(clean, 16).unwrap_or(0)
}

fn is_stadium_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains("stadium")
        || lower.contains("stadio")
        || lower.contains("stade")
        || lower.contains("stadyum")
        || lower.contains("arena")
        || lower.contains("park")
        || lower.contains("ground")
        || lower.contains("campo")
        || lower.contains("comunale")
        || lower.contains("polideportivo")
        || lower.contains("saha")
        || lower.contains("centre")
        || lower.contains("sportplatz")
        || lower.contains("sportcomplex")
        || lower.contains("estádio")
        || lower.contains("estadio")
        || lower.contains("estadi")
        || lower.contains("complex")
        || lower.contains("the shed")
        || lower.contains("the bush")
        || lower.contains("estates")
}

fn is_competition_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains("league")
        || lower.contains("liga")
        || lower.contains("cup")
        || lower.contains("copa")
        || lower.contains("championship")
        || lower.contains("trophy")
        || lower.contains("division")
        || lower.contains("turnamen")
        || lower.contains("premiership")
        || lower.contains("serie a")
        || lower.contains("serie b")
}

fn is_club_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains(" fc")
        || lower.starts_with("fc ")
        || lower.contains(" cf")
        || lower.starts_with("cf ")
        || lower.contains(" club")
        || lower.starts_with("club ")
        || lower.contains("united")
        || lower.contains("city")
        || lower.contains("town")
        || lower.contains("sporting")
        || lower.contains("athletic")
        || lower.contains("rovers")
        || lower.contains("wanderers")
}

fn is_award_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains("award")
        || lower.contains("of the year")
        || lower.contains("of the month")
        || lower.contains("of the week")
        || lower.contains("best xi")
        || lower.contains("golden boot")
        || lower.contains("personality of the year")
        || lower.contains("ballon d'or")
}

fn is_ui_token(name: &str) -> bool {
    if name.len() <= 4 {
        return true;
    }
    let lower = name.to_lowercase();
    lower == "true"
        || lower == "false"
        || lower == "none"
        || lower == "null"
        || lower.starts_with("--")
        || lower.starts_with("[")
        || lower.starts_with("widget")
        || lower.starts_with("panel")
        || lower.starts_with("table")
        || lower.contains("separator")
        || lower.contains("border")
        || lower.contains("dialog")
        || lower.contains("interview")
        || lower.contains("confidence")
        || lower.starts_with("tc")
        || lower.starts_with("pjj")
        || lower.starts_with("hot")
}

fn main() {
    let start_time = Instant::now();
    println!("================================================================");
    println!("   RUST HIGH-PERFORMANCE PROCESSOR: CHUNKS 001 - 065           ");
    println!("================================================================");

    let chunk_dir = PathBuf::from("D:/FM/raw_snapshot_chunks");
    if !chunk_dir.exists() {
        eprintln!("Error: Directory {:?} tidak ditemukan!", chunk_dir);
        return;
    }

    let mut chunk_files: Vec<PathBuf> = fs::read_dir(&chunk_dir)
        .expect("Gagal membaca direktori chunk")
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| {
            if let Some(name) = p.file_name().and_then(|s| s.to_str()) {
                name.starts_with("chunk_") && name.ends_with(".json")
            } else {
                false
            }
        })
        .collect();

    chunk_files.sort();
    let total_chunk_files = chunk_files.len();
    println!("Ditemukan {} file chunk untuk diproses secara paralel.", total_chunk_files);

    // Parallel load and parse using Rayon
    let processed_files_count = AtomicUsize::new(0);
    let all_entities: Vec<RawEntity> = chunk_files
        .par_iter()
        .flat_map(|path| {
            let file = match File::open(path) {
                Ok(f) => f,
                Err(e) => {
                    eprintln!("Gagal membuka {:?}: {}", path, e);
                    return Vec::new();
                }
            };
            let reader = BufReader::new(file);
            let entities: Vec<RawEntity> = match serde_json::from_reader(reader) {
                Ok(data) => data,
                Err(e) => {
                    eprintln!("Gagal parse JSON {:?}: {}", path, e);
                    Vec::new()
                }
            };
            let done = processed_files_count.fetch_add(1, Ordering::Relaxed) + 1;
            if done % 10 == 0 || done == total_chunk_files {
                println!("  [PROGRESS] Selesai membaca & parsing {} / {} chunks...", done, total_chunk_files);
            }
            entities
        })
        .collect();

    let raw_total = all_entities.len();
    println!("Total entitas mentah yang dimuat: {} entitas.", raw_total);

    // Phase 1: Deduplicate exact memory address
    let mut address_map: HashMap<u64, RawEntity> = HashMap::with_capacity(raw_total);
    for entity in all_entities {
        let addr = parse_hex_address(&entity.address_hex);
        address_map.entry(addr).or_insert(entity);
    }
    let after_exact_dedup = address_map.len();
    let exact_dup_count = raw_total - after_exact_dedup;
    println!("Deduplikasi alamat eksak selesai. {} duplikat dihapus. {} unik.", exact_dup_count, after_exact_dedup);

    // Phase 2: Detect and merge 0xA0 sub-object pairs
    let mut uid_groups: HashMap<u64, Vec<u64>> = HashMap::new();
    for (addr, entity) in &address_map {
        if let Some(uid) = entity.uid {
            if uid > 1000 && uid != 4294967295 {
                uid_groups.entry(uid).or_default().push(*addr);
            }
        }
    }

    let mut subobjects_to_remove: HashSet<u64> = HashSet::new();
    let mut subobject_pairs_count = 0;

    for (_uid, mut addrs) in uid_groups {
        if addrs.len() > 1 {
            addrs.sort();
            for i in 0..addrs.len() {
                for j in (i + 1)..addrs.len() {
                    let a = addrs[i];
                    let b = addrs[j];
                    if b.saturating_sub(a) == 0xA0 {
                        let ent_a = &address_map[&a];
                        let ent_b = &address_map[&b];

                        let ca_a = ent_a.numeric_scalars.as_ref().and_then(|s| s.ca).unwrap_or(0);
                        let ca_b = ent_b.numeric_scalars.as_ref().and_then(|s| s.ca).unwrap_or(0);
                        let pa_a = ent_a.numeric_scalars.as_ref().and_then(|s| s.pa).unwrap_or(0);
                        let pa_b = ent_b.numeric_scalars.as_ref().and_then(|s| s.pa).unwrap_or(0);

                        let pos_a = ent_a.positions_raw.iter().any(|&x| x > 0);
                        let pos_b = ent_b.positions_raw.iter().any(|&x| x > 0);

                        if (ca_a > 0 && pa_a > 0) || pos_a {
                            subobjects_to_remove.insert(b);
                        } else if (ca_b > 0 && pa_b > 0) || pos_b {
                            subobjects_to_remove.insert(a);
                        } else {
                            subobjects_to_remove.insert(b);
                        }
                        subobject_pairs_count += 1;
                    }
                }
            }
        }
    }

    println!("Deduplikasi C++ sub-objek 0xA0 selesai. {} pasangan sub-objek teridentifikasi.", subobject_pairs_count);

    // Phase 3: Classification of Clean Entities
    let mut total_pemain = 0;
    let mut total_staf = 0;
    let mut total_awards = 0;
    let mut total_klub = 0;
    let mut total_kompetisi = 0;
    let mut total_stadion = 0;
    let mut total_ui = 0;
    let mut total_lain = 0;

    let mut top_players_sample: Vec<PlayerSample> = Vec::new();
    let mut top_staff_sample: Vec<StaffSample> = Vec::new();

    for (addr, entity) in &address_map {
        if subobjects_to_remove.contains(addr) {
            continue;
        }

        let name = match &entity.name_varchar {
            Some(n) if !n.trim().is_empty() => n.trim(),
            _ => {
                total_lain += 1;
                continue;
            }
        };

        let uid = entity.uid.unwrap_or(0);
        let has_valid_uid = uid > 1000 && uid != 4294967295;

        let ca = entity.numeric_scalars.as_ref().and_then(|s| s.ca).unwrap_or(0);
        let pa = entity.numeric_scalars.as_ref().and_then(|s| s.pa).unwrap_or(0);

        let has_positions = entity.positions_raw.iter().any(|&x| x > 0 && x <= 20);
        let attr_non_zero = entity.attributes_raw.iter().filter(|&&x| x > 0).count();

        if is_ui_token(name) {
            total_ui += 1;
        } else if is_award_name(name) {
            total_awards += 1;
        } else if is_stadium_name(name) {
            total_stadion += 1;
        } else if is_competition_name(name) {
            total_kompetisi += 1;
        } else if is_club_name(name) {
            total_klub += 1;
        } else if has_valid_uid {
            if ca > 0 && pa > 0 && (has_positions || attr_non_zero >= 5) && !is_stadium_name(name) {
                total_pemain += 1;
                if top_players_sample.len() < 15 && ca >= 140 {
                    top_players_sample.push(PlayerSample {
                        name: name.to_string(),
                        uid,
                        ca,
                        pa,
                        address: format!("0x{:x}", addr),
                    });
                }
            } else {
                total_staf += 1;
                if top_staff_sample.len() < 10 && name.len() >= 3 && !name.starts_with("-") {
                    top_staff_sample.push(StaffSample {
                        name: name.to_string(),
                        uid,
                        address: format!("0x{:x}", addr),
                    });
                }
            }
        } else {
            total_lain += 1;
        }
    }

    let total_clean = after_exact_dedup - subobjects_to_remove.len();
    let duration = start_time.elapsed();

    println!("\n================================================================");
    println!("          HASIL AKHIR PROSES ENTIRE SNAPSHOT (CHUNK 1 - 65)     ");
    println!("================================================================");
    println!("  ⚡ Waktu Eksekusi Rust Engine   : {:.2?}", duration);
    println!("  📦 Total Entitas Mentah Di-load : {}", raw_total);
    println!("  🔗 Pasangan Sub-Objek 0xA0      : {}", subobject_pairs_count);
    println!("  ✨ Total Entitas Bersih Tersisa : {}", total_clean);
    println!("----------------------------------------------------------------");
    println!("  ⚽ JUMLAH PEMAIN SEPAK BOLA    : {} pemain", total_pemain);
    println!("  👔 JUMLAH NON-STAF / STAF      : {} staf / non-pemain", total_staf);
    println!("  🏅 JUMLAH PENGHARGAAN / AWARDS : {} penghargaan", total_awards);
    println!("  🏟️ JUMLAH STADION & FASILITAS   : {} stadion", total_stadion);
    println!("  🛡️ JUMLAH KLUB SEPAK BOLA      : {} klub", total_klub);
    println!("  🏆 JUMLAH KOMPETISI / LIGA     : {} kompetisi", total_kompetisi);
    println!("  🖥️ JUMLAH TOKEN UI & CONFIG    : {} token", total_ui);
    println!("  📄 JUMLAH ENTITAS LAIN         : {} entitas", total_lain);
    println!("================================================================\n");

    let report = SummaryReport {
        total_raw_entities: raw_total,
        total_chunks_processed: total_chunk_files,
        exact_address_duplicates_removed: exact_dup_count,
        subobject_0xa0_pairs_merged: subobject_pairs_count,
        total_unique_clean_entities: total_clean,
        total_pemain,
        total_staf_non_pemain: total_staf,
        total_penghargaan_award: total_awards,
        total_klub,
        total_kompetisi,
        total_stadion_fasilitas: total_stadion,
        total_token_ui: total_ui,
        total_lain_lain: total_lain,
        sample_top_players: top_players_sample,
        sample_top_staff: top_staff_sample,
    };

    let out_json_path = "D:/FM/hasil_analisis_chunk_1_65.json";
    let file = File::create(out_json_path).expect("Gagal membuat file JSON hasil");
    serde_json::to_writer_pretty(file, &report).expect("Gagal menulis JSON hasil");
    println!("Laporan JSON lengkap disimpan di: {}", out_json_path);
}
