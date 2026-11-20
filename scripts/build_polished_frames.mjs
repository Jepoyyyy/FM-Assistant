import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const docPath = 'D:/FM/mockups/potential_attributes_modal_mockup.figcraft';
const jsonPath = 'D:/FM/mockups/user_changes.json';

// 1. Baca data JSON user saat ini
const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

// Helper untuk konversi warna hex ke RGBA format FigCraft
function parseColor(hex, alpha = 1) {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16) / 255;
  const g = parseInt(c.slice(2, 4), 16) / 255;
  const b = parseInt(c.slice(4, 6), 16) / 255;
  return { r, g, b, a: alpha };
}

function solidFill(hex, alpha = 1) {
  return [{
    blend: 'normal',
    color: parseColor(hex, alpha),
    opacity: alpha,
    type: 'solid',
    visible: true,
  }];
}

function solidStroke(hex, alpha = 1) {
  return [{
    blend: 'normal',
    color: parseColor(hex, alpha),
    opacity: alpha,
    type: 'solid',
    visible: true,
  }];
}

let currentId = 3000;
function allocId() {
  return currentId++;
}

// Builder elemen-elemen FigCraft
function createRect(parentId, name, x, y, width, height, fillHex, options = {}) {
  const id = allocId();
  const node = {
    id,
    parent: parentId,
    name,
    type: 'rectangle',
    transform: [1, 0, 0, 1, x, y],
    width,
    height,
    fills: fillHex === 'transparent' ? [] : solidFill(fillHex, options.fillOpacity ?? 1),
    blend: 'normal',
  };
  if (options.strokeHex) {
    node.strokes = solidStroke(options.strokeHex, options.strokeOpacity ?? 1);
    node.stroke_weight = options.strokeWidth || 1;
  }
  if (options.radius) {
    node.corner_radius = options.radius;
  }
  data.nodes[id] = node;
  return id;
}

function createText(parentId, name, text, x, y, width, height, fontSize, fontColorHex, options = {}) {
  const id = allocId();
  const node = {
    id,
    parent: parentId,
    name: name || text.slice(0, 20),
    type: 'text',
    transform: [1, 0, 0, 1, x, y],
    width,
    height,
    characters: text,
    fills: solidFill(fontColorHex, options.opacity ?? 1),
    blend: 'normal',
    style: {
      font_family: options.fontFamily || 'Inter',
      font_size: fontSize,
      font_style: options.bold ? 'Bold' : options.semiBold ? 'Semi Bold' : 'Regular',
      decoration: 'none',
      case: 'original',
      letter_spacing: { unit: 'percent', value: 0 },
      line_height: { unit: 'auto' },
    },
  };
  data.nodes[id] = node;
  return id;
}

