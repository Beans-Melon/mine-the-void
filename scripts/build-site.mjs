import { cp, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = new URL('../', import.meta.url);
const output = resolve(process.argv[2] || 'dist');
const entries = [
  'index.html', 'play.html', 'style.css', 'landing.css',
  'skillTree.js', 'buried.js', 'engine.js', 'audio.js', 'skillMenu.js',
  'codexMenu.js', 'saveTransfer.js', 'game.js', 'assets', 'fonts',
];

await mkdir(output, { recursive: true });
await Promise.all(entries.map(entry =>
  cp(new URL(entry, root), resolve(output, entry), { recursive: true })));
console.log(output);
