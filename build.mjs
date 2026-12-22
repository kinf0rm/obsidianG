import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = (p) => path.join(root, 'src', p);

const t0 = Date.now();
const result = await build({
  entryPoints: [src('main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  target: ['es2020'],
  legalComments: 'none',
  logLevel: 'warning',
});

let js = result.outputFiles[0].text;
// Never let inlined code terminate the script element early.
js = js.replace(/<\/script/gi, '<\\/script');

const css = (await readFile(src('style.css'), 'utf8')).replace(/<\/style/gi, '<\\/style');
let html = await readFile(src('index.template.html'), 'utf8');
html = html.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);

if (html.includes('/*__JS__*/') || html.includes('/*__CSS__*/')) {
  throw new Error('Template placeholders were not replaced');
}

const out = path.join(root, 'index.html');
await writeFile(out, html, 'utf8');
console.log(`Built ${out} — ${(html.length / 1024).toFixed(0)} KB in ${Date.now() - t0} ms (JS ${(js.length / 1024).toFixed(0)} KB, CSS ${(css.length / 1024).toFixed(0)} KB)`);