// ==============================================================================
// 1. REUSABLE HEADER KOMPONEN (SESUAI IDE USER: CA / PA / RPA + METADATA LENGKAP)
// ==============================================================================
function buildHeader(frameId, activeTab = 'attributes') {
  const children = [];

  // Background Header Container
  children.push(createRect(frameId, 'Header BG', 0, 0, 846, 138, '#090d16', { strokeHex: '#1e293b' }));

  // Player Avatar Icon
  children.push(createRect(frameId, 'Avatar Box', 20, 18, 54, 54, '#059669', { radius: 10 }));
  children.push(createText(frameId, 'Avatar Initials', 'NG', 34, 32, 30, 24, 18, '#ffffff', { bold: true }));

  // Player Name & Nationalities
  children.push(createText(frameId, 'Player Name', 'Nicolas Gauna', 88, 16, 220, 24, 18, '#f8fafc', { bold: true }));
  children.push(createText(frameId, 'Nationality', '🇦🇷 Argentina (ARG) · Second: 🇮🇹 Italy (ITA)', 88, 42, 280, 16, 11, '#38bdf8'));
  children.push(createText(frameId, 'Meta 1', '19 thn (12/04/2005) · UID: 19273276', 88, 59, 260, 16, 10.5, '#94a3b8'));

  // Contract & Financial Info (Tengah)
  children.push(createRect(frameId, 'Finance Divider', 375, 18, 1, 60, '#1e293b'));
  children.push(createText(frameId, 'Club & Wage', 'Europa FC · €1,200 / wk', 390, 18, 200, 16, 11, '#e2e8f0', { bold: true }));
  children.push(createText(frameId, 'Contract Details', 'Kontrak s.d. 30/06/2028 (3 thn)', 390, 36, 200, 16, 10.5, '#94a3b8'));
  children.push(createText(frameId, 'Market Value', 'Estimasi Nilai: €1.8M - €2.4M', 390, 54, 200, 16, 10.5, '#10b981'));

  // Triad Ability Stats (Kanan: CA / PA / RPA)
  // Badge CA
  children.push(createRect(frameId, 'Badge CA', 605, 16, 70, 44, '#0f172a', { strokeHex: '#0284c7', radius: 6 }));
  children.push(createText(frameId, 'Label CA', 'CA', 632, 21, 20, 12, 9, '#38bdf8', { bold: true }));
  children.push(createText(frameId, 'Val CA', '124', 623, 34, 36, 18, 15, '#e0f2fe', { bold: true }));

  // Badge PA
  children.push(createRect(frameId, 'Badge PA', 682, 16, 70, 44, '#0f172a', { strokeHex: '#d97706', radius: 6 }));
  children.push(createText(frameId, 'Label PA', 'PA', 709, 21, 20, 12, 9, '#f59e0b', { bold: true }));
  children.push(createText(frameId, 'Val PA', '172', 700, 34, 36, 18, 15, '#fef3c7', { bold: true }));

  // Badge RPA (Realistic Potential Ability)
  children.push(createRect(frameId, 'Badge RPA', 759, 16, 72, 44, '#042f2e', { strokeHex: '#059669', radius: 6 }));
  children.push(createText(frameId, 'Label RPA', '★ RPA', 778, 21, 36, 12, 9, '#34d399', { bold: true }));
  children.push(createText(frameId, 'Val RPA', '158', 777, 34, 36, 18, 15, '#ecfdf5', { bold: true }));

  // Mode Switcher Buttons (CA, PA, RPA)
  children.push(createRect(frameId, 'Switcher Bar', 605, 66, 226, 26, '#131d31', { strokeHex: '#1e293b', radius: 5 }));
  
  // Button CA
  children.push(createRect(frameId, 'Btn CA', 607, 68, 68, 22, '#1e293b', { radius: 4 }));
  children.push(createText(frameId, 'Txt CA', 'CA', 633, 72, 20, 14, 10, '#94a3b8', { bold: true }));
  
  // Button PA
  children.push(createRect(frameId, 'Btn PA', 678, 68, 68, 22, '#1e293b', { radius: 4 }));
  children.push(createText(frameId, 'Txt PA', 'PA', 704, 72, 20, 14, 10, '#94a3b8', { bold: true }));
  
  // Button RPA (Active)
  children.push(createRect(frameId, 'Btn RPA Active', 749, 68, 80, 22, '#059669', { radius: 4 }));
  children.push(createText(frameId, 'Txt RPA Active', '★ RPA', 772, 72, 36, 14, 10, '#ffffff', { bold: true }));

  // Context Ribbon Sub-header
  children.push(createRect(frameId, 'Ribbon BG', 0, 98, 846, 32, '#111c30', { strokeHex: '#1e293b' }));
  children.push(createText(frameId, 'Ribbon Text', '⚡ MODE AKTIF: Realistic Potential Ability (RPA 158) · Headroom: +34 CA · Pertumbuhan STC Terfokus', 20, 106, 520, 16, 11, '#38bdf8', { semiBold: true }));
  children.push(createText(frameId, 'Ambition Stats', 'Ambition: 16 | Professionalism: 17 ➔ Realization Probability: 86% (High)', 445, 106, 385, 16, 10.5, '#a7f3d0'));

  return children;
}

