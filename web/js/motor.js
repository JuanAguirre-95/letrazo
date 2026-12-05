/*
 * Motor de juegos: es la misma lógica que generar.py, pasada a JavaScript.
 *
 *   - lee el diccionario (palabras.txt, el mismo archivo que usa el script de Python)
 *   - arma los tres juegos: palabra escondida, crucigrama y rosco
 *   - dibuja las páginas del cuaderno en SVG (A4 vertical o apaisado), con las mismas
 *     medidas, márgenes y tamaños de letra mínimos que generar.py
 *
 * No toca la pantalla: lo usan app.js (para jugar) y pdf.js (para el cuaderno).
 * Funciona en el navegador y en Node (para las pruebas): todo queda en globalThis.Motor.
 *
 * Si cambiás una regla acá, cambiala también en generar.py (y al revés).
 */
(function () {
  'use strict';

  // ------------------------------------------------------------ Página (mm)
  let ANCHO = 210.0, ALTO = 297.0;    // A4 vertical (en apaisado se invierte)
  const MARGEN_INTERNO = 24.0;        // lado del lomo (encuadernado)
  const MARGEN_EXTERNO = 14.0;
  const MARGEN_SUP = 16.0;
  const MARGEN_INF = 16.0;
  const ALTO_ENCABEZADO = 16.0;       // "JUEGO n" + línea
  const SEPARACION_GRILLA = 8.0;      // entre el encabezado y la grilla

  const FUENTE = 'Arial, Verdana, Helvetica, sans-serif';
  const NEGRO = '#000000';
  const BLANCO = '#FFFFFF';

  const TRAZO_CELDA = 1.0;     // mm (~2,8 pt) borde de cada casilla
  const TRAZO_PRINCIPAL = 3.2; // mm (~9 pt)   marco de la columna de la palabra escondida

  const LETRA_MAX = 11.0;      // mm (~31 pt) tamaño máximo de las definiciones
  const LETRA_MIN = 6.4;       // mm (~18 pt) nunca más chico que esto
  const ANCHO_CARACTER = 0.52; // ancho medio de un carácter en Arial negrita, en "em"

  const TIPOS = ['escondida', 'crucigrama', 'rosco'];
  const LETRAS_ROSCO = 'ABCDEFGHIJLMNÑOPQRSTUVXYZ'; // el abecedario sin K ni W
  const PASO_FILA_ROSCO = 1.15;                    // separación entre filas, en casillas

  const OPCIONES_POR_DEFECTO = {
    tipo: 'mixto', juegos: 20, titulo: 'Palabras Cruzadas', subtitulo: 'Letra grande',
    orientacion: 'vertical', tomos: 1, principales: '', min: 4, max: 7, ancho: 10, palabras: 10, casilla: 17.0,
    semilla: null,
  };

  // ============================================================ Azar con semilla
  // (no da los mismos juegos que Python con la misma semilla: cada uno tiene su propio azar)
  function crearAzar(semilla) {
    let s = (semilla >>> 0) || 1;
    function siguiente() {                 // mulberry32
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return {
      random: siguiente,
      choice(lista) { return lista[Math.floor(siguiente() * lista.length)]; },
      shuffle(lista) {
        for (let i = lista.length - 1; i > 0; i--) {
          const j = Math.floor(siguiente() * (i + 1));
          [lista[i], lista[j]] = [lista[j], lista[i]];
        }
        return lista;
      },
    };
  }

  function semillaAlAzar() { return 1 + Math.floor(Math.random() * 999999); }

  // ============================================================ Palabras
  /** Mayúsculas sin tildes, conservando la Ñ. */
  function normalizar(palabra) {
    const s = String(palabra).trim().toUpperCase().replace(/Ñ/g, '\0');
    return s.normalize('NFD').replace(/\p{Mn}/gu, '').replace(/\0/g, 'Ñ');
  }

  /** Devuelve { dicc: Map(PALABRA -> definición), avisos: [...] } */
  function cargarDiccionario(texto) {
    const dicc = new Map();
    const avisos = [];
    String(texto).split(/\r?\n/).forEach((cruda, i) => {
      const linea = cruda.trim();
      if (!linea || linea.startsWith('#')) return;
      const corte = linea.indexOf('|');
      if (corte < 0) { avisos.push(`línea ${i + 1} sin '|', se ignora: ${linea}`); return; }
      const pal = linea.slice(0, corte).trim();
      const defi = linea.slice(corte + 1).trim();
      const clave = normalizar(pal);
      if (!/^\p{L}+$/u.test(clave)) { avisos.push(`línea ${i + 1}: '${pal}' no es una sola palabra, se ignora`); return; }
      dicc.set(clave, defi);
    });
    return { dicc, avisos };
  }

  // ============================================================ Palabra escondida
  /** Una palabra horizontal por cada letra de `principal`. Devuelve [[palabra, posición], ...] o null. */
  function armarEscondida(principal, indice, usadas, anchoMax, rng, intentos = 600) {
    for (const estricto of [true, false]) {   // primero sin repetir palabras de otros juegos
      const mejores = [];
      for (let n = 0; n < intentos; n++) {
        const filas = [];
        const enJuego = new Set([principal]);
        let izq = 0, der = 0;                  // columnas relativas a la columna principal
        let completo = true;
        for (const letra of principal) {
          const cands = (indice.get(letra) || []).filter(([w, p]) =>
            !enJuego.has(w) && !(estricto && usadas.has(w)) &&
            Math.max(der, w.length - 1 - p) - Math.min(izq, -p) + 1 <= anchoMax);
          if (!cands.length) { completo = false; break; }
          const [w, p] = rng.choice(cands);
          filas.push([w, p]);
          enJuego.add(w);
          izq = Math.min(izq, -p);
          der = Math.max(der, w.length - 1 - p);
        }
        if (completo) {
          mejores.push([der - izq + 1, filas]);
          if (mejores.length >= 40) break;
        }
      }
      if (mejores.length) {
        // entre las grillas posibles, una de las más angostas (casillas más grandes)
        const anchoMin = Math.min(...mejores.map(m => m[0]));
        return rng.choice(mejores.filter(m => m[0] === anchoMin).map(m => m[1]));
      }
    }
    return null;
  }

  function juegoEscondida(principal, dicc, indice, usadas, anchoMax, rng) {
    const filas = armarEscondida(principal, indice, usadas, anchoMax, rng);
    if (!filas) return null;
    return {
      tipo: 'escondida',
      principal,
      definicion_principal: dicc.get(principal) || '',
      filas: filas.map(([w, p]) => ({ palabra: w, posicion: p, definicion: dicc.get(w) })),
    };
  }

  // ============================================================ Crucigrama
  const H = 'H', V = 'V';
  const clave = (f, c) => f + ',' + c;

  /** Un intento de armado greedy. Devuelve [[palabra, fila, col, dir], ...]. */
  function intentoCrucigrama(pool, maxCols, maxFilas, objetivo, rng) {
    const grilla = new Map(), dirs = new Map(), colocadas = [], enJuego = new Set();
    const primeras = pool.filter(w => w.length >= 5 && w.length <= Math.min(maxCols, 8));
    if (!primeras.length) return [];
    const w0 = rng.choice(primeras);
    const caja = [0, 0, 0, w0.length - 1];  // fila_min, fila_max, col_min, col_max

    function poner(w, f0, c0, d) {
      const [df, dc] = d === H ? [0, 1] : [1, 0];
      for (let i = 0; i < w.length; i++) {
        const k = clave(f0 + df * i, c0 + dc * i);
        grilla.set(k, w[i]);
        if (!dirs.has(k)) dirs.set(k, new Set());
        dirs.get(k).add(d);
      }
      colocadas.push([w, f0, c0, d]);
      enJuego.add(w);
      const finF = f0 + df * (w.length - 1), finC = c0 + dc * (w.length - 1);
      caja[0] = Math.min(caja[0], f0); caja[1] = Math.max(caja[1], finF);
      caja[2] = Math.min(caja[2], c0); caja[3] = Math.max(caja[3], finC);
    }

    function crucesSiEntra(w, f0, c0, d) {
      const [df, dc] = d === H ? [0, 1] : [1, 0];
      const n = w.length;
      const finF = f0 + df * (n - 1), finC = c0 + dc * (n - 1);
      if (Math.max(caja[1], finF) - Math.min(caja[0], f0) + 1 > maxFilas ||
          Math.max(caja[3], finC) - Math.min(caja[2], c0) + 1 > maxCols) return -1;
      if (grilla.has(clave(f0 - df, c0 - dc)) || grilla.has(clave(finF + df, finC + dc))) return -1;
      let cruces = 0;
      for (let i = 0; i < n; i++) {
        const f = f0 + df * i, c = c0 + dc * i, k = clave(f, c);
        if (grilla.has(k)) {
          if (grilla.get(k) !== w[i] || dirs.get(k).has(d)) return -1;
          cruces++;
        } else if (grilla.has(clave(f + dc, c + df)) || grilla.has(clave(f - dc, c - df))) {
          return -1;  // los vecinos perpendiculares tienen que estar vacíos
        }
      }
      if (cruces === 0 || cruces === n) return -1;
      return cruces;
    }

    poner(w0, 0, 0, H);
    let huboAvance = true;
    while (huboAvance && colocadas.length < objetivo) {
      huboAvance = false;
      rng.shuffle(pool);
      for (const w of pool) {
        if (enJuego.has(w)) continue;
        const opciones = [];
        for (const [k, ch] of Array.from(grilla.entries())) {
          const [f, c] = k.split(',').map(Number);
          for (let i = 0; i < w.length; i++) {
            if (w[i] !== ch) continue;
            for (const d of [H, V]) {
              if (dirs.get(k).has(d)) continue;
              const [f0, c0] = d === H ? [f, c - i] : [f - i, c];
              const n = crucesSiEntra(w, f0, c0, d);
              if (n > 0) opciones.push([n, f0, c0, d]);
            }
          }
        }
        if (opciones.length) {
          const mejor = Math.max(...opciones.map(o => o[0]));
          const [, f0, c0, d] = rng.choice(opciones.filter(o => o[0] === mejor));
          poner(w, f0, c0, d);
          huboAvance = true;
          if (colocadas.length >= objetivo) break;
        }
      }
    }
    return colocadas;
  }

  function armarCrucigrama(dicc, usadas, maxCols, maxFilas, objetivo, rng, intentos = 60) {
    const largoMax = Math.min(9, Math.max(maxCols, maxFilas));
    const todas = [...dicc.keys()].filter(w => w.length >= 3 && w.length <= largoMax);
    let mejor = null, mejorPuntaje = null;
    const mayor = (a, b) => a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1];
    for (const estricto of [true, false]) {
      const pool = todas.filter(w => !(estricto && usadas.has(w)));
      for (let n = 0; n < intentos; n++) {
        const col = intentoCrucigrama(pool.slice(), maxCols, maxFilas, objetivo, rng);
        if (!col.length) continue;
        const celdas = col.reduce((s, x) => s + x[0].length, 0);
        // más palabras primero; después, más cruces (= menos celdas para las mismas palabras)
        const puntaje = [col.length, -celdas + 2 * col.length];
        if (mejor === null || mayor(puntaje, mejorPuntaje)) { mejor = col; mejorPuntaje = puntaje; }
        if (col.length >= objetivo && estricto) break;
      }
      if (mejor && mejor.length >= Math.min(objetivo, 6)) return mejor;
    }
    return mejor && mejor.length >= 4 ? mejor : null;
  }

  function juegoCrucigrama(dicc, usadas, maxCols, maxFilas, objetivo, rng) {
    let colocadas = armarCrucigrama(dicc, usadas, maxCols, maxFilas, objetivo, rng);
    if (!colocadas) return null;
    const fMin = Math.min(...colocadas.map(x => x[1]));
    const cMin = Math.min(...colocadas.map(x => x[2]));
    colocadas = colocadas.map(([w, f, c, d]) => [w, f - fMin, c - cMin, d]);

    const celdas = new Map();
    for (const [w, f0, c0, d] of colocadas) {
      const [df, dc] = d === H ? [0, 1] : [1, 0];
      for (let i = 0; i < w.length; i++) celdas.set(clave(f0 + df * i, c0 + dc * i), w[i]);
    }
    const porPosicion = (a, b) => a[0] - b[0] || a[1] - b[1];

    // Numeración clásica: de arriba hacia abajo y de izquierda a derecha
    const inicios = [...new Set(colocadas.map(([, f, c]) => clave(f, c)))]
      .map(k => k.split(',').map(Number)).sort(porPosicion);
    const numero = new Map(inicios.map(([f, c], i) => [clave(f, c), i + 1]));
    const pistas = { H: [], V: [] };
    for (const [w, f0, c0, d] of colocadas) {
      pistas[d].push({ numero: numero.get(clave(f0, c0)), palabra: w, definicion: dicc.get(w), fila: f0, columna: c0 });
    }
    pistas.H.sort((a, b) => a.numero - b.numero);
    pistas.V.sort((a, b) => a.numero - b.numero);

    const listaCeldas = [...celdas.entries()].map(([k, ch]) => [...k.split(',').map(Number), ch]).sort(porPosicion);
    return {
      tipo: 'crucigrama',
      filas_grilla: Math.max(...listaCeldas.map(x => x[0])) + 1,
      columnas_grilla: Math.max(...listaCeldas.map(x => x[1])) + 1,
      celdas: listaCeldas,
      numeros: inicios.map(([f, c]) => [f, c, numero.get(clave(f, c))]),
      horizontales: pistas.H,
      verticales: pistas.V,
    };
  }

  // ============================================================ Rosco
  /** Una palabra por letra: preferentemente que EMPIECE con la letra; si no hay, que la CONTENGA. */
  function juegoRosco(dicc, usadas, largoMax, filasPorParte, rng, avisos) {
    const candidatas = [...dicc.keys()].filter(w => w.length >= 3 && w.length <= largoMax);
    const items = [], enJuego = new Set();
    for (const letra of LETRAS_ROSCO) {
      let elegido = null;
      // Con letras raras (X, Ñ...) hay muy pocas que empiecen: ahí se prefiere variar con "contiene"
      // antes que repetir siempre la misma palabra.
      const rara = candidatas.filter(w => w[0] === letra).length < 3;
      const orden = rara
        ? [['empieza', true], ['contiene', true], ['empieza', false], ['contiene', false]]
        : [['empieza', true], ['empieza', false], ['contiene', true], ['contiene', false]];
      for (const [modo, estricto] of orden) {
        const libres = candidatas.filter(w => !enJuego.has(w) && !(estricto && usadas.has(w)));
        let opciones;
        if (rara && !estricto) {
          opciones = libres.filter(w => w[0] === letra).map(w => ['empieza', w])
            .concat(libres.filter(w => w.slice(1).includes(letra)).map(w => ['contiene', w]));
        } else if (modo === 'empieza') {
          opciones = libres.filter(w => w[0] === letra).map(w => [modo, w]);
        } else {
          opciones = libres.filter(w => w.slice(1).includes(letra)).map(w => [modo, w]);
        }
        if (opciones.length) { elegido = rng.choice(opciones); break; }
      }
      if (!elegido) { if (avisos) avisos.push(`rosco sin palabra para la letra ${letra}`); continue; }
      const [modo, w] = elegido;
      enJuego.add(w);
      items.push({ letra, modo, palabra: w, definicion: dicc.get(w) });
    }
    if (items.length < 10) return null;
    // repartir las letras en partes parejas (cada parte = definiciones + grilla en una hoja doble)
    const partesN = Math.ceil(items.length / filasPorParte);
    const base = Math.floor(items.length / partesN), extra = items.length % partesN;
    const partes = [];
    let i = 0;
    for (let k = 0; k < partesN; k++) {
      const n = base + (k < extra ? 1 : 0);
      partes.push(Array.from({ length: n }, (_, j) => i + j));
      i += n;
    }
    return { tipo: 'rosco', items, partes };
  }

  /** [largo máximo de palabra, filas por parte] según el tamaño de página. */
  function tamanoRosco(casillaMin) {
    const ancho = ANCHO - MARGEN_INTERNO - MARGEN_EXTERNO;
    const alto = ALTO - MARGEN_SUP - ALTO_ENCABEZADO - SEPARACION_GRILLA - MARGEN_INF;
    const largoMax = Math.min(10, Math.trunc(ancho / casillaMin - 1.6));
    // no más de 9 letras por parte: así las definiciones entran con letra grande
    const filas = Math.min(9, Math.floor(alto / (casillaMin * PASO_FILA_ROSCO)));
    return [largoMax, filas];
  }

  /** Cuántas columnas y filas entran en la página con casillas de al menos `casillaMin` mm. */
  function tamanoCrucigrama(casillaMin) {
    const ancho = ANCHO - MARGEN_INTERNO - MARGEN_EXTERNO;
    const alto = ALTO - MARGEN_SUP - ALTO_ENCABEZADO - SEPARACION_GRILLA - MARGEN_INF;
    return [Math.floor(ancho / casillaMin), Math.floor(alto / casillaMin)];
  }

  function palabrasDe(juego) {
    if (juego.tipo === 'escondida') return [juego.principal, ...juego.filas.map(f => f.palabra)];
    if (juego.tipo === 'rosco') return juego.items.map(it => it.palabra);
    return [...juego.horizontales, ...juego.verticales].map(p => p.palabra);
  }

  // ============================================================ Generación
  /** 'mixto' = los tres tipos alternados; o una lista separada por comas, que se repite en ese orden. */
  function listaDeTipos(tipo, cantidad) {
    const ciclo = tipo === 'mixto' ? TIPOS.slice() : String(tipo).split(',').map(t => t.trim()).filter(Boolean);
    const malos = ciclo.filter(t => !TIPOS.includes(t));
    if (malos.length || !ciclo.length) throw new Error(`Tipo desconocido: ${malos.join(', ') || tipo}`);
    return Array.from({ length: cantidad }, (_, i) => ciclo[i % ciclo.length]);
  }

  /**
   * Arma los juegos. `a` tiene min, max, casilla, ancho, palabras (como los argumentos de generar.py).
   * `alAvanzar(n, total)` se llama después de cada juego (para mostrar el progreso).
   * Es async para poder ceder el control al navegador entre juego y juego.
   */
  async function generarJuegos(dicc, tipos, rng, a, principales, alAvanzar, avisos = []) {
    const indice = new Map();
    for (const w of dicc.keys()) {
      if (w.length < 3) continue;
      for (let p = 0; p < w.length; p++) {
        if (!indice.has(w[p])) indice.set(w[p], []);
        indice.get(w[p]).push([w, p]);
      }
    }
    const elegidas = (principales || []).map(normalizar);
    const aleatorias = rng.shuffle([...dicc.keys()].filter(w => w.length >= a.min && w.length <= a.max));
    const [maxCols, maxFilas] = tamanoCrucigrama(a.casilla);

    const usadas = new Set(), juegos = [];
    const reserva = [];  // palabras ya usadas en otros juegos: sirven de escondida si se acaban las nuevas
    for (let t = 0; t < tipos.length; t++) {
      const tipo = tipos[t];
      let juego = null;
      if (tipo === 'escondida') {
        while (juego === null && (elegidas.length || aleatorias.length || reserva.length)) {
          let principal;
          if (elegidas.length) {
            principal = elegidas.shift();
          } else if (aleatorias.length) {
            principal = aleatorias.pop();
            if (usadas.has(principal)) { reserva.push(principal); continue; }
          } else {
            // en cuadernos muy largos: repetir una palabra de otro juego (nunca otra escondida)
            principal = reserva.pop();
            if (juegos.some(j => j.tipo === 'escondida' && j.principal === principal)) continue;
          }
          juego = juegoEscondida(principal, dicc, indice, usadas, a.ancho, rng);
          if (!juego) avisos.push(`no se pudo armar un juego con '${principal}'`);
        }
      } else if (tipo === 'rosco') {
        // en el rosco las casillas pueden ser un poco más chicas (cada fila es corta y está separada)
        juego = juegoRosco(dicc, usadas, ...tamanoRosco(Math.min(a.casilla, 14.0)), rng, avisos);
        if (!juego) avisos.push('no se pudo armar un rosco');
      } else {
        juego = juegoCrucigrama(dicc, usadas, maxCols, maxFilas, a.palabras, rng);
        if (!juego) avisos.push('no se pudo armar un crucigrama');
      }
      if (juego) {
        palabrasDe(juego).forEach(w => usadas.add(w));
        juegos.push(juego);
      }
      if (alAvanzar) await alAvanzar(t + 1, tipos.length);
    }
    return juegos;
  }

  // ============================================================ SVG
  /** Como f"{n:.2f}" de Python: en un empate exacto (163.625) redondea al par; toFixed iría para arriba. */
  function f2(n) {
    // en binario, un empate exacto a 2 decimales solo pasa con ,125 ,375 ,625 y ,875 (n * 8 impar y exacto)
    const octavos = n * 8;
    if (Number.isInteger(octavos) && Math.abs(octavos % 2) === 1) {
      const piso = Math.floor(n * 100);   // exacto para estos valores
      return ((piso % 2 === 0 ? piso : piso + 1) / 100).toFixed(2);
    }
    return n.toFixed(2);
  }

  /** Como sum() de Python 3.12+, que suma floats con compensación (Neumaier): da exactamente lo mismo. */
  function sumar(valores) {
    let s = 0, c = 0;
    for (const x of valores) {
      const t = s + x;
      c += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s;
      s = t;
    }
    return s + c;
  }
  const num = n => String(Math.round(n * 10000) / 10000);

  function esc(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
  }

  function svgPagina(contenido) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${num(ANCHO)}mm" height="${num(ALTO)}mm" ` +
      `viewBox="0 0 ${num(ANCHO)} ${num(ALTO)}">\n` +
      `<rect x="0" y="0" width="${num(ANCHO)}" height="${num(ALTO)}" fill="${BLANCO}"/>\n` +
      `${contenido}\n</svg>\n`;
  }

  function texto(x, y, t, tam, anchor = 'start', peso = 'bold') {
    return `<text x="${f2(x)}" y="${f2(y)}" font-family="${FUENTE}" font-size="${f2(tam)}" ` +
      `font-weight="${peso}" fill="${NEGRO}" text-anchor="${anchor}">${esc(t)}</text>`;
  }

  function casilla(x, y, lado) {
    return `<rect x="${f2(x)}" y="${f2(y)}" width="${f2(lado)}" height="${f2(lado)}" ` +
      `fill="${BLANCO}" stroke="${NEGRO}" stroke-width="${TRAZO_CELDA}"/>`;
  }

  function configurarOrientacion(orientacion) {
    [ANCHO, ALTO] = orientacion === 'apaisado' ? [297.0, 210.0] : [210.0, 297.0];
  }

  const apaisado = () => ANCHO > ALTO;

  /** [x_izquierda, x_derecha] del área útil según de qué lado del cuaderno cae. */
  function margenes(esDerecha) {
    return esDerecha ? [MARGEN_INTERNO, ANCHO - MARGEN_EXTERNO] : [MARGEN_EXTERNO, ANCHO - MARGEN_INTERNO];
  }

  function encabezado(n, x0, x1, subtitulo, titulo) {
    const y = MARGEN_SUP + 11;
    const partes = [texto(x0, y, titulo || `JUEGO ${n}`, 13),
      texto(x1, y, subtitulo, 9, 'end'),
      `<line x1="${num(x0)}" y1="${num(y + 5)}" x2="${num(x1)}" y2="${num(y + 5)}" stroke="${NEGRO}" stroke-width="1.6"/>`];
    return [partes.join('\n'), y + 5];
  }

  function nombreTipo(juego) {
    return { crucigrama: 'CRUCIGRAMA', rosco: 'ROSCO' }[juego.tipo] || 'PALABRA ESCONDIDA';
  }

  // ------------------------------------------------------------ Grillas
  function grillaEscondida(juego, x0, y0, ancho, alto, { solucion = false, celdaMax = 26.0 } = {}) {
    const filas = juego.filas;
    const izq = Math.min(...filas.map(f => -f.posicion));
    const ncols = Math.max(...filas.map(f => f.palabra.length - 1 - f.posicion)) - izq + 1;
    const nfilas = filas.length;
    // una columna extra a la izquierda para los números de fila, y un poco arriba para la flecha
    const celda = Math.min(celdaMax, ancho / (ncols + 1), alto / (nfilas + 0.9));
    const gx = x0 + (ancho - (ncols + 1) * celda) / 2 + celda;
    const gy = y0 + 0.9 * celda;
    const colP = -izq;

    const out = [];
    const cx = gx + (colP + 0.5) * celda;
    const t = 0.32 * celda;
    out.push(`<polygon points="${f2(cx - t)},${f2(gy - 0.75 * celda)} ${f2(cx + t)},${f2(gy - 0.75 * celda)} ` +
      `${f2(cx)},${f2(gy - 0.18 * celda)}" fill="${NEGRO}"/>`);
    filas.forEach((f, i) => {
      const y = gy + i * celda;
      const c0 = -f.posicion - izq;
      out.push(texto(gx + c0 * celda - 0.22 * celda, y + 0.72 * celda, i + 1, 0.62 * celda, 'end'));
      [...f.palabra].forEach((letra, j) => {
        const x = gx + (c0 + j) * celda;
        out.push(casilla(x, y, celda));
        if (solucion) out.push(texto(x + celda / 2, y + 0.74 * celda, letra, 0.64 * celda, 'middle'));
      });
    });
    // Marco grueso de la columna de la palabra escondida (encima de todo)
    out.push(`<rect x="${f2(gx + colP * celda)}" y="${f2(gy)}" width="${f2(celda)}" ` +
      `height="${f2(nfilas * celda)}" fill="none" stroke="${NEGRO}" ` +
      `stroke-width="${TRAZO_PRINCIPAL}" stroke-linejoin="miter"/>`);
    return out.join('\n');
  }

  function grillaCrucigrama(juego, x0, y0, ancho, alto, { solucion = false, celdaMax = 26.0 } = {}) {
    const ncols = juego.columnas_grilla, nfilas = juego.filas_grilla;
    const celda = Math.min(celdaMax, ancho / ncols, alto / nfilas);
    const gx = x0 + (ancho - ncols * celda) / 2;
    const gy = y0;
    const out = [];
    for (const [f, c, letra] of juego.celdas) {
      const x = gx + c * celda, y = gy + f * celda;
      out.push(casilla(x, y, celda));
      if (solucion) out.push(texto(x + celda / 2, y + 0.84 * celda, letra, 0.56 * celda, 'middle'));
    }
    const tamNum = (solucion ? 0.27 : 0.38) * celda;  // en la solución, más chico para no tapar la letra
    for (const [f, c, n] of juego.numeros) {
      const x = gx + c * celda, y = gy + f * celda;
      out.push(texto(x + 0.08 * celda, y + 0.08 * celda + tamNum * 0.78, n, tamNum));
    }
    return out.join('\n');
  }

  function grillaRosco(juego, x0, y0, ancho, alto, { parte, solucion = false, celdaMax = 24.0 } = {}) {
    const items = parte.map(i => juego.items[i]);
    const largo = Math.max(...items.map(it => it.palabra.length));
    const celda = Math.min(celdaMax, alto / (items.length * PASO_FILA_ROSCO), ancho / (largo + 1.6));
    const out = [];
    items.forEach((it, k) => {
      const y = y0 + k * celda * PASO_FILA_ROSCO;
      const r = celda * 0.5;
      const cx = x0 + r, cy = y + r;
      out.push(`<circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(r - 0.7)}" fill="${BLANCO}" ` +
        `stroke="${NEGRO}" stroke-width="1.4"/>`);
      out.push(texto(cx, y + 0.72 * celda, it.letra, 0.6 * celda, 'middle'));
      const xc = x0 + 1.6 * celda;
      [...it.palabra].forEach((letra, j) => {
        out.push(casilla(xc + j * celda, y, celda));
        if (solucion) out.push(texto(xc + (j + 0.5) * celda, y + 0.74 * celda, letra, 0.64 * celda, 'middle'));
      });
    });
    return out.join('\n');
  }

  function grilla(juego, x0, y0, ancho, alto, opciones) {
    if (juego.tipo === 'rosco') return grillaRosco(juego, x0, y0, ancho, alto, opciones);
    const fn = juego.tipo === 'crucigrama' ? grillaCrucigrama : grillaEscondida;
    return fn(juego, x0, y0, ancho, alto, opciones);
  }

  // ------------------------------------------------------------ Texto
  /** Como textwrap.wrap de Python: corta en espacios comunes (el espacio duro no se corta). */
  function envolver(t, ancho, cortarLargas = true) {
    ancho = Math.max(1, ancho);
    const palabras = String(t).split(/[ \t\n\r\f\v]+/).filter(Boolean);
    const lineas = [];
    let actual = '';
    for (let w of palabras) {
      if (actual && actual.length + 1 + w.length <= ancho) { actual += ' ' + w; continue; }
      if (actual) { lineas.push(actual); actual = ''; }
      while (cortarLargas && w.length > ancho) { lineas.push(w.slice(0, ancho)); w = w.slice(ancho); }
      actual = w;
    }
    if (actual) lineas.push(actual);
    return lineas;
  }

  const esMayuscula = c => c !== c.toLowerCase() && c === c.toUpperCase();

  /** Ancho aproximado (mm) de un texto en Arial negrita: las mayúsculas son más anchas. */
  function anchoTexto(s, tam) {
    let total = 0;
    for (const c of s) total += esMayuscula(c) ? 0.74 : ANCHO_CARACTER;
    return total * tam;
  }

  function conLetras(definicion, palabra) {
    return `${definicion} (${palabra.length} letras)`;  // espacio duro: "(5 letras)" no se corta
  }

  /**
   * Ubica definiciones con la letra más grande que entre (de LETRA_MAX a LETRA_MIN).
   * secciones: [[titulo_o_null, [[numero, texto], ...]], ...]
   * final: [titulo, texto] opcional, que va abajo ocupando todo el ancho (palabra escondida).
   */
  function maquetarTexto(secciones, x0, x1, yIni, yFin, final = null, columnasPosibles = [1]) {
    function medir(tam, ncols) {
      const sep = 12.0;
      const anchoCol = (x1 - x0 - sep * (ncols - 1)) / ncols;
      const sangria = tam * 1.75;
      const altoLinea = tam * 1.28;
      const porLinea = Math.max(4, Math.trunc((anchoCol - sangria) / (tam * ANCHO_CARACTER)));
      const bloques = [];  // [alto, tipo, datos]
      let demasiadoAncho = false;
      for (const [titulo, items] of secciones) {
        if (titulo) bloques.push([tam * 1.9, 'titulo', titulo]);
        for (const [n, t] of items) {
          const lineas = envolver(t, porLinea, false);
          // una palabra sola más ancha que la columna se saldría del margen
          if (String(t).split(/\s+/).some(p => anchoTexto(p, tam) > anchoCol - sangria)) demasiadoAncho = true;
          bloques.push([lineas.length * altoLinea + tam * 0.55, 'item', [n, lineas]]);
        }
      }
      // repartir en columnas, en orden, equilibrando la altura (un título nunca queda al pie)
      const cols = [];
      let resto = bloques;
      for (let k = ncols; k > 1; k--) {
        const objetivo = sumar(resto.map(b => b[0])) / k;
        let acum = 0, corte = resto.length;
        for (let i = 0; i < resto.length; i++) {
          if (acum + resto[i][0] / 2 > objetivo && i > 0) { corte = i; break; }
          acum += resto[i][0];
        }
        while (corte > 1 && resto[corte - 1][1] === 'titulo') corte--;
        cols.push(resto.slice(0, corte));
        resto = resto.slice(corte);
      }
      cols.push(resto);
      const altoCols = cols.length ? Math.max(...cols.map(col => sumar(col.map(b => b[0])))) : 0;
      const bloqueFinal = final ? envolver(final[1], Math.trunc((x1 - x0) / (tam * ANCHO_CARACTER))) : [];
      const total = altoCols + (final ? tam * 3.6 + bloqueFinal.length * altoLinea : 0);
      return [yIni + tam * 1.6 + total <= yFin && !demasiadoAncho,
        { tam, cols, anchoCol, sep, sangria, altoLinea, bloqueFinal }];
    }

    let mejor = null;
    for (const ncols of columnasPosibles) {
      let tam = LETRA_MAX, d;
      for (;;) {
        let entra;
        [entra, d] = medir(tam, ncols);
        if (entra || tam <= LETRA_MIN) break;
        tam -= 0.2;
      }
      if (mejor === null || d.tam > mejor.tam + 0.01) mejor = d;
    }
    const { tam, altoLinea, sangria } = mejor;

    const c = [];
    const yTop = yIni + tam * 1.6;
    let yMax = yTop;
    mejor.cols.forEach((col, k) => {
      const xc = x0 + k * (mejor.anchoCol + mejor.sep);
      let y = yTop;
      for (const [alto, tipo, datos] of col) {
        if (tipo === 'titulo') {
          y += tam * 0.25;
          c.push(texto(xc, y, datos, tam));
          c.push(`<line x1="${f2(xc)}" y1="${f2(y + tam * 0.3)}" x2="${f2(xc + mejor.anchoCol)}" ` +
            `y2="${f2(y + tam * 0.3)}" stroke="${NEGRO}" stroke-width="0.8"/>`);
          y += alto - tam * 0.25;
          continue;
        }
        const [n, lineas] = datos;
        c.push(texto(xc, y, n, tam));
        for (const l of lineas) { c.push(texto(xc + sangria, y, l, tam)); y += altoLinea; }
        y += tam * 0.55;
      }
      yMax = Math.max(yMax, y);
    });

    if (final) {
      let y = yMax + tam * 0.4;
      c.push(`<line x1="${num(x0)}" y1="${f2(y)}" x2="${num(x1)}" y2="${f2(y)}" stroke="${NEGRO}" stroke-width="1.2"/>`);
      y += tam * 1.8;
      const t = tam * 0.42;
      c.push(`<polygon points="${f2(x0)},${f2(y - tam * 0.8)} ${f2(x0 + 2 * t)},${f2(y - tam * 0.8)} ` +
        `${f2(x0 + t)},${f2(y - tam * 0.05)}" fill="${NEGRO}"/>`);
      c.push(texto(x0 + tam * 1.3, y, final[0], tam));
      y += tam * 1.4;
      for (const l of mejor.bloqueFinal) { c.push(texto(x0, y, l, tam)); y += altoLinea; }
    }
    return c.join('\n');
  }

  // ============================================================ Páginas
  /** numerados: [[número de juego, juego], ...]. tomo: [número, total] o null. */
  function paginaPortada(titulo, subtitulo, numerados, tomo = null) {
    const juegos = numerados.map(x => x[1]);
    const cx = ANCHO / 2;
    const c = [`<rect x="12" y="12" width="${num(ANCHO - 24)}" height="${num(ALTO - 24)}" fill="none" ` +
      `stroke="${NEGRO}" stroke-width="3"/>`];
    // en apaisado la hoja es baja: el título arranca más arriba para que "TOMO X DE Y"
    // no quede pegado a los renglones de abajo
    let y = ALTO * (apaisado() ? 0.22 : 0.32);
    const lineasTitulo = envolver(titulo, 14);
    for (const l of (lineasTitulo.length ? lineasTitulo : [''])) { c.push(texto(cx, y, l, 20, 'middle')); y += 24; }
    if (subtitulo) {
      for (const l of envolver(subtitulo, 26)) { c.push(texto(cx, y + 6, l, 11, 'middle')); y += 14; }
    }
    if (tomo) {
      y += 18;
      c.push(texto(cx, y, `TOMO ${tomo[0]} DE ${tomo[1]}`, 14, 'middle'));
    }
    const nombres = { escondida: 'palabra escondida', crucigrama: 'crucigramas', rosco: 'roscos' };
    const tipos = Object.keys(nombres).filter(t => juegos.some(j => j.tipo === t)).map(t => nombres[t]);
    const detalle = tipos.length === 1 ? tipos[0] : tipos.slice(0, -1).join(', ') + ' y ' + tipos[tipos.length - 1];
    const lineas = [`${juegos.length} juegos`, detalle[0].toUpperCase() + detalle.slice(1)];
    if (tomo) lineas.push(`Juegos ${numerados[0][0]} al ${numerados[numerados.length - 1][0]}`);
    lineas.forEach((l, k) => c.push(texto(cx, ALTO - 30 - 12 * (lineas.length - 1 - k), l, 9, 'middle', 'normal')));
    return svgPagina(c.join('\n'));
  }

  // ------------------------------------------------------------ Índice y números de página
  const FILA_INDICE = 12.0;   // mm de alto de cada renglón del índice
  const LETRA_INDICE = 8.0;   // mm (~23 pt)
  const NOMBRE_CORTO = { escondida: 'Palabra escondida', crucigrama: 'Crucigrama', rosco: 'Rosco' };

  /** [renglones por columna, columnas] que entran en una página de índice. */
  function capacidadIndice() {
    const yPrimera = MARGEN_SUP + ALTO_ENCABEZADO + 16;
    return [Math.floor((ALTO - MARGEN_INF - yPrimera) / FILA_INDICE), apaisado() ? 2 : 1];
  }

  /** entradas: [[número de juego, tipo, página del juego, página de la solución], ...] */
  function paginaIndice(entradas, esDerecha, k, total, tomo = null) {
    const [x0, x1] = margenes(esDerecha);
    const subt = total > 1 ? `(${k + 1} de ${total})` : (tomo ? `TOMO ${tomo[0]}` : '');
    const [cab, yIni] = encabezado(null, x0, x1, subt, 'ÍNDICE');
    const [filas, ncols] = capacidadIndice();
    const sep = 14.0;
    const w = (x1 - x0 - sep * (ncols - 1)) / ncols;
    const c = [cab];
    for (let col = 0; col < ncols; col++) {
      const bloque = entradas.slice(col * filas, (col + 1) * filas);
      if (!bloque.length) break;
      const xc = x0 + col * (w + sep);
      const yH = yIni + 11;
      // en apaisado la columna es angosta: "Escondida" en vez de "Palabra escondida"
      // "Tipo" a 24 mm como mínimo: si no, en apaisado se pega a "Juego" y se lee "JuegoTipo"
      const xTipo = xc + Math.max(0.15 * w, 24.0), xPag = xc + (ncols === 1 ? 0.70 : 0.74) * w;
      // en la columna angosta los encabezados van un poco más chicos para que no se toquen
      const tamCab = ncols === 1 ? 6.5 : 6.0;
      c.push(texto(xc, yH, 'Juego', tamCab));
      c.push(texto(xTipo, yH, 'Tipo', tamCab));
      c.push(texto(xPag, yH, 'Página', tamCab, 'end'));
      c.push(texto(xc + w, yH, 'Solución', tamCab, 'end'));
      c.push(`<line x1="${f2(xc)}" y1="${f2(yH + 3)}" x2="${f2(xc + w)}" y2="${f2(yH + 3)}" stroke="${NEGRO}" stroke-width="1.0"/>`);
      bloque.forEach(([n, tipo, pag, sol], i) => {
        const base = yH + 3 + (i + 1) * FILA_INDICE;
        const nombre = ncols === 1 ? NOMBRE_CORTO[tipo] : NOMBRE_CORTO[tipo].replace('Palabra escondida', 'Escondida');
        c.push(texto(xc, base - 3.2, n, LETRA_INDICE));
        c.push(texto(xTipo, base - 3.2, nombre, LETRA_INDICE, 'start', 'normal'));
        c.push(texto(xPag, base - 3.2, pag, LETRA_INDICE, 'end'));
        c.push(texto(xc + w, base - 3.2, sol, LETRA_INDICE, 'end'));
        // renglón separador: ayuda a seguir la fila con la vista
        c.push(`<line x1="${f2(xc)}" y1="${f2(base)}" x2="${f2(xc + w)}" y2="${f2(base)}" stroke="${NEGRO}" stroke-width="0.35"/>`);
      });
    }
    return svgPagina(c.join('\n'));
  }

  /** Agrega el número de página abajo, en la esquina exterior (donde se ve al hojear). */
  function conNumeroDePagina(svg, n) {
    const derecha = n % 2 === 1;
    const x = derecha ? ANCHO - MARGEN_EXTERNO : MARGEN_EXTERNO;
    const marca = texto(x, ALTO - 6.5, n, 8.5, derecha ? 'end' : 'start');
    const i = svg.lastIndexOf('</svg>');
    return svg.slice(0, i) + marca + '\n' + svg.slice(i);
  }

  const TEXTOS_INSTRUCCIONES = {
    general: 'En la página de la izquierda están las definiciones. ' +
      'En la página de la derecha está la grilla. Escribí una letra en cada casilla.',
    escondida: 'PALABRA ESCONDIDA: cada número de la grilla es una palabra horizontal. ' +
      'La columna con el borde más grueso, marcada con un triángulo negro, ' +
      'esconde una palabra que se lee de arriba hacia abajo.',
    crucigrama: 'CRUCIGRAMA: las palabras se cruzan. El número de cada definición está en la ' +
      'casilla donde empieza la palabra. Las horizontales se escriben de izquierda a ' +
      'derecha y las verticales de arriba hacia abajo.',
    rosco: 'ROSCO: hay una palabra por cada letra del abecedario. "Empieza con" quiere decir ' +
      'que la palabra arranca con esa letra; "Contiene", que la tiene en algún lugar. ' +
      'Cada rosco ocupa varias hojas.',
    indice: 'En la página siguiente está el ÍNDICE, que dice en qué página está cada juego ' +
      'y su solución. El número de cada página está abajo, en la esquina.',
    final: 'Las soluciones están al final del cuaderno.',
  };

  function paginaInstrucciones(juegos, esDerecha) {
    const [x0, x1] = margenes(esDerecha);
    const tipos = new Set(juegos.map(j => j.tipo));
    const parrafos = [TEXTOS_INSTRUCCIONES.general];
    for (const t of TIPOS) if (tipos.has(t)) parrafos.push(TEXTOS_INSTRUCCIONES[t]);
    parrafos.push(TEXTOS_INSTRUCCIONES.indice);
    parrafos.push(TEXTOS_INSTRUCCIONES.final);

    const yIni = MARGEN_SUP + 20;
    let f = 9.0, bloques;
    for (;;) {
      const porLinea = Math.trunc((x1 - x0) / (f * ANCHO_CARACTER));
      bloques = parrafos.map(p => envolver(p, porLinea));
      const alto = bloques.reduce((s, b) => s + b.length * f * 1.3 + f * 0.8, 0);
      if (yIni + 20 + alto <= ALTO - MARGEN_INF || f <= LETRA_MIN) break;
      f -= 0.2;
    }
    const c = [texto(x0, yIni, 'Cómo se juega', 13)];
    let y = yIni + 20;
    for (const b of bloques) {
      for (const l of b) { c.push(texto(x0, y, l, f)); y += f * 1.3; }
      y += f * 0.8;
    }
    return svgPagina(c.join('\n'));
  }

  function subtituloJuego(juego, parte) {
    if (juego.tipo === 'rosco' && juego.partes.length > 1) return `ROSCO (${parte + 1} de ${juego.partes.length})`;
    return nombreTipo(juego);
  }

  function pistaRosco(it) {
    const modo = it.modo === 'empieza' ? 'Empieza con' : 'Contiene la';
    return `${modo} ${it.letra}. ` + conLetras(it.definicion, it.palabra);
  }

  function paginaDefiniciones(juego, n, esDerecha, parte = 0) {
    const [x0, x1] = margenes(esDerecha);
    const [cab, yIni] = encabezado(n, x0, x1, subtituloJuego(juego, parte));
    const yFin = ALTO - MARGEN_INF;
    const columnas = apaisado() ? [1, 2] : [1];
    let cuerpo;
    if (juego.tipo === 'rosco') {
      const items = juego.partes[parte].map(i => [juego.items[i].letra, pistaRosco(juego.items[i])]);
      cuerpo = maquetarTexto([[null, items]], x0, x1, yIni, yFin, null, columnas);
    } else if (juego.tipo === 'crucigrama') {
      const secciones = [
        ['HORIZONTALES', juego.horizontales.map(p => [`${p.numero}.`, conLetras(p.definicion, p.palabra)])],
        ['VERTICALES', juego.verticales.map(p => [`${p.numero}.`, conLetras(p.definicion, p.palabra)])],
      ];
      cuerpo = maquetarTexto(secciones, x0, x1, yIni, yFin, null, columnas);
    } else {
      const items = juego.filas.map((f, i) => [`${i + 1}.`, conLetras(f.definicion, f.palabra)]);
      const principal = juego.principal;
      const finalTxt = juego.definicion_principal
        ? conLetras(juego.definicion_principal, principal) : `(${principal.length} letras)`;
      cuerpo = maquetarTexto([[null, items]], x0, x1, yIni, yFin, ['Palabra escondida:', finalTxt], columnas);
    }
    return svgPagina(cab + '\n' + cuerpo);
  }

  function paginaGrilla(juego, n, esDerecha, parte = 0) {
    const [x0, x1] = margenes(esDerecha);
    const [cab, yIni] = encabezado(n, x0, x1, subtituloJuego(juego, parte));
    const y0 = yIni + SEPARACION_GRILLA;
    const extra = juego.tipo === 'rosco' ? { parte: juego.partes[parte] } : {};
    return svgPagina(cab + '\n' + grilla(juego, x0, y0, x1 - x0, ALTO - MARGEN_INF - y0, extra));
  }

  function tituloSolucion(n, juego) {
    if (juego.tipo === 'crucigrama' || juego.tipo === 'rosco') return `Juego ${n}:  ${juego.tipo}`;
    return `Juego ${n}:  ${juego.principal}`;
  }

  function paginaSolucionRosco(n, juego, esDerecha) {
    const [x0, x1] = margenes(esDerecha);
    const [cab, yIni] = encabezado(n, x0, x1, `JUEGO ${n} · ROSCO`, 'SOLUCIONES');
    const items = juego.items.map(it => [it.letra, it.palabra]);
    const cuerpo = maquetarTexto([[null, items]], x0, x1, yIni, ALTO - MARGEN_INF, null, apaisado() ? [2, 3] : [2]);
    return svgPagina(cab + '\n' + cuerpo);
  }

  function paginaSoluciones(juegosConNumero, esDerecha) {
    const [x0, x1] = margenes(esDerecha);
    const c = [texto(x0, MARGEN_SUP + 11, 'SOLUCIONES', 13),
      `<line x1="${num(x0)}" y1="${num(MARGEN_SUP + 16)}" x2="${num(x1)}" y2="${num(MARGEN_SUP + 16)}" stroke="${NEGRO}" stroke-width="1.6"/>`];
    const top = MARGEN_SUP + 22;
    if (juegosConNumero.length === 1) {  // una sola solución (crucigrama): ocupa toda la página
      const [n, juego] = juegosConNumero[0];
      c.push(texto(x0, top + 10, tituloSolucion(n, juego), 8.5));
      c.push(grilla(juego, x0, top + 16, x1 - x0, ALTO - MARGEN_INF - top - 16, { solucion: true }));
      return svgPagina(c.join('\n'));
    }
    if (apaisado()) {  // dos soluciones una al lado de la otra
      const anchoB = (x1 - x0 - 10) / 2, altoB = ALTO - MARGEN_INF - top;
      juegosConNumero.forEach(([n, juego], k) => {
        const xb = x0 + k * (anchoB + 10);
        c.push(texto(xb, top + 10, tituloSolucion(n, juego), 8.5));
        c.push(grilla(juego, xb, top + 14, anchoB, altoB - 14, { solucion: true, celdaMax: 16 }));
      });
    } else {
      const altoBloque = (ALTO - MARGEN_INF - top) / 2;
      juegosConNumero.forEach(([n, juego], k) => {
        const y = top + k * altoBloque;
        c.push(texto(x0, y + 10, tituloSolucion(n, juego), 8.5));
        c.push(grilla(juego, x0, y + 14, x1 - x0, altoBloque - 20, { solucion: true, celdaMax: 16 }));
      });
    }
    return svgPagina(c.join('\n'));
  }

  const paginaBlanca = () => svgPagina('');

  // ============================================================ Cuaderno
  /**
   * [{nombre, svg}, ...]. numerados: [[número de juego, juego], ...] (en un tomo, los números siguen
   * la numeración de todo el cuaderno). Orden de las páginas:
   *   1 portada (derecha) · 2 cómo se juega · 3.. índice · (blanco si hace falta) ·
   *   juegos: definiciones en página PAR (izquierda) y grilla en IMPAR (derecha) · soluciones.
   * Todas las páginas llevan número, salvo la portada y las que quedan en blanco.
   */
  function armarCuaderno(numerados, titulo, subtitulo, tomo = null) {
    const tres = n => String(n).padStart(3, '0');
    const dos = n => String(n).padStart(2, '0');
    // 1) Ubicar cada página (sin dibujar todavía): el índice necesita saber los números.
    const plan = [['portada', null], ['instrucciones', null]];
    const [filas, ncols] = capacidadIndice();
    const porPagina = filas * ncols;
    const nIndice = Math.max(1, Math.ceil(numerados.length / porPagina));
    for (let k = 0; k < nIndice; k++) plan.push([`indice${k + 1}`, ['indice', k]]);
    if ((plan.length + 1) % 2 === 1) plan.push(['blanco', null]);  // el primer juego empieza en página par
    const pagJuego = new Map(), pagSolucion = new Map();
    for (const [n, j] of numerados) {
      pagJuego.set(n, plan.length + 1);
      // el rosco ocupa varias hojas dobles (una por parte); los demás juegos, una
      const partes = j.partes ? j.partes.length : 1;
      for (let p = 0; p < partes; p++) {
        const sufijo = j.tipo === 'rosco' ? `_parte${p + 1}` : '';
        plan.push([`juego${tres(n)}${sufijo}_definiciones`, ['definiciones', n, j, p]]);
        plan.push([`juego${tres(n)}${sufijo}_grilla`, ['grilla', n, j, p]]);
      }
    }
    // Soluciones: palabra escondida de a 2 por página; cada crucigrama y cada rosco en su propia página
    const escondidas = numerados.filter(x => x[1].tipo === 'escondida');
    const grupos = [];
    for (let k = 0; k < escondidas.length; k += 2) grupos.push(escondidas.slice(k, k + 2));
    numerados.filter(x => x[1].tipo === 'crucigrama').forEach(x => grupos.push([x]));
    numerados.filter(x => x[1].tipo === 'rosco').forEach(x => grupos.push([x]));
    grupos.forEach((grupo, k) => {
      for (const [n] of grupo) pagSolucion.set(n, plan.length + 1);
      plan.push([`soluciones${dos(k + 1)}`, ['soluciones', grupo]]);
    });
    if (plan.length % 2) plan.push(['blanco_final', null]);

    // 2) Dibujar
    const entradas = numerados.map(([n, j]) => [n, j.tipo, pagJuego.get(n), pagSolucion.get(n)]);
    return plan.map(([nombre, que], i) => {
      const n = i + 1;
      const derecha = n % 2 === 1;
      let svg;
      if (nombre === 'portada') svg = paginaPortada(titulo, subtitulo, numerados, tomo);
      else if (nombre === 'instrucciones') svg = paginaInstrucciones(numerados.map(x => x[1]), derecha);
      else if (que === null) svg = paginaBlanca();
      else if (que[0] === 'indice') {
        const k = que[1];
        svg = paginaIndice(entradas.slice(k * porPagina, (k + 1) * porPagina), derecha, k, nIndice, tomo);
      } else if (que[0] === 'definiciones') svg = paginaDefiniciones(que[2], que[1], derecha, que[3]);
      else if (que[0] === 'grilla') svg = paginaGrilla(que[2], que[1], derecha, que[3]);
      else {
        const grupo = que[1];
        svg = grupo[0][1].tipo === 'rosco' ? paginaSolucionRosco(grupo[0][0], grupo[0][1], derecha)
          : paginaSoluciones(grupo, derecha);
      }
      if (que !== null || nombre === 'instrucciones') svg = conNumeroDePagina(svg, n);
      return { nombre, svg };
    });
  }

  /** Reparte los juegos en `cantidad` tomos parejos; la numeración de los juegos sigue de un tomo al otro. */
  function repartirEnTomos(juegos, cantidad) {
    const numerados = juegos.map((j, i) => [i + 1, j]);
    const nTomos = Math.max(1, Math.min(cantidad || 1, juegos.length));
    const base = Math.floor(numerados.length / nTomos), extra = numerados.length % nTomos;
    const tomos = [];
    let i = 0;
    for (let t = 0; t < nTomos; t++) {
      const cant = base + (t < extra ? 1 : 0);
      tomos.push(numerados.slice(i, i + cant));
      i += cant;
    }
    return tomos;
  }

  /**
   * Todo junto, como `python generar.py`:
   *   opciones -> { juegos, tomos: [{numero, total, desde, hasta, paginas}], semilla, ancho, alto, avisos }
   * Sin tomos hay un solo elemento en `tomos` (con numero = null).
   * opciones: las de OPCIONES_POR_DEFECTO. textoDiccionario: el contenido de palabras.txt.
   */
  async function generarCuaderno(textoDiccionario, opciones, alAvanzar) {
    const a = Object.assign({}, OPCIONES_POR_DEFECTO, opciones);
    configurarOrientacion(a.orientacion);
    const semilla = a.semilla ? Number(a.semilla) : semillaAlAzar();
    const rng = crearAzar(semilla);
    const { dicc, avisos } = cargarDiccionario(textoDiccionario);
    const principales = String(a.principales || '').split(',').map(x => x.trim()).filter(Boolean);
    const cantidad = principales.length && a.tipo === 'escondida' ? principales.length : a.juegos;
    const juegos = await generarJuegos(dicc, listaDeTipos(a.tipo, cantidad), rng, a,
      principales.length ? principales : null, alAvanzar, avisos);
    if (!juegos.length) throw new Error('No se pudo generar ningún juego.');
    const partes = repartirEnTomos(juegos, a.tomos);
    const tomos = partes.map((parte, i) => {
      const tomo = partes.length > 1 ? [i + 1, partes.length] : null;
      return {
        numero: tomo ? i + 1 : null, total: partes.length,
        desde: parte[0][0], hasta: parte[parte.length - 1][0],
        paginas: armarCuaderno(parte, a.titulo, a.subtitulo, tomo),
      };
    });
    return { juegos, tomos, semilla, ancho: ANCHO, alto: ALTO, avisos };
  }

  /** Un solo juego para jugar en pantalla (medidas de A4 vertical, casillas de 17 mm como mínimo). */
  async function generarUnJuego(textoDiccionario, tipo, semilla, usadas = new Set()) {
    configurarOrientacion('vertical');
    const rng = crearAzar(semilla);
    const { dicc } = cargarDiccionario(textoDiccionario);
    const a = Object.assign({}, OPCIONES_POR_DEFECTO);
    // `usadas` evita repetir palabras de los juegos anteriores de esta sesión
    const indice = new Map();
    for (const w of dicc.keys()) {
      if (w.length < 3) continue;
      for (let p = 0; p < w.length; p++) {
        if (!indice.has(w[p])) indice.set(w[p], []);
        indice.get(w[p]).push([w, p]);
      }
    }
    if (tipo === 'escondida') {
      const opciones = rng.shuffle([...dicc.keys()].filter(w => w.length >= a.min && w.length <= a.max));
      const nuevas = opciones.filter(w => !usadas.has(w));
      for (const principal of nuevas.concat(opciones)) {
        const j = juegoEscondida(principal, dicc, indice, usadas, a.ancho, rng);
        if (j) return j;
      }
      return null;
    }
    if (tipo === 'rosco') return juegoRosco(dicc, usadas, ...tamanoRosco(14.0), rng);
    const [maxCols, maxFilas] = tamanoCrucigrama(a.casilla);
    return juegoCrucigrama(dicc, usadas, maxCols, maxFilas, a.palabras, rng);
  }

  globalThis.Motor = {
    TIPOS, LETRAS_ROSCO, LETRA_MIN, LETRA_MAX, OPCIONES_POR_DEFECTO, TEXTOS_INSTRUCCIONES,
    normalizar, cargarDiccionario, crearAzar, semillaAlAzar, listaDeTipos, palabrasDe,
    generarJuegos, generarCuaderno, generarUnJuego, armarCuaderno, repartirEnTomos, configurarOrientacion,
    pistaRosco, conLetras, envolver,
  };
})();
