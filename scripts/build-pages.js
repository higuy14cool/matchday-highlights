'use strict';

/**
 * Refreshes the data snapshots and copies the static site into docs/, which is
 * what GitHub Pages publishes (branch main, folder /docs).
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'public');
const OUT = path.join(ROOT, 'docs');

execFileSync(process.execPath, [path.join(__dirname, 'snapshot.js')], { stdio: 'inherit' });

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const entry of fs.readdirSync(SRC, { withFileTypes: true })) {
  fs.cpSync(path.join(SRC, entry.name), path.join(OUT, entry.name), { recursive: true });
}
console.log(`Built ${path.relative(ROOT, OUT)} from public/`);