// ==============================================================================
// 2. FOOTER TAB BAR (ATTRIBUTES VS POSITIONAL)
// ==============================================================================
function buildFooter(frameId, activeTab = 'attributes') {
  const children = [];
  children.push(createRect(frameId, 'Footer BG', 0, 684, 846, 50, '#090d16', { strokeHex: '#1e293b' }));

  // Tab 1: Attributes
  const isAttr = activeTab === 'attributes';
  children.push(createRect(frameId, 'Tab Attr', 20, 692, 175, 34, isAttr ? '#059669' : '#1e293b', {
    strokeHex: isAttr ? '#10b981' : '#334155',
    radius: 6,
  }));
  children.push(createText(frameId, 'Tab Attr Txt', '📊 Atribut & Karakteristik', 38, 701, 145, 16, 11.5, isAttr ? '#ffffff' : '#94a3b8', { bold: isAttr }));

  // Tab 2: Positional & Roles
  const isPos = activeTab === 'positional';
  children.push(createRect(frameId, 'Tab Pos', 205, 692, 195, 34, isPos ? '#059669' : '#1e293b', {
    strokeHex: isPos ? '#10b981' : '#334155',
    radius: 6,
  }));
  children.push(createText(frameId, 'Tab Pos Txt', '🎯 Posisi & Rekomendasi Peran', 220, 701, 165, 16, 11.5, isPos ? '#ffffff' : '#94a3b8', { bold: isPos }));

  // Status Note Kanan
  children.push(createText(frameId, 'Footer Note', 'FM24 Live Memory Engine · Native 64-bit · Real-time Projection', 485, 702, 345, 16, 10.5, '#64748b'));

  return children;
}

