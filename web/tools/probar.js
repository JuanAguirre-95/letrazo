#!/usr/bin/env node
// Prueba rápida del motor sin navegador:
//
//   node web/tools/probar.js
//
// Arma cuadernos en vertical y apaisado con varios tipos y revisa las reglas de diseño:
// páginas pares, tamaño A4, letra de las definiciones entre 18 y 31 pt, palabras que existen
// en el diccionario y grillas que coinciden con las palabras. Termina con error si algo falla.

const fs = require('fs');
const path = require('path');
require(path.join(__dirname, '..', 'js', 'motor.js'));
const M = globalThis.Motor;

const texto = fs.readFileSync(path.join(__dirname, '..', '..', 'palabras.txt'), 'utf8');
const { dicc } = M.cargarDiccionario(texto);
let errores = 0;
const fallar = msg => { errores++; console.error('  ERROR:', msg); };

function revisarJuego(j) {
  for (const w of M.palabrasDe(j)) if (!dicc.has(w)) fallar(`palabra fuera del diccionario: ${w}`);
  if (j.tipo === 'escondida') {
    if (j.filas.length !== j.principal.length) fallar('escondida: una fila por letra');
    j.filas.forEach((f, i) => { if (f.palabra[f.posicion] !== j.principal[i]) fallar(`escondida: letra ${i} no coincide`); });
  } else if (j.tipo === 'crucigrama') {
    const celdas = new Map(j.celdas.map(([f, c, ch]) => [f + ',' + c, ch]));
    for (const [lista, df, dc] of [[j.horizontales, 0, 1], [j.verticales, 1, 0]]) {
      for (const p of lista) {
        [...p.palabra].forEach((ch, i) => {
          if (celdas.get((p.fila + df * i) + ',' + (p.columna + dc * i)) !== ch) fallar(`crucigrama: ${p.palabra} no coincide`);
        });
      }
    }
  } else {
    for (const it of j.items) {
      if (it.modo === 'empieza' ? it.palabra[0] !== it.letra : !it.palabra.slice(1).includes(it.letra)) fallar(`rosco: ${it.letra} ${it.palabra}`);
    }
    if (j.partes.some(p => p.length > 9)) fallar('rosco: más de 9 letras por parte');
  }
}

(async () => {
  const casos = [
    { tipo: 'mixto', juegos: 12, orientacion: 'vertical', semilla: 2026 },
    { tipo: 'mixto', juegos: 12, orientacion: 'apaisado', semilla: 2026 },
    { tipo: 'crucigrama,rosco', juegos: 4, orientacion: 'vertical', semilla: 7 },
    { tipo: 'escondida', juegos: 30, orientacion: 'vertical', semilla: 99 },
    { tipo: 'escondida', principales: 'mate,abuela,tango', orientacion: 'apaisado', semilla: 5 },
    { tipo: 'mixto', juegos: 60, tomos: 3, orientacion: 'vertical', semilla: 11 },
    { tipo: 'mixto', juegos: 40, tomos: 2, orientacion: 'apaisado', semilla: 12 },
  ];
  for (const op of casos) {
    const t0 = Date.now();
    const r = await M.generarCuaderno(texto, op);
    const ms = Date.now() - t0;
    const tams = [];
    const [w, h] = op.orientacion === 'apaisado' ? [297, 210] : [210, 297];
    if (r.ancho !== w || r.alto !== h) fallar('tamaño de página');
    if (r.tomos.length !== Math.min(op.tomos || 1, r.juegos.length)) fallar('cantidad de tomos');
    if (r.tomos.reduce((s, t) => s + t.hasta - t.desde + 1, 0) !== r.juegos.length) fallar('los tomos no tienen todos los juegos');
    for (const tomo of r.tomos) {
      const paginas = tomo.paginas;
      if (paginas.length % 2) fallar('cantidad de páginas impar');
      if (!paginas.every(p => p.svg.includes(`viewBox="0 0 ${w} ${h}"`))) fallar('viewBox');
      paginas.forEach((p, i) => {
        const n = i + 1;
        if (/_definiciones$/.test(p.nombre) && n % 2) fallar(`definiciones en página impar (${n})`);
        if (/_grilla$/.test(p.nombre) && !(n % 2)) fallar(`grilla en página par (${n})`);
        // número de página: todas menos la portada y las blancas
        const lleva = p.nombre !== 'portada' && !p.nombre.startsWith('blanco');
        const tiene = p.svg.includes(`>${n}</text>\n</svg>`);
        if (lleva !== tiene) fallar(`número de página ${n} (${p.nombre})`);
        if (!/juego\d+.*_definiciones/.test(p.nombre)) return;
        // los dos primeros <text> son el encabezado y el último el número de página; el resto, las definiciones
        const t = [...p.svg.matchAll(/font-size="([\d.]+)"/g)].map(m => +m[1]).slice(2, -1);
        tams.push(Math.min(...t));
      });
      if (paginas[0].nombre !== 'portada' || paginas[1].nombre !== 'instrucciones' || paginas[2].nombre !== 'indice1') fallar('orden de las primeras páginas');
    }
    r.paginas = r.tomos.flatMap(t => t.paginas);
    if (Math.min(...tams) < M.LETRA_MIN - 0.001) fallar(`letra demasiado chica: ${Math.min(...tams)} mm`);
    if (Math.max(...tams) > M.LETRA_MAX + 0.001) fallar(`letra demasiado grande: ${Math.max(...tams)} mm`);
    r.juegos.forEach(revisarJuego);
    const pt = mm => (mm / 25.4 * 72).toFixed(0);
    console.log(`${JSON.stringify(op)}\n  ${r.juegos.length} juegos, ${r.tomos.length} tomo(s), ${r.paginas.length} páginas, ` +
      `letra ${pt(Math.min(...tams))}-${pt(Math.max(...tams))} pt, ${ms} ms` +
      (r.avisos.length ? `\n  avisos: ${r.avisos.join('; ')}` : ''));
  }
  for (const tipo of M.TIPOS) {
    const j = await M.generarUnJuego(texto, tipo, 123);
    if (!j) fallar(`no se pudo armar un juego de pantalla: ${tipo}`); else revisarJuego(j);
  }
  console.log(errores ? `\n${errores} errores` : '\nTodo bien.');
  process.exit(errores ? 1 : 0);
})();
