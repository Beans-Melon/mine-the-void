import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = new URL('../', import.meta.url);
const read = (file, encoding) => readFile(new URL(file, root), encoding);
const output = resolve(process.argv[2] || 'scratch/Mine the Void.html');
let page = await read('play.html', 'utf8');
page = page.replace('      <a class="home-link" href="index.html">Home</a>\n', '');
let css = await read('style.css', 'utf8');
const licenses = [];
const artwork = await read('assets/void-key-art.webp');
css = css.replace('assets/void-key-art.webp', 'data:image/webp;base64,' + artwork.toString('base64'));
for (const [asset, mime] of [
  ['assets/void-logo.webp', 'image/webp'],
  ['assets/favicon.png', 'image/png'],
  ['assets/rival-battlefield.webp', 'image/webp'],
]) {
  const buf = await read(asset);
  page = page.replaceAll(asset, `data:${mime};base64,` + buf.toString('base64'));
}
for (const font of ['inter', 'space-grotesk']) {
  const binary = await read(`fonts/${font}.woff2`);
  css = css.replace(`fonts/${font}.woff2`, 'data:font/woff2;base64,' + binary.toString('base64'));
  licenses.push(await read(`fonts/${font}-OFL.txt`, 'utf8'));
}
page = page.replace('<link rel="stylesheet" href="style.css">', () => '<style>\n' + css + '</style>');
const scripts = [];
for (const file of ['skillTree.js', 'buried.js', 'engine.js', 'audio.js', 'skillMenu.js', 'codexMenu.js', 'saveTransfer.js', 'game.js']) {
  page = page.replace(`<script src="${file}" defer></script>`, '');
  scripts.push(await read(file, 'utf8'));
}
let code = scripts.join('\n').replace(/<\/script/gi, '<\\/script');
for (const sprite of ['assets/homebase-core.webp', 'assets/rival-core.webp']) {
  const buf = await read(sprite);
  code = code.replaceAll(sprite, 'data:image/webp;base64,' + buf.toString('base64'));
}
page = page.replace('</body>', () => '<script>\n' + code + '</script>\n' +
  '<script type="text/plain" id="font-licenses">\n' + licenses.join('\n\n') + '\n</script>\n</body>');
await mkdir(dirname(output), { recursive: true });
await writeFile(output, page);
console.log(output);
