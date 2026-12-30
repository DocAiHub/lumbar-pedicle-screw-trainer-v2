// Package a self-contained document. The web and file:// versions share all the same code.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { Script } from 'node:vm';
import assert from 'node:assert/strict';

const read = (path, enc = 'utf8') => readFileSync(new URL('./src/' + path, import.meta.url), enc);
const data = name => read('anatomy/' + name + '.deflate', null);
const html = read('template.html');
const meta = JSON.parse(read('anatomy/meta.json'));
const { nx, ny, nz } = meta.grid;
const fonts = read('fonts/fonts.css').replace(/url\(([-a-zA-Z0-9]+\.ttf)\)/g,
  (_, name) => 'url(data:font/ttf;base64,' + read('fonts/' + name, 'base64') + ')');
const css = fonts + '\n' + read('style.css');
const credits = ['vendor/three', 'fonts/barlow', 'fonts/barlowsemicondensed', 'fonts/ibmplexmono']
  .map(f => read(f + '.license')).join('\n\n');
const block = (id, content) => '<script type="application/json" id="' + id + '">' +
  JSON.stringify(content).replaceAll('<', '\\u003c') + '</script>';
// Preserve the original decimal precision and signed zeroes in the transforms.
const rawMeta = read('anatomy/meta.json');
assert.ok(!rawMeta.includes('<'));
const assets = [block('notices', credits), '<script type="application/json" id="metadata">' + rawMeta + '</script>'];
for (const name of ['labels', 'ct', 'meshes']) {
  const bytes = data(name);
  const plain = inflateSync(bytes);
  if (name !== 'meshes') assert.equal(plain.length, nx * ny * nz);
  else for (const mesh of meta.meshes) {
    assert.ok(mesh.voff + mesh.nv * 6 <= plain.length);
    assert.ok(mesh.ioff + mesh.nf * (mesh.i32 ? 12 : 6) <= plain.length);
  }
  assets.push(block(name + '-volume', bytes.toString('base64')));
}
const scripts = ['vendor/three.min.js', 'vendor/OrbitControls.js', 'anatomy.js', 'trainer.js'].map(path => {
  const code = read(path);
  new Script(code, {filename: path});
  assert.ok(!/<\/script/i.test(code), 'Unexpected HTML in ' + path);
  return '<script>\n' + code + '\n</script>';
});
const result = html.replace('/* STYLES */', () => css)
  .replace('<!-- ASSETS -->', () => assets.join('\n'))
  .replace('<!-- SCRIPTS -->', () => scripts.join('\n'));
assert.ok(!result.includes('<!-- ASSETS -->') && !result.includes('<!-- SCRIPTS -->'));
assert.equal((result.match(/<script\b/g) || []).length, 9);
const out = fileURLToPath(new URL('./dist/', import.meta.url));
mkdirSync(out, { recursive: true });
writeFileSync(out + 'index.html', result);
console.log('dist/index.html', Buffer.byteLength(result), 'bytes');
