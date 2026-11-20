import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');

const terms = ['AverageRating', 'Apps', 'Appearances', 'Goals', 'Assists', 'Matches', 'PlayerStats', 'MatchStats'];

for (const term of terms) {
  let idx = 0;
  let count = 0;
  while ((idx = buf.indexOf(term, idx)) !== -1) {
    count++;
    if (count <= 3) {
      console.log(`Term "${term}" at 0x${idx.toString(16)}: ${buf.subarray(Math.max(0, idx - 20), Math.min(buf.length, idx + 50)).toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
    }
    idx += term.length;
  }
  console.log(`Total occurrences of "${term}": ${count}\n`);
}
