#!/usr/bin/env node
// Servidor para probar la página mientras se la cambia (no hace falta armar dist):
//
//   node web/tools/servir.js          -> http://localhost:8080
//   node web/tools/servir.js 3000     -> otro puerto
//   node web/tools/servir.js --dist   -> sirve web/dist (lo que se sube) con los encabezados de _headers
//
// Sirve los archivos de web/ tal cual y arma palabras.js en el momento desde ../palabras.txt,
// así un cambio en el diccionario o en el código se ve con solo recargar la página.

const http = require('http');
const fs = require('fs');
const path = require('path');

const conDist = process.argv.includes('--dist');
const web = conDist ? path.join(__dirname, '..', 'dist') : path.join(__dirname, '..');
const puerto = Number(process.argv.slice(2).find(a => /^\d+$/.test(a))) || 8080;

// con --dist: los encabezados del bloque "/*" de dist/_headers (los mismos que pone Cloudflare Pages)
const encabezados = {};
if (conDist) {
  const bloque = fs.readFileSync(path.join(web, '_headers'), 'utf8').split(/\n(?=\S)/)[0];
  for (const m of bloque.matchAll(/^\s+([\w-]+):\s*(.+)$/gm)) encabezados[m[1]] = m[2];
}
const TIPOS = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.txt': 'text/plain' };

function palabrasJs() {
  // igual que en build.js (sin pasar por las pruebas, para que sea rápido)
  const txt = fs.readFileSync(path.join(web, '..', 'palabras.txt'), 'utf8');
  return 'window.PALABRAS_TXT = ' + JSON.stringify(txt) + ';\n';
}

http.createServer((req, res) => {
  const ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const responder = (codigo, tipo, cuerpo) => {
    res.writeHead(codigo, Object.assign({ 'Content-Type': tipo + '; charset=utf-8', 'Cache-Control': 'no-store' }, encabezados));
    res.end(cuerpo);
  };
  if (ruta === '/palabras.js' && !conDist) return responder(200, 'text/javascript', palabrasJs());
  const archivo = path.normalize(path.join(web, ruta === '/' ? 'index.html' : ruta));
  if (!archivo.startsWith(web + path.sep) || (!conDist && archivo.startsWith(path.join(web, 'dist'))) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) {
    return responder(404, 'text/plain', 'No existe');
  }
  responder(200, TIPOS[path.extname(archivo)] || 'application/octet-stream', fs.readFileSync(archivo));
}).listen(puerto, '127.0.0.1', () => console.log(`Abrí http://localhost:${puerto}  (Ctrl+C para cortar)`));