// ==============================================================================
// 3. FRAME 1: ✨ POLISHED - PLAYER ATTRIBUTES & HIDDEN STATS MODAL
// ==============================================================================
function buildPolishedAttributesFrame() {
  const frameId = allocId();
  const frameNode = {
    id: frameId,
    parent: 1,
    name: '✨ Polished - Attributes & Hidden Stats',
    type: 'frame',
    transform: [1, 0, 0, 1, 1196, 780],
    width: 846,
    height: 734,
    clip: true,
    fills: solidFill('#0f172a'),
    children: [],
  };
  data.nodes[frameId] = frameNode;

  const headerChildren = buildHeader(frameId, 'attributes');
  frameNode.children.push(...headerChildren);

  // Layout 3 Kolom Atribut + 1 Panel Khusus Hidden
  const colW = 260;
  const col1X = 20;
  const col2X = col1X + colW + 13;
  const col3X = col2X + colW + 13;
  const topY = 142;

  // Header Tiap Kolom Atribut
  frameNode.children.push(createRect(frameId, 'H Technical', col1X, topY, colW, 24, '#1e293b', { strokeHex: '#334155', radius: 4 }));
  frameNode.children.push(createText(frameId, 'T Technical', 'TEKNIS (STC Focus)', col1X + 8, topY + 5, 200, 14, 10.5, '#38bdf8', { bold: true }));

  frameNode.children.push(createRect(frameId, 'H Mental', col2X, topY, colW, 24, '#1e293b', { strokeHex: '#334155', radius: 4 }));
  frameNode.children.push(createText(frameId, 'T Mental', 'MENTAL', col2X + 8, topY + 5, 200, 14, 10.5, '#a78bfa', { bold: true }));

  frameNode.children.push(createRect(frameId, 'H Physical', col3X, topY, colW, 24, '#1e293b', { strokeHex: '#334155', radius: 4 }));
  frameNode.children.push(createText(frameId, 'T Physical', 'FISIK', col3X + 8, topY + 5, 200, 14, 10.5, '#f472b6', { bold: true }));

  // Helper Row Atribut
  function renderAttrList(items, startX, startY) {
    items.forEach((item, i) => {
      const y = startY + 28 + i * 23;
      const isKey = item.tag === 'key';
      const isStatic = item.tag === 'static';

      // Row background
      frameNode.children.push(createRect(frameId, `Row ${item.name}`, startX, y, colW, 21, isKey ? '#064e3b' : i % 2 === 0 ? '#131d31' : '#0f172a', {
        strokeHex: isKey ? '#059669' : '#1e293b',
        radius: 3,
      }));

      // Attr Name
      frameNode.children.push(createText(frameId, `Name ${item.name}`, `${item.name}${isKey ? ' [Key]' : ''}`, startX + 6, y + 4, colW - 75, 14, 10, isKey ? '#a7f3d0' : isStatic ? '#94a3b8' : '#e2e8f0', { bold: isKey }));

      // Current & Projected Badge
      const badgeBg = isStatic ? '#334155' : isKey ? '#059669' : '#1e3a8a';
      const badgeTxt = isStatic ? `${item.cur} (=)` : `${item.cur} ➔ ${item.rpa} (${item.delta})`;
      frameNode.children.push(createRect(frameId, `Badge ${item.name}`, startX + colW - 68, y + 2, 64, 17, badgeBg, { radius: 3 }));
      frameNode.children.push(createText(frameId, `Txt ${item.name}`, badgeTxt, startX + colW - 66, y + 4, 60, 13, 8.5, '#ffffff', { bold: true }));
    });
  }

  // Data Atribut
  const tech = [
    { name: 'Finishing', cur: 13, rpa: 16, delta: '+3', tag: 'key' },
    { name: 'First Touch', cur: 12, rpa: 15, delta: '+3', tag: 'des' },
    { name: 'Dribbling', cur: 13, rpa: 15, delta: '+2', tag: 'key' },
    { name: 'Technique', cur: 12, rpa: 14, delta: '+2', tag: 'des' },
    { name: 'Heading', cur: 11, rpa: 13, delta: '+2', tag: 'norm' },
    { name: 'Passing', cur: 11, rpa: 13, delta: '+2', tag: 'norm' },
    { name: 'Long Shots', cur: 10, rpa: 12, delta: '+2', tag: 'norm' },
    { name: 'Penalty Taking', cur: 11, rpa: 12, delta: '+1', tag: 'norm' },
    { name: 'Corners', cur: 8, rpa: 9, delta: '+1', tag: 'norm' },
    { name: 'Tackling', cur: 5, rpa: 5, delta: '=', tag: 'static' },
    { name: 'Marking', cur: 4, rpa: 4, delta: '=', tag: 'static' },
  ];

  const mental = [
    { name: 'Composure', cur: 12, rpa: 15, delta: '+3', tag: 'key' },
    { name: 'Off The Ball', cur: 13, rpa: 16, delta: '+3', tag: 'key' },
    { name: 'Anticipation', cur: 12, rpa: 14, delta: '+2', tag: 'des' },
    { name: 'Decisions', cur: 11, rpa: 13, delta: '+2', tag: 'des' },
    { name: 'Work Rate', cur: 13, rpa: 15, delta: '+2', tag: 'norm' },
    { name: 'Vision', cur: 10, rpa: 12, delta: '+2', tag: 'norm' },
    { name: 'Concentration', cur: 11, rpa: 13, delta: '+2', tag: 'norm' },
    { name: 'Flair', cur: 12, rpa: 14, delta: '+2', tag: 'norm' },
    { name: 'Bravery', cur: 11, rpa: 12, delta: '+1', tag: 'norm' },
    { name: 'Teamwork', cur: 12, rpa: 13, delta: '+1', tag: 'norm' },
    { name: 'Determination', cur: 16, rpa: 16, delta: 'Lock', tag: 'static' },
  ];

  const phys = [
    { name: 'Acceleration', cur: 14, rpa: 16, delta: '+2', tag: 'key' },
    { name: 'Pace', cur: 14, rpa: 17, delta: '+3', tag: 'key' },
    { name: 'Agility', cur: 13, rpa: 15, delta: '+2', tag: 'des' },
    { name: 'Balance', cur: 12, rpa: 14, delta: '+2', tag: 'des' },
    { name: 'Stamina', cur: 13, rpa: 15, delta: '+2', tag: 'norm' },
    { name: 'Strength', cur: 11, rpa: 13, delta: '+2', tag: 'norm' },
    { name: 'Jumping Reach', cur: 10, rpa: 12, delta: '+2', tag: 'norm' },
    { name: 'Natural Fitness', cur: 15, rpa: 15, delta: 'Lock', tag: 'static' },
  ];

  renderAttrList(tech, col1X, topY);
  renderAttrList(mental, col2X, topY);
  renderAttrList(phys, col3X, topY);

  // ==========================================
  // PANEL KHUSUS: HIDDEN & PERSONALITY ATTRIBUTES (SESUAI REQUEST USER)
  // ==========================================
  const hiddenY = 432;
  frameNode.children.push(createRect(frameId, 'Hidden Container', col1X, hiddenY, 806, 240, '#090d16', { strokeHex: '#1e293b', radius: 8 }));
  frameNode.children.push(createRect(frameId, 'Hidden Header BG', col1X, hiddenY, 806, 28, '#1e293b', { strokeHex: '#334155', radius: 8 }));
  frameNode.children.push(createText(frameId, 'Hidden Title', '🔒 ATRIBUT TERSEMBUNYI & KEPRIBADIAN (100% Ekstraksi Live RAM)', col1X + 12, hiddenY + 6, 450, 16, 11, '#34d399', { bold: true }));
  frameNode.children.push(createText(frameId, 'Hidden Note', 'Faktor penentu mengapa pemain mencapai RPA vs gagal berkembang di PA', col1X + 440, hiddenY + 7, 350, 14, 10, '#94a3b8'));

  const hiddenStats = [
    { name: 'Ambition (Ambisi)', val: 16, max: 20, desc: 'Tinggi · Dorongan kuat untuk bermain di level teratas' },
    { name: 'Professionalism (Profesionalisme)', val: 17, max: 20, desc: 'Sangat Tinggi · Etos latihan & disiplin diri prima' },
    { name: 'Pressure (Ketahanan Tekanan)', val: 14, max: 20, desc: 'Bagus · Tenang menghadapi laga krusial' },
    { name: 'Loyalty (Loyalitas)', val: 12, max: 20, desc: 'Stabil · Tidak mudah meminta kenaikan gaji drastis' },
    { name: 'Consistency (Konsistensi)', val: 15, max: 20, desc: 'Konsisten · Jarang tampil di bawah form rata-rata' },
    { name: 'Important Matches (Laga Akbar)', val: 14, max: 20, desc: 'Clutch · Sering mencetak gol saat derby/final' },
    { name: 'Injury Proneness (Kerentanan Cedera)', val: 5, max: 20, desc: 'Sangat Rendah (5/20) · Fisik tangguh, jarang cedera' },
    { name: 'Dirtiness (Kecurangan/Disiplin)', val: 6, max: 20, desc: 'Bersih (6/20) · Jarang mengoleksi kartu merah konyol' },
  ];

  hiddenStats.forEach((h, i) => {
    const colIdx = i % 2; // 0 = kiri, 1 = kanan
    const rowIdx = Math.floor(i / 2);
    const itemX = col1X + 12 + colIdx * 400;
    const itemY = hiddenY + 36 + rowIdx * 48;

    frameNode.children.push(createRect(frameId, `HBox ${h.name}`, itemX, itemY, 386, 42, '#111c30', { strokeHex: '#1e293b', radius: 6 }));
    frameNode.children.push(createText(frameId, `HName ${h.name}`, h.name, itemX + 10, itemY + 6, 260, 14, 11, '#f1f5f9', { bold: true }));
    frameNode.children.push(createText(frameId, `HDesc ${h.name}`, h.desc, itemX + 10, itemY + 23, 310, 14, 9.5, '#94a3b8'));

    // Skor Badge
    const valBg = h.name.includes('Injury') || h.name.includes('Dirtiness')
      ? (h.val <= 8 ? '#059669' : '#e11d48')
      : (h.val >= 15 ? '#059669' : h.val >= 11 ? '#0284c7' : '#d97706');

    frameNode.children.push(createRect(frameId, `HValBg ${h.name}`, itemX + 338, itemY + 8, 36, 26, valBg, { radius: 5 }));
    frameNode.children.push(createText(frameId, `HValTxt ${h.name}`, `${h.val}`, itemX + 348, itemY + 12, 20, 16, 13, '#ffffff', { bold: true }));
  });

  const footerChildren = buildFooter(frameId, 'attributes');
  frameNode.children.push(...footerChildren);

  return frameId;
}

