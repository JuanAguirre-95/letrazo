#!/usr/bin/env node
// Compara el motor de la web con generar.py, página por página.
//
//   node web/tools/comparar-con-python.js
//
// Corre generar.py (sin PDF) en vertical y en apaisado, con y sin tomos. Toma los juegos que eligió
// el script (juegos.json) y arma el cuaderno con web/js/motor.js. Después compara cada SVG con el de
// Python, redondeando los números a 2 decimales. Si alguien cambia una regla de diseño en un lado y
// no en el otro, esto lo muestra. Hace falta Python 3.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
require(path.join(__dirname, '..', 'js', 'motor.js'));
const M = globalThis.Motor;
const raiz = path.join(__dirname, '..', '..');

const normalizar = s => s.replace(/\r\n/g, '\n').replace(/-?\d+(\.\d+)?/g, x => (Math.round(parseFloat(x) * 100) / 100).toFixed(2)).trim();
const python = process.platform === 'win32' ? 'python' : 'python3';

let errores = 0;
for (const [orientacion, tomos, juegos] of [['vertical', 1, 9], ['apaisado', 1, 9], ['vertical', 3, 30], ['apaisado', 2, 40]]) {
  const salida = fs.mkdtempSync(path.join(os.tmpdir(), 'comparar-'));
  execFileSync(python, [path.join(raiz, 'generar.py'), '--sin-pdf', '--semilla', '2026', '--juegos', String(juegos),
    '--orientacion', orientacion, '--tomos', String(tomos), '--salida', salida], { stdio: 'ignore' });
  const carpeta = path.join(salida, fs.readdirSync(salida)[0]);
  const lista = JSON.parse(fs.readFileSync(path.join(carpeta, 'juegos.json'), 'utf8'));

  M.configurarOrientacion(orientacion);
  const partes = M.repartirEnTomos(lista, tomos);
  let paginas = 0, distintas = 0;
  partes.forEach((parte, t) => {
    const tomo = partes.length > 1 ? [t + 1, partes.length] : null;
    const web = M.armarCuaderno(parte, 'Palabras Cruzadas', 'Letra grande', tomo);
    const dir = path.join(carpeta, 'svg', tomo ? `tomo${t + 1}` : '');
    const py = fs.readdirSync(dir).filter(f => f.endsWith('.svg')).sort();
    if (py.length !== web.length) { console.error(`  ${orientacion} tomo ${t + 1}: Python ${py.length} páginas, web ${web.length}`); errores++; return; }
    py.forEach((f, i) => {
      paginas++;
      const a = normalizar(fs.readFileSync(path.join(dir, f), 'utf8'));
      const b = normalizar(web[i].svg);
      if (a !== b || !f.endsWith(`_${web[i].nombre}.svg`)) {
        distintas++;
        if (distintas <= 3) {
          const la = a.split('\n'), lb = b.split('\n');
          const k = la.findIndex((l, j) => l !== lb[j]);
          console.error(`  distinta: ${f} (web: ${web[i].nombre})\n    python: ${la[k]}\n    web:    ${lb[k]}`);
        }
      }
    });
  });
  if (distintas) errores++;
  console.log(`${orientacion}, ${tomos} tomo(s), ${juegos} juegos: ${paginas} páginas, ${distintas ? distintas + ' distintas' : 'todas iguales'}`);
  fs.rmSync(salida, { recursive: true, force: true });
}
console.log(errores ? '\nHay diferencias con generar.py.' : '\nLa web arma las mismas páginas que generar.py.');
process.exit(errores ? 1 : 0);
