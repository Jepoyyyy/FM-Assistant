#![allow(unused_variables)]
#![allow(unused_imports)]
#![allow(dead_code)]

use std::ffi::c_void;

#[repr(C)]
#[derive(Debug, Copy, Clone)]
struct MemoryBasicInformation {
    base_address: *mut c_void,
    allocation_base: *mut c_void,
    allocation_protect: u32,
    partition_id: u16,
    region_size: usize,
    state: u32,
    protect: u32,
    type_: u32,
}

unsafe extern "system" {
    fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut c_void;
    fn ReadProcessMemory(
        hProcess: *mut c_void,
        lpBaseAddress: *const c_void,
        lpBuffer: *mut c_void,
        nSize: usize,
        lpNumberOfBytesRead: *mut usize,
    ) -> i32;
    fn VirtualQueryEx(
        hProcess: *mut c_void,
        lpAddress: *const c_void,
        lpBuffer: *mut MemoryBasicInformation,
        dwLength: usize,
    ) -> usize;
    fn CloseHandle(hObject: *mut c_void) -> i32;
}

unsafe fn read_memory(h_process: *mut c_void, addr: u64, size: usize) -> Option<Vec<u8>> {
    let mut buf = vec![0u8; size];
    let mut bytes_read = 0;
    let res = unsafe {
        ReadProcessMemory(
            h_process,
            addr as *const c_void,
            buf.as_mut_ptr() as *mut c_void,
            size,
            &mut bytes_read,
        )
    };
    if res != 0 && bytes_read == size {
        Some(buf)
    } else {
        None
    }
}

unsafe fn find_string_pointers(h_process: *mut c_void, needle: &str) -> Vec<(u64, u64)> {
    let mut results = Vec::new();
    let mut addr = 0x80000000u64;
    let mut mbi: MemoryBasicInformation = unsafe { std::mem::zeroed() };

    while addr < 0x200000000u64 {
        let res = unsafe {
            VirtualQueryEx(
                h_process,
                addr as *const c_void,
                &mut mbi,
                std::mem::size_of::<MemoryBasicInformation>(),
            )
        };
        if res == 0 {
            break;
        }

        let base = mbi.base_address as u64;
        let size = mbi.region_size;
        let state = mbi.state;
        let protect = mbi.protect;

        if state == 0x1000
            && (protect & 0x0e) != 0
            && (protect & 0x100) == 0
            && size >= 64 * 1024
            && size <= 64 * 1024 * 1024
        {
            if let Some(buf) = unsafe { read_memory(h_process, base, size) } {
                let needle_bytes = needle.as_bytes();
                let mut idx = 0;
                while let Some(found_rel) = buf[idx..].windows(needle_bytes.len()).position(|w| w == needle_bytes) {
                    let found_pos = idx + found_rel;
                    if found_pos >= 4 {
                        let len_val = u32::from_le_bytes(buf[found_pos - 4..found_pos].try_into().unwrap());
                        if len_val >= needle_bytes.len() as u32 && len_val <= 60 {
                            let str_ptr = base + (found_pos - 4) as u64;
                            results.push((base + found_pos as u64, str_ptr));
                        }
                    }
                    idx = found_pos + needle_bytes.len();
                }
            }
        }
        addr = base + size as u64;
    }
    results
}

unsafe fn find_pointer_references(h_process: *mut c_void, target_ptr: u64) -> Vec<u64> {
    let mut refs = Vec::new();
    let mut addr = 0x80000000u64;
    let mut mbi: MemoryBasicInformation = unsafe { std::mem::zeroed() };

    while addr < 0x200000000u64 {
        let res = unsafe {
            VirtualQueryEx(
                h_process,
                addr as *const c_void,
                &mut mbi,
                std::mem::size_of::<MemoryBasicInformation>(),
            )
        };
        if res == 0 {
            break;
        }

        let base = mbi.base_address as u64;
        let size = mbi.region_size;
        let state = mbi.state;
        let protect = mbi.protect;

        if state == 0x1000
            && (protect & 0x0e) != 0
            && (protect & 0x100) == 0
            && size >= 64 * 1024
            && size <= 64 * 1024 * 1024
        {
            if let Some(buf) = unsafe { read_memory(h_process, base, size) } {
                for i in (0..size - 8).step_by(8) {
                    let val = u64::from_le_bytes(buf[i..i + 8].try_into().unwrap());
                    if val == target_ptr {
                        refs.push(base + i as u64);
                    }
                }
            }
        }
        addr = base + size as u64;
    }
    refs
}