// ==============================================================================
// 4. FRAME 2: ✨ POLISHED - PLAYER POSITIONAL & ROLES LAB MODAL (JAWABAN NODE 340)
// ==============================================================================
function buildPolishedPositionalFrame() {
  const frameId = allocId();
  const frameNode = {
    id: frameId,
    parent: 1,
    name: '✨ Polished - Positional & Roles Lab',
    type: 'frame',
    transform: [1, 0, 0, 1, 2083, 780],
    width: 846,
    height: 734,
    clip: true,
    fills: solidFill('#0f172a'),
    children: [],
  };
  data.nodes[frameId] = frameNode;

  const headerChildren = buildHeader(frameId, 'positional');
  frameNode.children.push(...headerChildren);

  const mainTopY = 142;

  // ==========================================
  // BAGIAN KIRI: 2D PITCH POSITIONAL FAMILIARITY MAP (Lebar 320)
  // ==========================================
  const pitchX = 20;
  frameNode.children.push(createRect(frameId, 'Pitch Card BG', pitchX, mainTopY, 320, 530, '#090d16', { strokeHex: '#1e293b', radius: 8 }));
  frameNode.children.push(createRect(frameId, 'Pitch Title Bar', pitchX, mainTopY, 320, 28, '#1e293b', { strokeHex: '#334155', radius: 8 }));
  frameNode.children.push(createText(frameId, 'Pitch Title', '⚽ PETA POSISI LAPANGAN & FISIK', pitchX + 10, mainTopY + 6, 280, 14, 11, '#34d399', { bold: true }));

  // Ilustrasi Lapangan Sepak Bola
  const pitchFieldY = mainTopY + 36;
  frameNode.children.push(createRect(frameId, 'Field Surface', pitchX + 10, pitchFieldY, 300, 370, '#082517', { strokeHex: '#10b981', radius: 8 }));

  // Garis-garis Lapangan Sepak Bola
  frameNode.children.push(createRect(frameId, 'Halfway Line', pitchX + 10, pitchFieldY + 185, 300, 1, '#1b4332'));
  frameNode.children.push(createRect(frameId, 'Center Circle', pitchX + 120, pitchFieldY + 145, 80, 80, 'transparent', { strokeHex: '#1b4332', radius: 40 }));
  frameNode.children.push(createRect(frameId, 'Penalty Box Top', pitchX + 85, pitchFieldY, 150, 70, 'transparent', { strokeHex: '#1b4332', radius: 4 }));
  frameNode.children.push(createRect(frameId, 'Penalty Box Bottom', pitchX + 85, pitchFieldY + 300, 150, 70, 'transparent', { strokeHex: '#1b4332', radius: 4 }));

  // Pin Posisi Pemain di Lapangan
  // STC (Natural - 20)
  frameNode.children.push(createRect(frameId, 'Pin STC', pitchX + 130, pitchFieldY + 45, 60, 28, '#059669', { strokeHex: '#34d399', radius: 6 }));
  frameNode.children.push(createText(frameId, 'Txt STC', 'STC · 20', pitchX + 137, pitchFieldY + 51, 48, 14, 11, '#ffffff', { bold: true }));

  // AML (Accomplished - 17)
  frameNode.children.push(createRect(frameId, 'Pin AML', pitchX + 30, pitchFieldY + 95, 60, 28, '#0284c7', { strokeHex: '#38bdf8', radius: 6 }));
  frameNode.children.push(createText(frameId, 'Txt AML', 'AML · 17', pitchX + 37, pitchFieldY + 101, 48, 14, 11, '#ffffff', { bold: true }));

  // AMC (Competent - 14)
  frameNode.children.push(createRect(frameId, 'Pin AMC', pitchX + 130, pitchFieldY + 115, 60, 28, '#475569', { strokeHex: '#94a3b8', radius: 6 }));
  frameNode.children.push(createText(frameId, 'Txt AMC', 'AMC · 14', pitchX + 137, pitchFieldY + 121, 48, 14, 11, '#ffffff', { bold: true }));

  // Info Kaki Dominan & Biometrik di Bawah Lapangan
  const bioY = pitchFieldY + 380;
  frameNode.children.push(createRect(frameId, 'Bio Box', pitchX + 10, bioY, 300, 95, '#131d31', { strokeHex: '#1e293b', radius: 6 }));
  frameNode.children.push(createText(frameId, 'Bio Title', 'Profil Kaki & Biometrik:', pitchX + 18, bioY + 8, 200, 14, 11, '#e2e8f0', { bold: true }));
  frameNode.children.push(createText(frameId, 'Bio Foot', '• Kaki Kiri: Kuat (17/20)  |  Kaki Kanan: Sangat Kuat (20/20)', pitchX + 18, bioY + 28, 280, 14, 10, '#38bdf8'));
  frameNode.children.push(createText(frameId, 'Bio Body', '• Tinggi: 182 cm  |  Berat: 74 kg  |  Kelincahan: 15/20', pitchX + 18, bioY + 46, 280, 14, 10, '#94a3b8'));
  frameNode.children.push(createText(frameId, 'Bio PosList', '• Posisi Alami: Striker Tengah (STC) & Sayap Kiri (AML)', pitchX + 18, bioY + 64, 280, 14, 10, '#a7f3d0'));

  // ==========================================
  // BAGIAN KANAN: MATRIKS KECOCOKAN ROLE & REKOMENDASI (SESUAI NODE 340)
  // ==========================================
  const rightX = 352;
  const rightW = 474;

  frameNode.children.push(createRect(frameId, 'Right Container', rightX, mainTopY, rightW, 530, '#090d16', { strokeHex: '#1e293b', radius: 8 }));
  frameNode.children.push(createRect(frameId, 'Right Header BG', rightX, mainTopY, rightW, 28, '#1e293b', { strokeHex: '#334155', radius: 8 }));
  frameNode.children.push(createText(frameId, 'Right Header Txt', '🎯 EVALUASI PERAN TAKTIKAL (CA ➔ PA ➔ RPA)', rightX + 12, mainTopY + 6, 380, 14, 11, '#34d399', { bold: true }));

  // Daftar Kartu Peran Taktikal (4 Peran)
  const roles = [
    {
      role: 'Advanced Forward (Attack)',
      pos: 'STC',
      caScore: '72%',
      paScore: '89%',
      rpaScore: '84%',
      jump: '+12%',
      isTop: true,
      desc: 'Peran paling mematikan. Didukung lonjakan Pace (17), Finishing (16), dan Off The Ball (16).',
    },
    {
      role: 'Inside Forward (Attack)',
      pos: 'AML',
      caScore: '68%',
      paScore: '85%',
      rpaScore: '81%',
      jump: '+13%',
      isTop: false,
      desc: 'Sangat berbahaya menusuk ke dalam kotak penalti dari flank kiri dengan kaki kanan terkuatnya.',
    },
    {
      role: 'Shadow Striker (Attack)',
      pos: 'AMC',
      caScore: '64%',
      paScore: '81%',
      rpaScore: '77%',
      jump: '+13%',
      isTop: false,
      desc: 'Alternatif solid sebagai second striker di ruang saku (Zone 14 pocket).',
    },
    {
      role: 'Poacher (Attack)',
      pos: 'STC',
      caScore: '66%',
      paScore: '79%',
      rpaScore: '75%',
      jump: '+9%',
      isTop: false,
      desc: 'Finisher murni dalam kotak 16 meter, namun kurang memanfaatkan potensi dribbling-nya.',
    },
  ];

  roles.forEach((r, idx) => {
    const cardY = mainTopY + 36 + idx * 80;
    frameNode.children.push(createRect(frameId, `RCard ${r.role}`, rightX + 12, cardY, rightW - 24, 74, r.isTop ? '#064e3b' : '#111c30', {
      strokeHex: r.isTop ? '#059669' : '#1e293b',
      radius: 6,
    }));

    // Header Role
    const titleTxt = `${r.role} · ${r.pos}${r.isTop ? '  ⭐ [REKOMENDASI UTAMA]' : ''}`;
    frameNode.children.push(createText(frameId, `RTitle ${r.role}`, titleTxt, rightX + 22, cardY + 8, 320, 16, 12, r.isTop ? '#a7f3d0' : '#f8fafc', { bold: true }));
    frameNode.children.push(createText(frameId, `RDesc ${r.role}`, r.desc, rightX + 22, cardY + 28, 420, 14, 9.5, '#94a3b8'));

    // Skor Triad (CA ➔ PA ➔ RPA)
    const triadY = cardY + 48;
    frameNode.children.push(createText(frameId, `CAScore ${r.role}`, `CA: ${r.caScore}`, rightX + 22, triadY, 60, 14, 10, '#38bdf8', { bold: true }));
    frameNode.children.push(createText(frameId, `PAScore ${r.role}`, `PA: ${r.paScore}`, rightX + 90, triadY, 60, 14, 10, '#f59e0b', { bold: true }));
    frameNode.children.push(createText(frameId, `RPAScore ${r.role}`, `RPA: ${r.rpaScore} (${r.jump})`, rightX + 160, triadY, 110, 14, 10, '#34d399', { bold: true }));
  });

  // ==========================================
  // BOX REKOMENDASI SENIOR SCOUT / PELATIH (SESUAI REQUEST NODE 340)
  // ==========================================
  const scoutY = mainTopY + 366;
  frameNode.children.push(createRect(frameId, 'Scout Rec Box', rightX + 12, scoutY, rightW - 24, 145, '#1e1b4b', {
    strokeHex: '#6366f1',
    radius: 8,
  }));

  frameNode.children.push(createText(frameId, 'Scout Title', '📋 SARAN PENGEMBANGAN PELATIH & SCOUT (Berdasarkan Proyeksi RPA 158):', rightX + 24, scoutY + 10, 420, 16, 11, '#c7d2fe', { bold: true }));
  
  const recParagraph1 = '1. Posisi Utama: Kunci di posisi Advanced Forward (STC). Potensi kecepatan (Pace 17, Accel 16) dan ketenangan (Composure 15) di usia emas akan menjadikannya finisher predator kelas dunia.';
  const recParagraph2 = '2. Latihan Tambahan: Mulai fokuskan modul individu "Attacking Movement" & "Shooting Technique" sekarang sebelum usia 21 tahun untuk memastikan headroom +34 CA terkonversi optimal ke atribut Finishing.';
  const recParagraph3 = '3. Realization Verdict: Dengan Ambition 16 & Professionalism 17, risiko gagal berkembang di bawah 14%. Sangat disarankan masuk tim inti!';

  frameNode.children.push(createText(frameId, 'Scout P1', recParagraph1, rightX + 24, scoutY + 32, 410, 32, 9.5, '#e0e7ff'));
  frameNode.children.push(createText(frameId, 'Scout P2', recParagraph2, rightX + 24, scoutY + 68, 410, 32, 9.5, '#e0e7ff'));
  frameNode.children.push(createText(frameId, 'Scout P3', recParagraph3, rightX + 24, scoutY + 106, 410, 32, 9.5, '#a5b4fc', { bold: true }));

  const footerChildren = buildFooter(frameId, 'positional');
  frameNode.children.push(...footerChildren);

  return frameId;
}

