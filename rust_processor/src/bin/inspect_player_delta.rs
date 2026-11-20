use std::ffi::c_void;
use std::io::{self, Write};

const TH32CS_SNAPPROCESS: u32 = 0x00000002;
const TH32CS_SNAPMODULE: u32 = 0x00000008;
const TH32CS_SNAPMODULE32: u32 = 0x00000010;
const PROCESS_VM_READ: u32 = 0x0010;
const PROCESS_VM_WRITE: u32 = 0x0020;
const PROCESS_VM_OPERATION: u32 = 0x0008;
const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
const PAGE_EXECUTE_READWRITE: u32 = 0x40;

#[repr(C)]
struct ProcessEntry32W {
    dw_size: u32,
    cnt_usage: u32,
    th32_process_id: u32,
    th32_default_heap_id: usize,
    th32_module_id: u32,
    cnt_threads: u32,
    th32_parent_process_id: u32,
    pc_pri_class_base: i32,
    dw_flags: u32,
    sz_exe_file: [u16; 260],
}

#[repr(C)]
struct ModuleEntry32W {
    dw_size: u32,
    th32_module_id: u32,
    th32_process_id: u32,
    glbl_cnt_usage: u32,
    proccnt_usage: u32,
    mod_base_addr: *mut u8,
    mod_base_size: u32,
    h_module: *mut c_void,
    sz_module: [u16; 256],
    sz_exe_path: [u16; 260],
}

