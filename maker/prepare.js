// Copies the character maker's web files and the rules text it needs into app/, so the app works offline.
// Run automatically by "npm start" and "npm run dist".
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'app');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const dir of ['js', 'css', 'fonts']) fs.cpSync(path.join(ROOT, 'public', dir), path.join(OUT, dir), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'public', 'maker.html'), path.join(OUT, 'maker.html'));
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', `${f}.json`), 'utf8'));
// The same public content the website serves at /api/content/public (no GM-only rules or monsters).
fs.writeFileSync(path.join(OUT, 'content.json'), JSON.stringify({ spells: read('spells'), glossary: read('glossary'), options: read('options') }));
console.log('Prepared', OUT);
