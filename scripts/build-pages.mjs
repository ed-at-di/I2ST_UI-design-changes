import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// Keep the original Pages workflow compatible with the Angular demo.
const base = process.env.VITE_BASE_PATH || '/I2ST_UI-design-changes/';
if (base !== '/I2ST_UI-design-changes/') throw new Error('Unexpected Pages base path');
execFileSync('node', [
  'node_modules/@angular/cli/bin/ng.js', 'build', '--configuration', 'production,design,pages',
  '--base-href', base
], { stdio: 'inherit' });
// Component CSS and Unity use root-relative URLs. Update only static assets,
// leaving the mock transport's API paths untouched.
for (const file of readdirSync('dist').filter(name => /\.(js|css|html)$/.test(name))) {
  const path = 'dist/' + file;
  const source = readFileSync(path, 'utf8');
  const output = source.replace(/(["'`(])\/(images|unity|azure-speech|audio)\//g, '$1' + base + '$2/');
  if (output !== source) writeFileSync(path, output);
}
const index = readFileSync('dist/index.html', 'utf8');
if (!index.includes('scripts-') || !index.includes(base)) throw new Error('Preview scripts or base missing');
