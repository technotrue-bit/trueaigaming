// Prints the numbers results.json holds: each page's median over its runs.
import fs from 'node:fs';
const files = process.argv.slice(2);
const med = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] ?? null;
let md = '';
for (const f of files) {
  if (!fs.existsSync(f)) continue;
  const rows = JSON.parse(fs.readFileSync(f, 'utf8'));
  md += `### ${f.split('/').pop()}\n${rows[0]?.ua ?? ''}\n\n| page | runs | ready ms | longest freeze ms | frozen in all ms | freezes | after ready: longest | after: in all | GL calls ms (link+status / draw / textures) |\n|---|---|---|---|---|---|---|---|---|\n`;
  for (const key of [...new Set(rows.map((r) => r.name.split('.').slice(0, 2).join('.')))]) {
    const rs = rows.filter((r) => r.name.startsWith(`${key}.`));
    const g = (r, ks) => Math.round(ks.reduce((s, k) => s + (r.gl?.[k]?.[1] ?? 0), 0));
    md += `| ${key} | ${rs.length} | ${rs.map((r) => r.ready).join(' / ')} | **${med(rs.map((r) => r.worst))}** (${rs.map((r) => r.worst).join(' / ')}) | **${med(rs.map((r) => r.frozen))}** | ${med(rs.map((r) => r.blocks.length))} | ${med(rs.map((r) => r.afterWorst))} | ${med(rs.map((r) => r.afterFrozen))} | ${med(rs.map((r) => g(r, ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation'])))} / ${med(rs.map((r) => g(r, ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clear'])))} / ${med(rs.map((r) => g(r, ['texImage2D', 'texSubImage2D', 'texStorage2D', 'generateMipmap', 'readPixels', 'texImage3D', 'texStorage3D', 'bufferData'])))} |\n`;
  }
  for (const r of rows.filter((x) => x.name.endsWith('.1'))) {
    md += `\n- ${r.name}: events ${JSON.stringify(r.events)}; freezes at ${r.blocks.map(([a, d]) => `${a}+${d}`).join(', ')}; after: ${r.after.slice(0, 40).map(([a, d]) => `${a}+${d}`).join(', ')}`;
    if (r.marks?.length) md += `; marks ${r.marks.slice(0, 120).map(([n, a, d]) => `${n}@${a}${d ? `+${d}` : ''}`).join(', ')}`;
  }
  md += '\n\n';
}
console.log(md);
