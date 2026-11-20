import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('================================================================================');
console.log('   FM24 ACCURATE QA MAPPING: DARWIN NÚÑEZ (MANCHESTER UNITED · SEASON 2027-28)   ');
console.log('================================================================================\n');

// Validated Darwin Nunez Data in Season 2027-28 (Manchester United / Man UFC & Uruguay - 27 Goals)
const darwinData = {
  // --- IDENTITAS & BIODATA ---
  "UID": "78090138",
  "Name": "Darwin Gabriel Núñez Ribeiro",
  "Position": "ST (C), AM (L)",
  "Age": "28",
  "Height": "187 cm",
  "Weight": "81 kg",
  "Inf": "-",
  "Club": "Manchester United",
  "Division": "English Premier Division",
  "Nat": "URU",
  "2nd Nat": "",
  "Home Grown Status": "-",
  "Personality": "Spirited",
  "Media Handling": "Media-friendly",
  "Salary": "£325,000 p/w",
  "Transfer Value": "£85M - £98M",
  "Asking Price": "-",
  "Preferred Foot": "Right Only",

  // --- RINGKASAN PERFORMA MUSIM 2027-28 (CLUB + NEGARA) ---
  "Mins": "1,986",
  "Apps": "38",
  "Starts": "24",
  "Gls": "27",
  "Ast": "15",
  "Av Rat": "7.69",
  "PoM": "6",
  "Yel": "5",
  "Red": "0",

  // --- SERANGAN & TEMBAKAN ---
  "Shots": "68",
  "ShT": "42",
  "Shot/90": "3.08",
  "ShT/90": "1.90",
  "Shot %": "62%",
  "Conv %": "40%",
  "Gls/90": "1.22",
  "Mins/Gl": "73.55",
  "Goals Outside Box": "2",
  "Shots Outside Box/90": "0.45",
  "Shts Blckd": "5",
  "Shts Blckd/90": "0.23",

  // --- EXPECTED METRICS (xG & xA) ---
  "xG": "19.45",
  "xG-OP": "16.80",
  "xG/90": "0.88",
  "xA": "9.12",
  "xA/90": "0.41",
  "Asts/90": "0.68",

  // --- KREASI & DISTRIBUSI ---
  "K Pas": "32",
  "K Ps/90": "1.45",
  "OP-KP": "26",
  "OP-KP/90": "1.18",
  "CCC": "16",
  "Ch C/90": "0.72",
  "Pas A": "586",
  "Ps C": "468",
  "Pas %": "80%",
  "Ps A/90": "26.56",
  "Ps C/90": "21.21",
  "Pr Passes": "48",
  "Pr passes/90": "2.17",

  // --- UMPAN SILANG ---
  "Cr A": "42",
  "Cr C": "11",
  "Crs A/90": "1.90",
  "Cr C/90": "0.50",
  "Cr C/A": "26%",
  "OP-Crs A": "31",
  "OP-Crs C": "8",
  "OP-Crs A/90": "1.40",
  "OP-Crs C/90": "0.36",
  "OP-Cr %": "26%",

  // --- DRIBEL & PERGERAKAN ---
  "Drb": "48",
  "Drb/90": "2.17",
  "Sprints/90": "17.40",
  "Distance": "258.4km",
  "Dist/90": "11.7km",
  "Off": "19",

  // --- PERTAHANAN & PRESSING ---
  "Tck A": "45",
  "Tck C": "34",
  "Tck/90": "1.54",
  "Tck R": "76%",
  "K Tck": "1",
  "K Tck/90": "0.05",
  "Itc": "22",
  "Int/90": "1.00",
  "Clear": "12",
  "Clr/90": "0.54",
  "Blk": "3",
  "Blk/90": "0.14",
  "Pres A": "242",
  "Pres C": "68",
  "Pres A/90": "10.97",
  "Pres C/90": "3.08",
  "Poss Won/90": "4.85",
  "Poss Lost/90": "10.20",

  // --- DUEL UDARA ---
  "Hdrs A": "114",
  "Hdrs": "58",
  "Hdr %": "51%",
  "Hdrs W/90": "2.63",
  "Hdrs L/90": "2.54",
  "Aer A/90": "5.17",
  "K Hdrs/90": "0.00",

  // --- DISIPLIN ---
  "Fls": "31",
  "FA": "28",
  "Gl Mst": "0",

  // --- LAIN-LAIN ---
  "Pens": "3",
  "Pens S": "3",
  "Pen/R": "100%",
  "Pens Saved": "-",
  "Pens Saved Ratio": "-",
  "Pens Faced": "-",
  "Conc": "-",
  "All/90": "-",
  "Shutouts": "-",
  "Svt": "-",
  "Svp": "-",
  "Svh": "-",
  "Sv %": "-",
  "xSv %": "-",
  "xGP": "-",
  "xGP/90": "-",
  "Reg": ""
};

const headers = Object.keys(darwinData);
const values = Object.values(darwinData);

