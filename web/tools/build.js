#!/usr/bin/env node
// Arma la carpeta web/dist lista para subir (Cloudflare Pages, GitHub Pages, ...).
//
//   node web/tools/build.js
//
// 1. prueba el motor con el diccionario (web/tools/probar.js); si algo falla, no se arma nada
// 2. convierte ../palabras.txt (el mismo que usa generar.py) en dist/palabras.js
// 3. copia solo lo que la página necesita y les pone un "?v=<hash>" a los archivos para que el
//    navegador nunca mezcle una versión vieja con una nueva
//
// Sin dependencias: alcanza con Node 18 o más nuevo.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const web = path.join(__dirname, '..');
const raiz = path.join(web, '..');
const dist = path.join(web, 'dist');

execFileSync(process.execPath, [path.join(__dirname, 'probar.js')], { stdio: 'inherit' });

/** El contenido de palabras.js: el texto de palabras.txt tal cual, en una variable. */
function palabrasJs() {
  const txt = fs.readFileSync(path.join(raiz, 'palabras.txt'), 'utf8');
  return '// Generado desde palabras.txt por web/tools/build.js. No editar: editá palabras.txt.\n' +
    'window.PALABRAS_TXT = ' + JSON.stringify(txt) + ';\n';
}

const ARCHIVOS = ['index.html', 'estilos.css', 'icono.svg', 'js/motor.js', 'js/app.js', 'js/pdf.js',
  'vendor/jspdf.umd.min.js', 'vendor/svg2pdf.umd.min.js', 'vendor/LICENCIAS.txt'];

function armar() {
  fs.rmSync(dist, { recursive: true, force: true });
  for (const f of ARCHIVOS) {
    fs.mkdirSync(path.dirname(path.join(dist, f)), { recursive: true });
    fs.copyFileSync(path.join(web, f), path.join(dist, f));
  }
  fs.writeFileSync(path.join(dist, 'palabras.js'), palabrasJs());

  const hash = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(dist, f))).digest('hex').slice(0, 10);
  let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  html = html.replace(/(href|src)="((?:js|vendor)\/[\w.-]+\.js|estilos\.css|palabras\.js|icono\.svg)"/g,
    (m, a, f) => `${a}="${f}?v=${hash(f)}"`);
  fs.writeFileSync(path.join(dist, 'index.html'), html);

  fs.writeFileSync(path.join(dist, '_headers'),
`/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'

/index.html
  Cache-Control: public, max-age=0, must-revalidate
/
  Cache-Control: public, max-age=0, must-revalidate
/*.js
  Cache-Control: public, max-age=0, must-revalidate
/*.css
  Cache-Control: public, max-age=0, must-revalidate
`);

  let total = 0;
  for (const f of [...ARCHIVOS, 'palabras.js', '_headers']) {
    const tam = fs.statSync(path.join(dist, f)).size;
    total += tam;
    console.log(f.padEnd(28), (tam / 1024).toFixed(0).padStart(5), 'KB');
  }
  console.log('total'.padEnd(28), (total / 1024).toFixed(0).padStart(5), 'KB  ->', dist);
}

if (require.main === module) armar();
module.exports = { palabrasJs };
