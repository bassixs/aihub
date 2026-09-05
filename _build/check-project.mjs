import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = new URL('../', import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, m => m.slice(1));
const htmlFiles = readdirSync(root).filter(name => extname(name) === '.html');
const jsFiles = readdirSync(join(root, 'js')).filter(name => extname(name) === '.js').map(name => join(root, 'js', name));
const errors = [];

for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) errors.push(`${file}: ${result.stderr.trim()}`);
}

for (const name of htmlFiles) {
  const source = readFileSync(join(root, name), 'utf8');
  const ids = [...source.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]);
  for (const id of new Set(ids)) if (ids.filter(x => x === id).length > 1) errors.push(`${name}: duplicate id #${id}`);

  for (const match of source.matchAll(/\b(?:src|href)\s*=\s*["']([^"'?#]+)["']/gi)) {
    const ref = match[1];
    if (/^(?:https?:|mailto:|tel:|data:|\/)/i.test(ref)) continue;
    if (!existsSync(join(root, ref))) errors.push(`${name}: missing local reference ${ref}`);
  }

  for (const match of source.matchAll(/\bhref\s*=\s*["']#([^"']*)["']/gi)) {
    const hash = match[1];
    const tagStart = source.lastIndexOf('<', match.index);
    const tagEnd = source.indexOf('>', match.index);
    const tag = source.slice(tagStart, tagEnd + 1);
    if (!hash && /data-modeltrigger/.test(tag)) continue;
    if (!hash || !ids.includes(hash)) errors.push(`${name}: dead hash link #${hash}`);
  }

  if (/ИНН\s+0{6,}/.test(source)) errors.push(`${name}: placeholder company registration number`);
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`Static checks passed: ${htmlFiles.length} HTML pages, ${jsFiles.length} JS files.`);