// ==============================================================================
// 5. EKSEKUSI & SINKRONISASI KE FIGCRAFT
// ==============================================================================
console.log('Building Senior UI/UX Polished Frames...');

// Hapus frame lama 1000 atau 2000 jika sudah ada
data.nodes[1].children = data.nodes[1].children.filter(id => id === 239 || id === 301);

const id1 = buildPolishedAttributesFrame();
const id2 = buildPolishedPositionalFrame();

data.nodes[1].children.push(id1, id2);
data.next_id = currentId + 100;

console.log(`Successfully added Frame ${id1} ("✨ Polished - Attributes & Hidden Stats")`);
console.log(`Successfully added Frame ${id2} ("✨ Polished - Positional & Roles Lab")`);

// Tulis kembali ke JSON
fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2), 'utf8');

// Convert JSON kembali ke .figcraft
execSync(`"C:\\Users\\ASUS\\AppData\\Local\\Programs\\FigCraft\\figcraft-cli.exe" convert "${jsonPath}" "${docPath}"`);
console.log('✅ Synchronized with native .figcraft document!');

// Export PNG & SVG preview untuk verifikasi
const exportDir = 'D:/FM/mockups/polished_preview';
if (!fs.existsSync(exportDir)) fs.mkdirSync(exportDir, { recursive: true });

execSync(`"C:\\Users\\ASUS\\AppData\\Local\\Programs\\FigCraft\\figcraft-cli.exe" export --out "${exportDir}" --format svg "${docPath}"`);
execSync(`"C:\\Users\\ASUS\\AppData\\Local\\Programs\\FigCraft\\figcraft-cli.exe" export --out "${exportDir}" --format png --scale 2 "${docPath}"`);

console.log('✅ Rendered visual exports to:', exportDir);
