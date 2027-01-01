// The functions a CPU profile spent its time in: inclusive (with what they call) and their own.
//   node tools/freeze/profile.mjs file.cpuprofile [rows]
import fs from 'node:fs';
const [file, rows = '70'] = process.argv.slice(2);
const p = JSON.parse(fs.readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
for (const n of p.nodes) for (const c of n.children ?? []) byId.get(c).parent = n;
const self = new Map();
p.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (p.timeDeltas[i] ?? 0)));
const key = (n) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`;
const inc = new Map();
const own = new Map();
for (const [id, us] of self) {
  const seen = new Set();
  own.set(key(byId.get(id)), (own.get(key(byId.get(id))) ?? 0) + us);
  for (let n = byId.get(id); n; n = n.parent) {
    const k = key(n);
    if (seen.has(k)) continue;
    seen.add(k);
    inc.set(k, (inc.get(k) ?? 0) + us);
  }
}
const top = (m) => [...m].sort((a, b) => b[1] - a[1]).filter(([k]) => !/^\((root|idle|program)\)/.test(k)).slice(0, Number(rows));
console.log('inclusive ms');
for (const [k, v] of top(inc)) console.log(String(Math.round(v / 1000)).padStart(7), k);
console.log('own ms');
for (const [k, v] of top(own).slice(0, 35)) console.log(String(Math.round(v / 1000)).padStart(7), k);