fn main() {
    println!("================================================================");
    println!(" RUST LIVE RAM COMPARATOR: 3 PLAYERS vs 3 NON-PLAYERS / STAFF  ");
    println!("================================================================");

    let pid = 15504;
    let h_process = unsafe { OpenProcess(0x0410, 0, pid) };
    if h_process.is_null() {
        eprintln!("[FAIL] Gagal membuka handle proses fm.exe (PID {})", pid);
        return;
    }
    println!("[OK] Terhubung ke proses fm.exe live (PID {})", pid);

    // 3 Staff / Non-Players
    let staff_targets = vec![
        ("Joel Glazer (Owner)", 0xc3707d00u64),
        ("Alex Ferguson (Director)", 0xc3708010u64),
        ("Michael Carrick (Manager)", 0xc3709690u64),
    ];

    println!("\nMembaca memory struct untuk 3 Staff / Non-Pemain...");
    let mut staff_structs = Vec::new();
    for (name, addr) in staff_targets {
        if let Some(buf) = unsafe { read_memory(h_process, addr, 0x180) } {
            println!("  [OK] {} di 0x{:x}", name, addr);
            staff_structs.push((name, addr, buf));
        } else {
            eprintln!("  [FAIL] Gagal membaca memory untuk {} di 0x{:x}", name, addr);
        }
    }

    // 3 Players
    println!("\nMencari memory struct untuk 3 Pemain di RAM live...");
    let player_queries = vec![
        ("Darwin Nunez", "Núñez Ribeiro"),
        ("Erling Haaland", "Braut Haaland"),
        ("Nicolas Gauna", "Nicolás Gauna"),
    ];

    let mut player_structs = Vec::new();
    for (short_name, query) in player_queries {
        println!("  Mencari string \"{}\"...", query);
        let ptrs = unsafe { find_string_pointers(h_process, query) };
        let mut found_base = None;

        for (_str_addr, prefixed_ptr) in ptrs {
            let refs = unsafe { find_pointer_references(h_process, prefixed_ptr) };
            for r in refs {
                for off in [0xe8u64, 0x48, 0x00, 0x38] {
                    if r >= off {
                        let candidate_base = r - off;
                        if let Some(buf) = unsafe { read_memory(h_process, candidate_base, 0x180) } {
                            let vt_a0 = u64::from_le_bytes(buf[0xa0..0xa8].try_into().unwrap());
                            let ca = u16::from_le_bytes(buf[0x28..0x2a].try_into().unwrap());
                            let pa = u16::from_le_bytes(buf[0x2a..0x2c].try_into().unwrap());
                            if vt_a0 > 0x140000000 && ca > 0 && pa >= ca && pa <= 200 {
                                found_base = Some((candidate_base, buf));
                                break;
                            }
                        }
                    }
                }
                if found_base.is_some() {
                    break;
                }
            }
            if found_base.is_some() {
                break;
            }
        }

        if let Some((base, buf)) = found_base {
            println!("    [OK] {} di 0x{:x}", short_name, base);
            player_structs.push((short_name, base, buf));
        } else {
            eprintln!("    [WARN] Tidak menemukan personBase struct untuk {}", short_name);
        }
    }

    println!("\n================================================================");
    println!("             PERBANDINGAN BYTE-BY-BYTE: PEMAIN vs STAF          ");
    println!("================================================================");

    println!("\n1. VTABLE & C++ CLASS DESCRIPTORS (+0x00 s.d. +0x18, +0xA0, +0xC8):");
    println!("{:<28} | {:<18} | {:<18} | {:<18}", "Entitas", "VTable (+0x00)", "VTable (+0xA0)", "VTable (+0xC8)");
    println!("{:-<28}-|-{:-<18}-|-{:-<18}-|-{:-<18}", "", "", "", "");

    for (name, _addr, buf) in &player_structs {
        let vt00 = u64::from_le_bytes(buf[0..8].try_into().unwrap());
        let vta0 = u64::from_le_bytes(buf[0xa0..0xa8].try_into().unwrap());
        let vtc8 = u64::from_le_bytes(buf[0xc8..0xd0].try_into().unwrap());
        println!("{:<28} | 0x{:<16x} | 0x{:<16x} | 0x{:<16x}", name, vt00, vta0, vtc8);
    }
    for (name, _addr, buf) in &staff_structs {
        let vt00 = u64::from_le_bytes(buf[0..8].try_into().unwrap());
        let vta0 = u64::from_le_bytes(buf[0xa0..0xa8].try_into().unwrap());
        let vtc8 = u64::from_le_bytes(buf[0xc8..0xd0].try_into().unwrap());
        println!("{:<28} | 0x{:<16x} | 0x{:<16x} | 0x{:<16x}", name, vt00, vta0, vtc8);
    }

    println!("\n2. CAPABILITIES & ATTRIBUTES SCALARS (+0x28 CA, +0x2A PA, +0x26 Cond):");
    println!("{:<28} | {:<8} | {:<8} | {:<8} | {:<12}", "Entitas", "CA", "PA", "Cond", "Pos Score Sum");
    println!("{:-<28}-|-{:-<8}-|-{:-<8}-|-{:-<8}-|-{:-<12}", "", "", "", "", "");

    for (name, _addr, buf) in &player_structs {
        let ca = u16::from_le_bytes(buf[0x28..0x2a].try_into().unwrap());
        let pa = u16::from_le_bytes(buf[0x2a..0x2c].try_into().unwrap());
        let cond = u16::from_le_bytes(buf[0x26..0x28].try_into().unwrap());
        let pos_sum: u32 = buf[0x30..0x3f].iter().map(|&x| x as u32).sum();
        println!("{:<28} | {:<8} | {:<8} | {:<8} | {:<12}", name, ca, pa, cond, pos_sum);
    }
    for (name, _addr, buf) in &staff_structs {
        let ca = u16::from_le_bytes(buf[0x28..0x2a].try_into().unwrap());
        let pa = u16::from_le_bytes(buf[0x2a..0x2c].try_into().unwrap());
        let cond = u16::from_le_bytes(buf[0x26..0x28].try_into().unwrap());
        let pos_sum: u32 = buf[0x30..0x3f].iter().map(|&x| x as u32).sum();
        println!("{:<28} | {:<8} | {:<8} | {:<8} | {:<12}", name, ca, pa, cond, pos_sum);
    }

    println!("\n3. INTERNAL TYPE FLAGS / DISCRIMINATOR (+0x08 s.d. +0x25):");
    for (name, _addr, buf) in &player_structs {
        print!("{:<28} | ", name);
        for b in &buf[0x08..0x20] {
            print!("{:02x} ", b);
        }
        println!();
    }
    for (name, _addr, buf) in &staff_structs {
        print!("{:<28} | ", name);
        for b in &buf[0x08..0x20] {
            print!("{:02x} ", b);
        }
        println!();
    }

    unsafe { CloseHandle(h_process) };
    println!("\n[OK] Analisis perbandingan selesai!");
}