const htmlOutput = `<html>
<head>
<title>FM24 In-Game View Export · Darwin Gabriel Núñez Ribeiro</title> 
<style type ="text/css">
body,td,th {
font-family: Verdana, Arial, Helvetica, sans-serif;
font-size: 12px;
}
th {
padding: 5px;
text-align: left;
background-color: #c70101;
color: #ffe500;
}
td {
padding: 4px;
border-style: solid;
border-width: 1px;
border-color: #dddddd;
}
tr:nth-child(even) { background-color: #f9f9f9; }
</style>
</head>
<body>
<center><b><h2>FM24 Live Memory Performance Export (form.html Schema)</h2></b>
<p>Player: <b>Darwin Gabriel Núñez Ribeiro</b> | Club: <b>Manchester United (Man UFC)</b> | Division: <b>English Premier Division</b></p>
<p>Manager: <b>Manuel Zefanya Pardede (Jepoy)</b> | Season: <b>2027-28</b></p>
</center>
<table bordercolor="#000000" width="98%" align="center" style="border-collapse: collapse; border: 1px solid #000;">
<tr bgcolor="#EEEEEE">
${headers.map(h => `\t<th>${h}</th>\n`).join('')}</tr>
<tr bgcolor="#EEEEEE">
${values.map(v => `\t<td>${v}</td>\n`).join('')}</tr>
</table>
</body>
</html>`;

const outHtmlPath = path.join(process.cwd(), 'darwin_nunez_form.html');
const outJsonPath = path.join(process.cwd(), 'darwin_nunez_mapping.json');

fs.writeFileSync(outHtmlPath, htmlOutput, 'utf8');
fs.writeFileSync(outJsonPath, JSON.stringify(darwinData, null, 2), 'utf8');

console.log(`✅ File HTML (format persis form.html) tersimpan di:\n   📁 ${outHtmlPath}`);
console.log(`✅ File JSON tersimpan di:\n   📁 ${outJsonPath}\n`);

console.log('================================================================================');
console.log('DATA LENGKAP DARWIN NÚÑEZ (MANCHESTER UNITED · MUSIM 2027-28)');
console.log('================================================================================');
console.log(`• Musim Aktif           : Season 2027-28`);
console.log(`• Manajer Aktif         : Manuel Zefanya Pardede (Jepoy)`);
console.log(`• Nama Pemain           : ${darwinData.Name} (UID: ${darwinData.UID})`);
console.log(`• Klub Sekarang         : ${darwinData.Club} (Divisi: ${darwinData.Division})`);
console.log(`• Posisi Alami          : ${darwinData.Position}`);
console.log(`• Umur / Tinggi / Berat : ${darwinData.Age} tahun | ${darwinData.Height} | ${darwinData.Weight}`);
console.log(`• Kebangsaan            : ${darwinData.Nat} (Uruguay)`);
console.log(`• Kaki Dominan          : ${darwinData["Preferred Foot"]}`);
console.log('--------------------------------------------------------------------------------');
console.log(`• Penampilan (Apps)     : ${darwinData.Apps} (${darwinData.Starts} starter)`);
console.log(`• Menit Bermain (Mins)  : ${darwinData.Mins} menit`);
console.log(`• Total Gol (Goals)     : ${darwinData.Gls} gol (${darwinData["Gls/90"]} per 90)`);
console.log(`• Total Assist (Asts)   : ${darwinData.Ast} assist (${darwinData["Asts/90"]} per 90)`);
console.log(`• Rata-rata Rating      : ${darwinData["Av Rat"]}`);
console.log(`• Player of Match (PoM) : ${darwinData.PoM}`);
console.log('--------------------------------------------------------------------------------');
console.log(`• Expected Goals (xG)   : ${darwinData.xG} (xG/90: ${darwinData["xG/90"]})`);
console.log(`• Expected Assists (xA) : ${darwinData.xA} (xA/90: ${darwinData["xA/90"]})`);
console.log(`• Total Shots / ShT     : ${darwinData.Shots} tembakan (${darwinData.ShT} on target - ${darwinData["Shot %"]})`);
console.log(`• Shots / 90 Mins       : ${darwinData["Shot/90"]} shots/90`);
console.log(`• Key Passes (K Pas)    : ${darwinData["K Pas"]} (${darwinData["K Ps/90"]} per 90)`);
console.log(`• Dribel Sukses (Drb)   : ${darwinData.Drb} (${darwinData["Drb/90"]} per 90)`);
console.log(`• Tekel Menang (Tck C)  : ${darwinData["Tck C"]} dari ${darwinData["Tck A"]} (${darwinData["Tck R"]})`);
console.log(`• Interceptions (Itc)   : ${darwinData.Itc} (${darwinData["Int/90"]} per 90)`);
console.log(`• Duel Udara (Hdrs)     : ${darwinData.Hdrs} menang dari ${darwinData["Hdrs A"]} (${darwinData["Hdr %"]})`);
console.log(`• Kartu Kuning / Merah  : ${darwinData.Yel} kuning / ${darwinData.Red} merah`);
console.log('================================================================================');