unsafe extern "system" {
    fn CreateToolhelp32Snapshot(dwFlags: u32, th32ProcessID: u32) -> *mut c_void;
    fn Process32FirstW(hSnapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
    fn Process32NextW(hSnapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
    fn Module32FirstW(hSnapshot: *mut c_void, lpme: *mut ModuleEntry32W) -> i32;
    fn Module32NextW(hSnapshot: *mut c_void, lpme: *mut ModuleEntry32W) -> i32;
    fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut c_void;
    fn ReadProcessMemory(hProcess: *mut c_void, lpBaseAddress: *const c_void, lpBuffer: *mut c_void, nSize: usize, lpNumberOfBytesRead: *mut usize) -> i32;
    fn WriteProcessMemory(hProcess: *mut c_void, lpBaseAddress: *mut c_void, lpBuffer: *const c_void, nSize: usize, lpNumberOfBytesWritten: *mut usize) -> i32;
    fn VirtualProtectEx(hProcess: *mut c_void, lpAddress: *mut c_void, dwSize: usize, flNewProtect: u32, lpflOldProtect: *mut u32) -> i32;
    fn CloseHandle(hObject: *mut c_void) -> i32;
}

fn find_fm_process() -> Option<(u32, u64)> {
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap.is_null() || snap == (-1isize as *mut c_void) {
            return None;
        }
        let mut pe: ProcessEntry32W = std::mem::zeroed();
        pe.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
        let mut pid = None;
        if Process32FirstW(snap, &mut pe) != 0 {
            loop {
                let len = pe.sz_exe_file.iter().position(|&c| c == 0).unwrap_or(260);
                let name = String::from_utf16_lossy(&pe.sz_exe_file[..len]);
                if name.eq_ignore_ascii_case("fm.exe") {
                    pid = Some(pe.th32_process_id);
                    break;
                }
                if Process32NextW(snap, &mut pe) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
        let target_pid = pid?;

        let msnap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, target_pid);
        if msnap.is_null() || msnap == (-1isize as *mut c_void) {
            return Some((target_pid, 0x140000000));
        }
        let mut me: ModuleEntry32W = std::mem::zeroed();
        me.dw_size = std::mem::size_of::<ModuleEntry32W>() as u32;
        let mut base = 0x140000000u64;
        if Module32FirstW(msnap, &mut me) != 0 {
            loop {
                let len = me.sz_module.iter().position(|&c| c == 0).unwrap_or(256);
                let name = String::from_utf16_lossy(&me.sz_module[..len]);
                if name.eq_ignore_ascii_case("fm.exe") {
                    base = me.mod_base_addr as u64;
                    break;
                }
                if Module32NextW(msnap, &mut me) == 0 {
                    break;
                }
            }
        }
        CloseHandle(msnap);
        Some((target_pid, base))
    }
}

fn read_mem(h_proc: *mut c_void, addr: u64, buf: &mut [u8]) -> bool {
    if addr < 0x10000 || addr > 0x7FFFFFFFFFFF {
        return false;
    }
    let mut bytes_read: usize = 0;
    let ok = unsafe {
        ReadProcessMemory(
            h_proc,
            addr as *const c_void,
            buf.as_mut_ptr() as *mut c_void,
            buf.len(),
            &mut bytes_read,
        )
    };
    ok != 0 && bytes_read == buf.len()
}

fn read_u64(h_proc: *mut c_void, addr: u64) -> Option<u64> {
    let mut b = [0u8; 8];
    if read_mem(h_proc, addr, &mut b) {
        Some(u64::from_le_bytes(b))
    } else {
        None
    }
}

fn read_u32(h_proc: *mut c_void, addr: u64) -> Option<u32> {
    let mut b = [0u8; 4];
    if read_mem(h_proc, addr, &mut b) {
        Some(u32::from_le_bytes(b))
    } else {
        None
    }
}

fn read_fm_string(h_proc: *mut c_void, ptr: u64) -> String {
    if ptr < 0x1000000 || ptr > 0x7FFFFFFFFFFF {
        return String::new();
    }
    let mut b = [0u8; 96];
    if !read_mem(h_proc, ptr, &mut b) {
        return String::new();
    }
    let len = u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize;
    if len == 0 || len > 80 || 4 + len > b.len() {
        return String::new();
    }
    String::from_utf8_lossy(&b[4..4 + len]).trim().to_string()
}

fn resolve_vector(h_proc: *mut c_void, table_base: u64, offset: u64) -> Option<(u64, u64, usize)> {
    let ptr1 = read_u64(h_proc, table_base.wrapping_add(offset))?;
    if ptr1 < 0x10000 || ptr1 > 0x7FFFFFFFFFFF {
        return None;
    }
    let vec_addr = read_u64(h_proc, ptr1.wrapping_add(0x80))?;
    if vec_addr < 0x10000 || vec_addr > 0x7FFFFFFFFFFF {
        return None;
    }
    let v_start = read_u64(h_proc, vec_addr)?;
    let v_end = read_u64(h_proc, vec_addr.wrapping_add(8))?;
    if v_end < v_start || (v_end - v_start) % 8 != 0 {
        return None;
    }
    let count = ((v_end - v_start) / 8) as usize;
    Some((v_start, v_end, count))
}

fn write_bytes(h_proc: *mut c_void, addr: u64, bytes: &[u8]) -> bool {
    let mut old_prot = 0u32;
    unsafe {
        if VirtualProtectEx(h_proc, addr as *mut c_void, bytes.len(), PAGE_EXECUTE_READWRITE, &mut old_prot) == 0 {
            return false;
        }
        let mut written = 0;
        let res = WriteProcessMemory(h_proc, addr as *mut c_void, bytes.as_ptr() as *const c_void, bytes.len(), &mut written);
        let mut dummy = 0;
        VirtualProtectEx(h_proc, addr as *mut c_void, bytes.len(), old_prot, &mut dummy);
        res != 0 && written == bytes.len()
    }
}

struct PlayerPointers {
    uid: u32,
    name: String,
    person_base: u64,
    player_data_base: u64,
    condition_sub_ptr: u64,
    ratings_arr_ptr: u64,
    matches_arr_ptr: u64,
    contract_ptr: u64,
    club_ptr: u64,
    morale_status_ptr: u64,
}

fn find_player_by_uid(h_proc: *mut c_void, table_base: u64, target_uid: u32) -> Option<PlayerPointers> {
    let (v_start, v_end, count) = resolve_vector(h_proc, table_base, 0xB8)?;
    println!("[INFO] PeopleVector memuat {} entitas. Memindai UID: {}...", count, target_uid);

    let bytes_to_read = (v_end - v_start) as usize;
    let mut raw_ptrs = vec![0u8; bytes_to_read];
    if !read_mem(h_proc, v_start, &mut raw_ptrs) {
        return None;
    }

    for chunk in raw_ptrs.chunks_exact(8) {
        let person_ptr = u64::from_le_bytes(chunk.try_into().unwrap());
        if person_ptr < 0x10000 || person_ptr > 0x7FFFFFFFFFFF {
            continue;
        }

        let mut buf_check = [0u8; 0x16C];
        if !read_mem(h_proc, person_ptr, &mut buf_check) {
            continue;
        }

        let uid = u32::from_le_bytes(buf_check[0x0C..0x10].try_into().unwrap());
        if uid == target_uid {
            let vtable = u64::from_le_bytes(buf_check[0..8].try_into().unwrap());
            let vtable_low16 = (vtable & 0xFFFF) as u16;
            let is_staff = vtable_low16 == 0xECB8 || vtable_low16 == 0x45B8 || vtable_low16 == 0xCC08;
            let sub_offset = if is_staff { 0x368u64 } else { 0x278u64 };
            let player_data_base = person_ptr - sub_offset;

            let name_ptr = u64::from_le_bytes(buf_check[0x48..0x50].try_into().unwrap());
            let name = read_fm_string(h_proc, name_ptr);

            // Read internal pointers from PlayerDataBase (0x458 bytes)
            let mut pd_buf = [0u8; 0x458];
            read_mem(h_proc, player_data_base, &mut pd_buf);

            let condition_sub_ptr = u64::from_le_bytes(pd_buf[0x0F0..0x0F8].try_into().unwrap());
            let ratings_arr_ptr = u64::from_le_bytes(pd_buf[0x0F8..0x100].try_into().unwrap());
            let matches_arr_ptr = u64::from_le_bytes(pd_buf[0x100..0x108].try_into().unwrap());
            let contract_ptr = u64::from_le_bytes(pd_buf[0x168..0x170].try_into().unwrap());
            let club_ptr = u64::from_le_bytes(pd_buf[0x1D8..0x1E0].try_into().unwrap());
            let morale_status_ptr = u64::from_le_bytes(pd_buf[0x330..0x338].try_into().unwrap());

            return Some(PlayerPointers {
                uid,
                name,
                person_base: person_ptr,
                player_data_base,
                condition_sub_ptr,
                ratings_arr_ptr,
                matches_arr_ptr,
                contract_ptr,
                club_ptr,
                morale_status_ptr,
            });
        }
    }
    None
}

fn main() {
    println!("=======================================================================");
    println!("   FM24 REVERSE ENGINEERING SUITE: INTERACTIVE DELTA INSPECTOR        ");
    println!("   Target: Moral, Cedera (Instant Heal), Kontrak & Posisi              ");
    println!("=======================================================================");

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan! Buka game FM24 terlebih dahulu.");
            return;
        }
    };
    println!("[INFO] Menemukan fm.exe (PID: {}, Base: 0x{:X})", pid, base);

    let h_proc = unsafe {
        OpenProcess(PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION, 0, pid)
    };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle proses fm.exe.");
        return;
    }

    // Known Global Table RVAs (Steam 24.4.2 = 0x642EC80)
    let table_base = base + 0x642EC80;
    println!("[INFO] Global Table Address: 0x{:X}", table_base);

    // Invariant Check
    let cont = resolve_vector(h_proc, table_base, 0x70);
    let inj = resolve_vector(h_proc, table_base, 0xC8);
    match (cont, inj) {
        (Some((_, _, c)), Some((_, _, i))) if c == 7 && i == 28 => {
            println!("[VERIFIKASI] Double-Invariant 100% VALID: Continents={}, Injuries={}", c, i);
        }
        _ => {
            println!("[WARNING] Invariant tidak cocok atau game bukan Steam 24.4.2!");
        }
    }

    // Input target UID
    print!("\nMasukkan UID pemain target (contoh: 2002098543 / 2002098549): ");
    io::stdout().flush().unwrap();
    let mut uid_str = String::new();
    io::stdin().read_line(&mut uid_str).unwrap();
    let target_uid: u32 = match uid_str.trim().parse() {
        Ok(u) => u,
        Err(_) => {
            println!("[ERROR] UID tidak valid!");
            return;
        }
    };

    let p = match find_player_by_uid(h_proc, table_base, target_uid) {
        Some(ptrs) => ptrs,
        None => {
            eprintln!("[ERROR] Pemain dengan UID {} tidak ditemukan di PeopleVector!", target_uid);
            return;
        }
    };

    println!("\n[TERKUNCI] Pemain: {} (UID: {})", p.name, p.uid);
    println!("  ├── PersonBase            : 0x{:X}", p.person_base);
    println!("  ├── PlayerDataBase        : 0x{:X} (0x458 bytes)", p.player_data_base);
    println!("  ├── Condition Sub-Struct  : 0x{:X} (Offset +0x0F0)", p.condition_sub_ptr);
    println!("  ├── Morale Status Struct  : 0x{:X} (Offset +0x330)", p.morale_status_ptr);
    println!("  ├── Contract Struct       : 0x{:X} (Offset +0x168)", p.contract_ptr);
    println!("  └── Club Struct           : 0x{:X} (Offset +0x1D8)", p.club_ptr);

    loop {
        println!("\n-----------------------------------------------------------------------");
        println!("MENU RISET INTERAKTIF:");
        println!("  1. Ambil Snapshot T1 (Sebelum Aksi Game)");
        println!("  2. Bandingkan Snapshot T2 vs T1 (Differential Delta Finder)");
        println!("  3. Inspeksi Dump Memori Morale (+0x330)");
        println!("  4. Inspeksi Dump Memori Kondisi & Cedera (+0x0F0)");
        println!("  5. Inspeksi Dump Memori Kontrak (+0x168)");
        println!("  0. Keluar");
        print!("Pilih menu [0-5]: ");
        io::stdout().flush().unwrap();

        let mut choice = String::new();
        if io::stdin().read_line(&mut choice).unwrap_or(0) == 0 {
            break;
        }
        match choice.trim() {
            "1" => {
                let mut snap_pd = vec![0u8; 0x458];
                read_mem(h_proc, p.player_data_base, &mut snap_pd);

                let mut snap_morale = vec![0u8; 256];
                if p.morale_status_ptr > 0x10000 {
                    read_mem(h_proc, p.morale_status_ptr, &mut snap_morale);
                }

                let mut snap_cond = vec![0u8; 256];
                if p.condition_sub_ptr > 0x10000 {
                    read_mem(h_proc, p.condition_sub_ptr, &mut snap_cond);
                }

                let mut snap_contract = vec![0u8; 512];
                if p.contract_ptr > 0x10000 {
                    read_mem(h_proc, p.contract_ptr, &mut snap_contract);
                }

                // Save to local temporary binary cache
                std::fs::write("D:/FM/delta_snap_t1_pd.bin", &snap_pd).unwrap();
                std::fs::write("D:/FM/delta_snap_t1_morale.bin", &snap_morale).unwrap();
                std::fs::write("D:/FM/delta_snap_t1_cond.bin", &snap_cond).unwrap();
                std::fs::write("D:/FM/delta_snap_t1_contract.bin", &snap_contract).unwrap();

                println!("[SUKSES] Snapshot T1 berhasil disimpan!");
                println!(">>> Sekarang lakukan aksi di game FM24 (puji pemain, ubah moral, cedera, dll).");
                println!(">>> Setelah game berubah, pilih Menu 2 untuk melihat delta!");
            }
            "2" => {
                if !std::path::Path::new("D:/FM/delta_snap_t1_pd.bin").exists() {
                    println!("[ERROR] Ambil Snapshot T1 terlebih dahulu via Menu 1!");
                    continue;
                }

                let t1_pd = std::fs::read("D:/FM/delta_snap_t1_pd.bin").unwrap();
                let t1_morale = std::fs::read("D:/FM/delta_snap_t1_morale.bin").unwrap();
                let t1_cond = std::fs::read("D:/FM/delta_snap_t1_cond.bin").unwrap();
                let t1_contract = std::fs::read("D:/FM/delta_snap_t1_contract.bin").unwrap();

                let mut t2_pd = vec![0u8; 0x458];
                read_mem(h_proc, p.player_data_base, &mut t2_pd);

                let mut t2_morale = vec![0u8; 256];
                if p.morale_status_ptr > 0x10000 {
                    read_mem(h_proc, p.morale_status_ptr, &mut t2_morale);
                }

                let mut t2_cond = vec![0u8; 256];
                if p.condition_sub_ptr > 0x10000 {
                    read_mem(h_proc, p.condition_sub_ptr, &mut t2_cond);
                }

                let mut t2_contract = vec![0u8; 512];
                if p.contract_ptr > 0x10000 {
                    read_mem(h_proc, p.contract_ptr, &mut t2_contract);
                }

                println!("\n=======================================================");
                println!("   HASIL DELTA ANALISIS T1 vs T2 (PERUBAHAN MEMORI)    ");
                println!("=======================================================");

                // 1. Diffs in PlayerDataBase (0x458 bytes)
                println!("[DELTA PlayerDataBase (0x458 bytes)]:");
                let mut pd_diffs = 0;
                for i in 0..t1_pd.len() {
                    if t1_pd[i] != t2_pd[i] {
                        pd_diffs += 1;
                        let u16_t1 = if i + 1 < t1_pd.len() { u16::from_le_bytes([t1_pd[i], t1_pd[i+1]]) } else { t1_pd[i] as u16 };
                        let u16_t2 = if i + 1 < t2_pd.len() { u16::from_le_bytes([t2_pd[i], t2_pd[i+1]]) } else { t2_pd[i] as u16 };
                        println!("  - Offset +0x{:03X} : Byte [0x{:02X} -> 0x{:02X}] | uint16 [{} -> {}]", i, t1_pd[i], t2_pd[i], u16_t1, u16_t2);
                    }
                }
                if pd_diffs == 0 {
                    println!("  (Tidak ada perubahan byte pada PlayerDataBase)");
                }

                // 2. Diffs in Morale Status Struct (+0x330)
                println!("\n[DELTA Morale Status Struct (+0x330)]:");
                let mut m_diffs = 0;
                for i in 0..t1_morale.len().min(t2_morale.len()) {
                    if t1_morale[i] != t2_morale[i] {
                        m_diffs += 1;
                        println!("  - Morale +0x{:02X} : Byte [0x{:02X} -> 0x{:02X}] (Dec: {} -> {})", i, t1_morale[i], t2_morale[i], t1_morale[i], t2_morale[i]);
                    }
                }
                if m_diffs == 0 {
                    println!("  (Tidak ada perubahan byte pada Morale Struct)");
                }

                // 3. Diffs in Condition & Injury Struct (+0x0F0)
                println!("\n[DELTA Condition/Injury Struct (+0x0F0)]:");
                let mut c_diffs = 0;
                for i in 0..t1_cond.len().min(t2_cond.len()) {
                    if t1_cond[i] != t2_cond[i] {
                        c_diffs += 1;
                        println!("  - Condition +0x{:02X} : Byte [0x{:02X} -> 0x{:02X}] (Dec: {} -> {})", i, t1_cond[i], t2_cond[i], t1_cond[i], t2_cond[i]);
                    }
                }
                if c_diffs == 0 {
                    println!("  (Tidak ada perubahan byte pada Condition/Injury Struct)");
                }

                // 4. Diffs in Contract Struct (+0x168)
                println!("\n[DELTA Contract Struct (+0x168)]:");
                let mut ct_diffs = 0;
                for i in 0..t1_contract.len().min(t2_contract.len()) {
                    if t1_contract[i] != t2_contract[i] {
                        ct_diffs += 1;
                        println!("  - Contract +0x{:02X} : Byte [0x{:02X} -> 0x{:02X}] (Dec: {} -> {})", i, t1_contract[i], t2_contract[i], t1_contract[i], t2_contract[i]);
                    }
                }
                if ct_diffs == 0 {
                    println!("  (Tidak ada perubahan byte pada Contract Struct)");
                }
            }
            "3" => {
                if p.morale_status_ptr < 0x10000 {
                    println!("[ERROR] Morale pointer null / tidak valid!");
                    continue;
                }
                let mut buf = [0u8; 128];
                read_mem(h_proc, p.morale_status_ptr, &mut buf);
                println!("\n[DUMP 128 Bytes Morale Struct 0x{:X}]:", p.morale_status_ptr);
                for (idx, chunk) in buf.chunks(16).enumerate() {
                    let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
                    println!("  +0x{:02X}: {}", idx * 16, hex.join(" "));
                }
            }
            "4" => {
                if p.condition_sub_ptr < 0x10000 {
                    println!("[ERROR] Condition pointer null / tidak valid!");
                    continue;
                }
                let mut buf = [0u8; 128];
                read_mem(h_proc, p.condition_sub_ptr, &mut buf);
                println!("\n[DUMP 128 Bytes Condition/Injury Struct 0x{:X}]:", p.condition_sub_ptr);
                for (idx, chunk) in buf.chunks(16).enumerate() {
                    let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
                    println!("  +0x{:02X}: {}", idx * 16, hex.join(" "));
                }
            }
            "5" => {
                if p.contract_ptr < 0x10000 {
                    println!("[ERROR] Contract pointer null / tidak valid!");
                    continue;
                }
                let mut buf = [0u8; 128];
                read_mem(h_proc, p.contract_ptr, &mut buf);
                println!("\n[DUMP 128 Bytes Contract Struct 0x{:X}]:", p.contract_ptr);
                for (idx, chunk) in buf.chunks(16).enumerate() {
                    let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
                    println!("  +0x{:02X}: {}", idx * 16, hex.join(" "));
                }
            }
            "0" => {
                println!("[INFO] Keluar.");
                break;
            }
            _ => {
                println!("[ERROR] Pilihan tidak valid!");
            }
        }
    }

    unsafe { CloseHandle(h_proc); }
}
