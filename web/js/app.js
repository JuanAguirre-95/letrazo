/*
 * La pantalla: elegir sección, jugar los tres juegos y el formulario del cuaderno.
 * Usa Motor (motor.js) para armar los juegos y Cuaderno (pdf.js) para el PDF.
 */
(function () {
  'use strict';
  const M = globalThis.Motor;
  const $ = id => document.getElementById(id);
  const TEXTO = globalThis.PALABRAS_TXT;

  // ------------------------------------------------------------ Guardado en el navegador
  // Solo comodidades (tamaño de letra, la partida en curso). Si el navegador no deja guardar, se sigue igual.
  const guardado = {
    leer(clave, defecto) {
      try { const v = localStorage.getItem('juegos.' + clave); return v === null ? defecto : JSON.parse(v); } catch (e) { return defecto; }
    },
    escribir(clave, valor) {
      try { localStorage.setItem('juegos.' + clave, JSON.stringify(valor)); } catch (e) { /* sin guardado */ }
    },
  };

  // ------------------------------------------------------------ Tamaño de letra
  const ESCALAS = [1, 1.2, 1.4, 1.65, 1.9];
  let escala = Math.min(ESCALAS.length - 1, Math.max(0, guardado.leer('escala', 0)));
  function aplicarEscala() {
    document.documentElement.style.setProperty('--escala', ESCALAS[escala]);
    $('letra-menos').disabled = escala === 0;
    $('letra-mas').disabled = escala === ESCALAS.length - 1;
    guardado.escribir('escala', escala);
    if (partida) ajustarCelda();
  }
  $('letra-menos').addEventListener('click', () => { if (escala > 0) { escala--; aplicarEscala(); } });
  $('letra-mas').addEventListener('click', () => { if (escala < ESCALAS.length - 1) { escala++; aplicarEscala(); } });

  // ------------------------------------------------------------ Secciones
  function irA(seccion, conFoco) {
    $('jugar').hidden = seccion !== 'jugar';
    $('imprimir').hidden = seccion !== 'imprimir';
    $('ir-jugar').setAttribute('aria-current', seccion === 'jugar' ? 'page' : 'false');
    $('ir-imprimir').setAttribute('aria-current', seccion === 'imprimir' ? 'page' : 'false');
    guardado.escribir('seccion', seccion);
    if (seccion === 'jugar' && partida) ajustarCelda();
    if (conFoco) {
      const titulo = seccion === 'imprimir' ? $('imprimir-titulo')
        : (partida ? $('partida-titulo') : $('jugar-titulo'));
      titulo.setAttribute('tabindex', '-1');
      titulo.focus();
    }
  }
  $('ir-jugar').addEventListener('click', () => irA('jugar', true));
  $('ir-imprimir').addEventListener('click', () => irA('imprimir', true));

  if (typeof TEXTO !== 'string') {
    $('contenido').insertAdjacentHTML('afterbegin',
      '<p class="mensaje" role="alert">No se encontró la lista de palabras (palabras.js). ' +
      'Hay que armar la página con: node web/tools/build.js</p>');
    return;
  }

  // ============================================================ JUGAR
  const NOMBRES = { crucigrama: 'Crucigrama', escondida: 'Palabra escondida', rosco: 'Rosco' };
  const AYUDAS = {
    crucigrama: 'Las palabras se cruzan. El número de cada definición está en la casilla donde empieza la palabra. ' +
      'Las horizontales van de izquierda a derecha y las verticales de arriba hacia abajo. ' +
      'Si tocás dos veces la misma casilla, cambiás entre horizontal y vertical.',
    escondida: 'Cada fila es una palabra. La columna con el borde más grueso, marcada con un triángulo negro, ' +
      'esconde otra palabra que se lee de arriba hacia abajo.',
    rosco: 'Hay una palabra por cada letra del abecedario. "Empieza con" quiere decir que la palabra arranca con esa letra; ' +
      '"Contiene", que la tiene en algún lugar.',
  };

  /**
   * partida = {
   *   tipo, juego (el del motor), cols, filas,
   *   celdas: Map(clave -> {f, c, letra, palabras: [ids]}),
   *   palabras: [{id, nombre, corto, pista, celdas: [claves], seccion}],
   *   decorado: [{clase, f, c, ancho, alto, texto}],
   *   escritas: {clave: letra}, ayudadas: [claves], mal: [claves], resuelta,
   * }
   */
  let partida = null;
  let palabraActual = null;  // id
  let celdaActual = null;    // clave

  const k = (f, c) => f + ',' + c;

  function armarPartida(tipo, juego) {
    const p = { tipo, juego, celdas: new Map(), palabras: [], decorado: [], escritas: {}, ayudadas: [], mal: [], resuelta: false };
    const agregarPalabra = (id, nombre, corto, pista, posiciones, letras, seccion) => {
      const claves = posiciones.map(([f, c], i) => {
        const kk = k(f, c);
        if (!p.celdas.has(kk)) p.celdas.set(kk, { f, c, letra: letras[i], palabras: [] });
        p.celdas.get(kk).palabras.push(id);
        return kk;
      });
      p.palabras.push({ id, nombre, corto, pista, celdas: claves, seccion });
    };

    if (tipo === 'crucigrama') {
      p.cols = juego.columnas_grilla; p.filas = juego.filas_grilla;
      for (const [lista, dir, nombre] of [[juego.horizontales, 'H', 'horizontal'], [juego.verticales, 'V', 'vertical']]) {
        for (const q of lista) {
          const pos = [...q.palabra].map((_, i) => dir === 'H' ? [q.fila, q.columna + i] : [q.fila + i, q.columna]);
          agregarPalabra(dir + q.numero, `${q.numero} ${nombre}`, `${q.numero}.`, M.conLetras(q.definicion, q.palabra),
            pos, q.palabra, nombre === 'horizontal' ? 'Horizontales' : 'Verticales');
        }
      }
      for (const [f, c, n] of juego.numeros) p.celdas.get(k(f, c)).numero = n;
    } else if (tipo === 'escondida') {
      const izq = Math.min(...juego.filas.map(f => -f.posicion));
      const ncols = Math.max(...juego.filas.map(f => f.palabra.length - 1 - f.posicion)) - izq + 1;
      const colP = -izq + 1;                  // +1: la primera columna es para los números de fila
      p.cols = ncols + 1; p.filas = juego.filas.length + 1;  // +1: la primera fila es para el triángulo
      juego.filas.forEach((fila, i) => {
        const c0 = -fila.posicion - izq + 1;
        const pos = [...fila.palabra].map((_, j) => [i + 1, c0 + j]);
        agregarPalabra('F' + (i + 1), `Fila ${i + 1}`, `${i + 1}.`, M.conLetras(fila.definicion, fila.palabra), pos, fila.palabra, null);
        p.decorado.push({ clase: 'rotulo', f: i + 1, c: c0 - 1, texto: String(i + 1) });
      });
      const pista = juego.definicion_principal ? M.conLetras(juego.definicion_principal, juego.principal)
        : `(${juego.principal.length} letras)`;
      agregarPalabra('E', 'Palabra escondida', '▼', pista,
        juego.filas.map((_, i) => [i + 1, colP]), juego.principal, 'Palabra escondida (la columna remarcada)');
      p.decorado.push({ clase: 'flecha', f: 0, c: colP });
      p.decorado.push({ clase: 'marco-escondida', f: 1, c: colP, alto: juego.filas.length });
    } else {
      const largo = Math.max(...juego.items.map(it => it.palabra.length));
      p.cols = largo + 1; p.filas = juego.items.length;
      juego.items.forEach((it, i) => {
        const pos = [...it.palabra].map((_, j) => [i, j + 1]);
        agregarPalabra('L' + it.letra, `Letra ${it.letra}`, it.letra, M.pistaRosco(it), pos, it.palabra, null);
        p.decorado.push({ clase: 'circulo', f: i, c: 0, texto: it.letra });
      });
    }
    return p;
  }

  const palabra = id => partida.palabras.find(w => w.id === id);
  const input = kk => document.querySelector(`.casilla[data-k="${kk}"] input`);

  // ------------------------------------------------------------ Dibujar
  function dibujarTablero() {
    const t = $('tablero');
    t.innerHTML = '';
    t.className = 'tablero ' + partida.tipo;
    t.style.setProperty('--cols', partida.cols);
    t.style.setProperty('--filas', partida.filas);
    t.setAttribute('aria-label', `Grilla del ${NOMBRES[partida.tipo].toLowerCase()}`);

    for (const d of partida.decorado) {
      const el = document.createElement('div');
      el.className = d.clase;
      el.setAttribute('aria-hidden', 'true');
      el.style.gridRow = `${d.f + 1} / span ${d.alto || 1}`;
      el.style.gridColumn = `${d.c + 1}`;
      if (d.texto) el.textContent = d.texto;
      t.appendChild(el);
    }
    // casillas en orden de lectura (así anda bien el tabulador)
    const ordenadas = [...partida.celdas.entries()].sort((a, b) => a[1].f - b[1].f || a[1].c - b[1].c);
    for (const [kk, cel] of ordenadas) {
      const div = document.createElement('div');
      div.className = 'casilla';
      div.dataset.k = kk;
      div.style.gridRow = String(cel.f + 1);
      div.style.gridColumn = String(cel.c + 1);
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.setAttribute('autocomplete', 'off');
      inp.setAttribute('autocorrect', 'off');
      inp.setAttribute('autocapitalize', 'characters');
      inp.setAttribute('spellcheck', 'false');
      inp.setAttribute('enterkeyhint', 'next');
      inp.setAttribute('aria-describedby', 'pista-texto');
      inp.value = partida.escritas[kk] || '';
      div.appendChild(inp);
      if (cel.numero) {
        const n = document.createElement('span');
        n.className = 'numero';
        n.setAttribute('aria-hidden', 'true');
        n.textContent = cel.numero;
        div.appendChild(n);
      }
      t.appendChild(div);
      etiquetar(kk, cel.palabras[0]);
    }
    marcasDeEstado();
    ajustarCelda();
  }

  function dibujarDefiniciones() {
    const cont = $('lista-definiciones');
    cont.innerHTML = '';
    let lista = null, seccionActual;
    for (const w of partida.palabras) {
      if (!lista || w.seccion !== seccionActual) {
        seccionActual = w.seccion;
        if (w.seccion) {
          const h = document.createElement('h4');
          h.textContent = w.seccion;
          cont.appendChild(h);
        }
        lista = document.createElement('ul');
        lista.className = 'lista-pistas';
        cont.appendChild(lista);
      }
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pista' + (w.id === 'E' ? ' escondida-pista' : '');
      b.dataset.id = w.id;
      b.innerHTML = '<span class="pista-num"></span><span class="pista-def"></span>';
      b.querySelector('.pista-num').textContent = w.corto;
      b.querySelector('.pista-def').textContent = w.pista;
      b.setAttribute('aria-label', `${w.nombre}: ${w.pista}`);
      b.addEventListener('click', () => {
        elegirPalabra(w.id);
        const vacia = w.celdas.find(kk => !partida.escritas[kk]) || w.celdas[0];
        irACelda(vacia, w.id);
      });
      li.appendChild(b);
      lista.appendChild(li);
    }
  }

  const pantallaAncha = window.matchMedia('(min-width: 1000px)');

  /**
   * Tamaño de casilla: lo más grande posible sin pasarse del ancho (nada de correr la página de costado)
   * y, si se puede, que la grilla entera entre en el alto de la pantalla debajo de la definición.
   * Por el alto nunca baja de 56 px (dedos y vista); por el ancho, nunca de 44 px.
   */
  function ajustarCelda() {
    const marco = document.querySelector('.tablero-marco');
    if (!marco || !partida || $('jugar').hidden) return;
    const altoPista = $('pista-actual').offsetHeight;
    document.documentElement.style.setProperty('--alto-pista', altoPista + 'px');
    const disponible = marco.clientWidth - 24;
    const maximo = Math.round(76 * ESCALAS[escala]);
    const porAncho = Math.floor(disponible / partida.cols) - 3;
    let celda = Math.min(maximo, porAncho);
    if (partida.tipo !== 'rosco') {   // el rosco es una lista larga: se recorre bajando
      const altoLibre = window.innerHeight - altoPista - 48;
      celda = Math.min(celda, Math.max(56, Math.floor(altoLibre / partida.filas) - 3));
    }
    celda = Math.max(44, celda);
    $('tablero').style.setProperty('--celda', celda + 'px');
    $('aviso-ancho').hidden = (celda + 3) * partida.cols <= disponible + 6;
  }
  let esperaAjuste = null;
  const alCambiarTamano = () => {
    clearTimeout(esperaAjuste);
    esperaAjuste = setTimeout(() => { if (partida) ajustarCelda(); }, 60);
  };
  window.addEventListener('resize', alCambiarTamano);
  window.addEventListener('orientationchange', alCambiarTamano);

  function etiquetar(kk, id) {
    const w = palabra(id);
    const i = w.celdas.indexOf(kk);
    const cel = partida.celdas.get(kk);
    let txt = `${w.nombre}, letra ${i + 1} de ${w.celdas.length}`;
    if (partida.mal.includes(kk)) txt += ', letra equivocada';
    if (partida.ayudadas.includes(kk)) txt += ', puesta por la ayuda';
    if (cel.palabras.length > 1) txt += '. Se cruza con ' + cel.palabras.filter(x => x !== id).map(x => palabra(x).nombre).join(' y ');
    const inp = input(kk);
    if (inp) inp.setAttribute('aria-label', txt);
  }

  function marcasDeEstado() {
    document.querySelectorAll('.casilla').forEach(div => {
      const kk = div.dataset.k;
      div.classList.toggle('mal', partida.mal.includes(kk));
      div.classList.toggle('ayudada', partida.ayudadas.includes(kk));
    });
  }

  // ------------------------------------------------------------ Elegir palabra y casilla
  function elegirPalabra(id) {
    palabraActual = id;
    const w = palabra(id);
    document.querySelectorAll('.casilla.en-palabra').forEach(d => d.classList.remove('en-palabra'));
    for (const kk of w.celdas) {
      const d = document.querySelector(`.casilla[data-k="${kk}"]`);
      if (d) d.classList.add('en-palabra');
      etiquetar(kk, id);
    }
    document.querySelectorAll('.pista').forEach(b => b.setAttribute('aria-current', b.dataset.id === id ? 'true' : 'false'));
    // con la pantalla ancha, la lista de definiciones tiene su propio desplazamiento: mostrar la elegida
    if (pantallaAncha.matches) {
      const b = document.querySelector(`.pista[data-id="${id}"]`);
      const lista = $('definiciones');
      if (b && lista.scrollHeight > lista.clientHeight) {
        const arriba = b.offsetTop - lista.offsetTop, abajo = arriba + b.offsetHeight;
        if (arriba < lista.scrollTop || abajo > lista.scrollTop + lista.clientHeight) lista.scrollTop = arriba - 60;
      }
    }
    $('pista-nombre').textContent = w.nombre + ':';
    $('pista-texto').textContent = w.pista;
  }

  function irACelda(kk, id) {
    const cel = partida.celdas.get(kk);
    if (!cel) return;
    if (id && cel.palabras.includes(id)) {
      if (id !== palabraActual) elegirPalabra(id);
    } else if (!palabraActual || !cel.palabras.includes(palabraActual)) {
      // al llegar a una casilla nueva, seguir en la misma dirección si se puede
      const dirActual = palabraActual ? palabraActual[0] : null;
      elegirPalabra(cel.palabras.find(x => x[0] === dirActual) || cel.palabras[0]);
    }
    celdaActual = kk;
    etiquetar(kk, palabraActual);
    const inp = input(kk);
    if (inp && document.activeElement !== inp) inp.focus({ preventScroll: false });
  }

  function siguienteEnPalabra(paso) {
    const w = palabra(palabraActual);
    const i = w.celdas.indexOf(celdaActual) + paso;
    return i >= 0 && i < w.celdas.length ? w.celdas[i] : null;
  }

  // ------------------------------------------------------------ Escribir
  const soloLetras = texto => M.normalizar(texto).replace(/[^A-ZÑ]/g, '');
  function normalizarLetra(texto) {
    const letras = soloLetras(texto);
    return letras ? letras[letras.length - 1] : '';
  }

  /** Varias letras juntas (autocompletar del celular, pegar): una por casilla, siguiendo la palabra. */
  function escribirVarias(kk, texto) {
    const letras = soloLetras(texto);
    let actual = kk;
    for (let i = 0; i < letras.length && actual; i++) {
      alEscribir(actual, letras[i]);
      if (celdaActual === actual) break;   // era la última casilla de la palabra
      actual = celdaActual;
    }
  }

  function ponerLetra(kk, letra, deAyuda) {
    if (letra) partida.escritas[kk] = letra; else delete partida.escritas[kk];
    partida.mal = partida.mal.filter(x => x !== kk);
    if (deAyuda) { if (!partida.ayudadas.includes(kk)) partida.ayudadas.push(kk); }
    else partida.ayudadas = partida.ayudadas.filter(x => x !== kk);
    const inp = input(kk);
    if (inp) inp.value = letra;
    marcasDeEstado();
    etiquetar(kk, palabraActual && partida.celdas.get(kk).palabras.includes(palabraActual) ? palabraActual : partida.celdas.get(kk).palabras[0]);
    guardarPartida();
  }

  function alEscribir(kk, letra) {
    if (!letra) return;
    ponerLetra(kk, letra, false);
    const sig = siguienteEnPalabra(1);
    if (sig) irACelda(sig);
    revisarFinal();
  }

  function borrar(kk) {
    if (partida.escritas[kk]) { ponerLetra(kk, '', false); return; }
    const ant = siguienteEnPalabra(-1);
    if (ant) { irACelda(ant); ponerLetra(ant, '', false); }
  }

  function moverFlecha(df, dc) {
    const cel = partida.celdas.get(celdaActual);
    for (let n = 1; n <= Math.max(partida.cols, partida.filas); n++) {
      const kk = k(cel.f + df * n, cel.c + dc * n);
      const destino = partida.celdas.get(kk);
      if (!destino) continue;
      const dir = partida.tipo === 'crucigrama' ? (dc ? 'H' : 'V') : null;
      const id = dir ? destino.palabras.find(x => x[0] === dir) : null;
      irACelda(kk, id);
      return;
    }
  }

  const tablero = $('tablero');
  tablero.addEventListener('focusin', e => {
    const div = e.target.closest('.casilla');
    if (div && div.dataset.k !== celdaActual) irACelda(div.dataset.k);
  });
  // tocar dos veces la misma casilla: cambia entre horizontal y vertical (o fila y palabra escondida)
  tablero.addEventListener('pointerdown', e => {
    const div = e.target.closest('.casilla');
    if (!div) return;
    const kk = div.dataset.k;
    const cel = partida.celdas.get(kk);
    if (kk === celdaActual && cel.palabras.length > 1) {
      const otra = cel.palabras.find(x => x !== palabraActual);
      elegirPalabra(otra);
      etiquetar(kk, otra);
      mensaje(`Ahora estás en: ${palabra(otra).nombre}.`);
    }
  });
  tablero.addEventListener('beforeinput', e => {
    const div = e.target.closest('.casilla');
    if (!div) return;
    if (e.inputType === 'deleteContentBackward' || e.inputType === 'deleteContentForward') {
      e.preventDefault();
      borrar(div.dataset.k);
    } else if ((e.inputType === 'insertText' || e.inputType === 'insertFromPaste' || e.inputType === 'insertReplacementText') && e.data) {
      e.preventDefault();
      escribirVarias(div.dataset.k, e.data);
    }
  });
  // por si el teclado del celular no avisa con beforeinput (por ejemplo, con autocompletar)
  tablero.addEventListener('input', e => {
    const div = e.target.closest('.casilla');
    if (!div) return;
    // lo que había antes en la casilla queda primero: se toma solo lo nuevo
    const antes = partida.escritas[div.dataset.k] || '';
    const valor = soloLetras(e.target.value);
    const nuevo = antes && valor.startsWith(antes) && valor.length > 1 ? valor.slice(1) : valor;
    if (nuevo) escribirVarias(div.dataset.k, nuevo);
    else ponerLetra(div.dataset.k, '', false);
  });
  tablero.addEventListener('keydown', e => {
    const div = e.target.closest('.casilla');
    if (!div || e.altKey || e.ctrlKey || e.metaKey) return;
    const kk = div.dataset.k;
    const teclas = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    if (teclas[e.key]) { e.preventDefault(); moverFlecha(...teclas[e.key]); }
    else if (e.key === 'Backspace') { e.preventDefault(); borrar(kk); }
    else if (e.key === 'Delete') { e.preventDefault(); ponerLetra(kk, '', false); }
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const cel = partida.celdas.get(kk);
      if (cel.palabras.length > 1) {
        const otra = cel.palabras.find(x => x !== palabraActual);
        elegirPalabra(otra); etiquetar(kk, otra);
        mensaje(`Ahora estás en: ${palabra(otra).nombre}.`);
      }
    } else if (e.key.length === 1 && /\p{L}/u.test(e.key)) {
      // teclado físico: escribir aunque la casilla ya tenga letra (reemplaza)
      e.preventDefault();
      alEscribir(kk, normalizarLetra(e.key));
    }
  });

  // ------------------------------------------------------------ Ayudas
  function mensaje(txt, festejo) {
    const m = $('mensaje');
    m.textContent = txt;
    m.classList.toggle('festejo', !!festejo);
  }

  /** Si está todo lleno, avisa si quedó bien. Con `soloSiGano`, no dice nada si faltan correcciones. */
  function revisarFinal(soloSiGano) {
    const todas = [...partida.celdas.keys()];
    if (!todas.every(kk => partida.escritas[kk])) return false;
    const mal = todas.filter(kk => partida.escritas[kk] !== partida.celdas.get(kk).letra);
    if (!mal.length) {
      partida.resuelta = true;
      guardarPartida();
      mensaje(partida.ayudadas.length
        ? `¡Muy bien! Completaste el juego (con ${partida.ayudadas.length} ${partida.ayudadas.length === 1 ? 'letra' : 'letras'} de ayuda).`
        : '¡Felicitaciones! Completaste el juego sin ayuda.', true);
      return true;
    }
    if (!soloSiGano) mensaje('Ya llenaste todas las casillas, pero hay letras para corregir. Tocá «Revisar mis letras» para verlas.');
    return false;
  }

  $('revisar').addEventListener('click', () => {
    const escritas = Object.keys(partida.escritas);
    if (!escritas.length) { mensaje('Todavía no escribiste ninguna letra.'); return; }
    partida.mal = escritas.filter(kk => partida.escritas[kk] !== partida.celdas.get(kk).letra);
    marcasDeEstado();
    partida.mal.forEach(kk => etiquetar(kk, partida.celdas.get(kk).palabras[0]));
    guardarPartida();
    const faltan = partida.celdas.size - escritas.length;
    if (!partida.mal.length) {
      mensaje(faltan ? `Todas las letras que pusiste están bien. Faltan ${faltan} ${faltan === 1 ? 'casilla' : 'casillas'}.`
        : '¡Todas las letras están bien!', !faltan);
      if (!faltan) revisarFinal();
    } else {
      const n = partida.mal.length;
      mensaje(`${n === 1 ? 'Hay 1 letra equivocada' : `Hay ${n} letras equivocadas`}: ${n === 1 ? 'tiene' : 'tienen'} el borde cortado y una cruz ✗ en la esquina.`);
    }
  });

  $('mostrar-letra').addEventListener('click', () => {
    const correcta = kk => partida.escritas[kk] === partida.celdas.get(kk).letra;
    let destino = celdaActual && !correcta(celdaActual) ? celdaActual : null;
    if (!destino && palabraActual) destino = palabra(palabraActual).celdas.find(kk => !correcta(kk));
    if (!destino) {
      const w = partida.palabras.find(x => x.celdas.some(kk => !correcta(kk)));
      if (w) { elegirPalabra(w.id); destino = w.celdas.find(kk => !correcta(kk)); }
    }
    if (!destino) { mensaje('No falta ninguna letra.'); return; }
    const letra = partida.celdas.get(destino).letra;
    if (!palabraActual || !partida.celdas.get(destino).palabras.includes(palabraActual)) elegirPalabra(partida.celdas.get(destino).palabras[0]);
    ponerLetra(destino, letra, true);
    celdaActual = destino;
    const w = palabra(palabraActual);
    mensaje(`Te mostré la letra ${letra} (letra ${w.celdas.indexOf(destino) + 1} de ${w.nombre}). Aparece subrayada.`);
    const sig = siguienteEnPalabra(1);
    irACelda(sig && !partida.escritas[sig] ? sig : destino);
    revisarFinal(true);
  });

  $('ver-solucion').addEventListener('click', () => {
    if (!window.confirm('¿Querés ver la solución completa? Se van a llenar todas las casillas.')) return;
    for (const [kk, cel] of partida.celdas) {
      if (partida.escritas[kk] !== cel.letra) ponerLetra(kk, cel.letra, true);
    }
    partida.mal = [];
    partida.resuelta = true;
    marcasDeEstado();
    guardarPartida();
    mensaje('Esta es la solución. Las letras que no tenías aparecen subrayadas. Para jugar otra vez, tocá «Otro juego igual».');
  });

  // ------------------------------------------------------------ Empezar y guardar
  function guardarPartida() {
    if (!partida) return;
    guardado.escribir('partida', {
      tipo: partida.tipo, juego: partida.juego, escritas: partida.escritas,
      ayudadas: partida.ayudadas, mal: partida.mal, resuelta: partida.resuelta,
    });
  }

  function mostrarPartida(p, conFoco) {
    partida = p;
    palabraActual = null; celdaActual = null;
    $('elegir').hidden = true;
    $('partida').hidden = false;
    $('partida-titulo').textContent = NOMBRES[p.tipo];
    $('ayuda-juego').textContent = AYUDAS[p.tipo];
    dibujarDefiniciones();
    dibujarTablero();
    elegirPalabra(p.palabras[0].id);
    celdaActual = p.palabras[0].celdas[0];
    mensaje(Object.keys(p.escritas).length ? 'Seguís con el juego que habías empezado.' : 'Tocá una casilla para empezar. También podés tocar una definición.');
    if (p.resuelta) mensaje('Este juego ya está resuelto. Para jugar otra vez, tocá «Otro juego igual».');
    guardarPartida();
    if (conFoco) $('partida-titulo').focus();
  }

  async function nuevoJuego(tipo) {
    mensaje('Armando el juego…');
    const usadas = new Set(guardado.leer('usadas', []));
    const juego = await M.generarUnJuego(TEXTO, tipo, M.semillaAlAzar(), usadas);
    if (!juego) { mensaje('No se pudo armar el juego. Probá otra vez.'); return; }
    const nuevas = [...usadas, ...M.palabrasDe(juego)];
    guardado.escribir('usadas', nuevas.slice(-500));  // para no repetir palabras enseguida
    mostrarPartida(armarPartida(tipo, juego), true);
  }

  document.querySelectorAll('[data-tipo]').forEach(b => b.addEventListener('click', () => nuevoJuego(b.dataset.tipo)));
  $('juego-nuevo').addEventListener('click', () => nuevoJuego(partida.tipo));
  $('cambiar-juego').addEventListener('click', () => {
    $('partida').hidden = true;
    $('elegir').hidden = false;
    $('jugar-titulo').focus();
  });

  // ============================================================ IMPRIMIR
  const form = $('form-cuaderno');
  const cantidad = $('juegos');
  const tomosCampo = $('tomos');
  const MAX_JUEGOS = 60;   // más que esto puede colgar una tablet; para más, otro cuaderno con otro número
  function actualizarAvisos() {
    const n = parseInt(cantidad.value, 10) || 0;
    const t = parseInt(tomosCampo.value, 10) || 1;
    $('aviso-grande').hidden = n <= 30;
    if (t > 1) {
      const porTomo = Math.max(1, Math.floor(n / t));
      $('explica-tomos').textContent = `Se arman ${Math.min(t, n)} PDF, de unos ${porTomo} juegos cada uno. ` +
        'Cada tomo tiene su tapa, su índice y sus soluciones. La numeración de los juegos sigue de un tomo al otro.';
    } else {
      $('explica-tomos').textContent = '1 = un solo cuaderno. Con más tomos, los juegos se reparten en varios cuadernos más finitos: ' +
        'cada uno es un PDF con su tapa, su índice y sus soluciones.';
    }
  }
  const ajustar = (campo, d, max) => {
    campo.value = Math.min(max, Math.max(1, (parseInt(campo.value, 10) || 0) + d));
    actualizarAvisos();
  };
  $('menos-juegos').addEventListener('click', () => ajustar(cantidad, -1, MAX_JUEGOS));
  $('mas-juegos').addEventListener('click', () => ajustar(cantidad, 1, MAX_JUEGOS));
  $('menos-tomos').addEventListener('click', () => ajustar(tomosCampo, -1, 10));
  $('mas-tomos').addEventListener('click', () => ajustar(tomosCampo, 1, 10));
  cantidad.addEventListener('input', actualizarAvisos);
  tomosCampo.addEventListener('input', actualizarAvisos);

  function leerOpciones() {
    const tipos = [...form.querySelectorAll('input[name="tipo"]:checked')].map(x => x.value);
    const numero = (id, defecto, min, max) => {
      const v = parseFloat($(id).value);
      return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : defecto;
    };
    const semilla = $('semilla').value.replace(/\D/g, '');
    let min = numero('min', 4, 3, 10), max = numero('max', 7, 3, 10);
    if (min > max) [min, max] = [max, min];
    return {
      tipo: tipos.length === 3 ? 'mixto' : tipos.join(','),
      tiposElegidos: tipos.length,
      juegos: Math.round(numero('juegos', 20, 1, MAX_JUEGOS)),
      tomos: Math.round(numero('tomos', 1, 1, 10)),
      orientacion: form.querySelector('input[name="orientacion"]:checked').value,
      titulo: $('titulo').value.trim() || 'Palabras Cruzadas',
      subtitulo: $('subtitulo').value.trim(),
      semilla: semilla ? parseInt(semilla, 10) : null,
      principales: $('principales').value,
      palabras: Math.round(numero('palabras', 10, 4, 16)),
      casilla: numero('casilla', 17, 15, 30),
      ancho: Math.round(numero('ancho', 10, 6, 14)),
      min: Math.round(min), max: Math.round(max),
    };
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const op = leerOpciones();
    const estado = $('estado-pdf');
    if (!op.tiposElegidos) {
      estado.textContent = 'Marcá por lo menos un juego en el paso 1.';
      form.querySelector('input[name="tipo"]').focus();
      return;
    }
    const boton = $('armar-pdf');
    const descargas = $('descargas');
    boton.disabled = true;
    boton.textContent = 'Armando el cuaderno…';
    descargas.hidden = true;
    descargas.innerHTML = '';
    $('vista-previa').hidden = true;
    try {
      const r = await globalThis.Cuaderno.armar(TEXTO, op, txt => { estado.textContent = txt; });
      const paginas = r.archivos.reduce((s, a) => s + a.paginas, 0);
      // Un botón por PDF: tocarlo es lo más seguro para que la tablet deje descargar.
      for (const archivo of r.archivos) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'boton grande principal';
        b.textContent = archivo.tomo.numero
          ? `Descargar el tomo ${archivo.tomo.numero} (juegos ${archivo.tomo.desde} al ${archivo.tomo.hasta}, ${archivo.paginas} páginas)`
          : `Descargar el PDF (${archivo.paginas} páginas)`;
        b.addEventListener('click', () => {
          globalThis.Cuaderno.descargar(archivo);
          estado.textContent = `Se descargó «${archivo.nombre}». Si no lo ves, buscalo en la carpeta de descargas.`;
        });
        descargas.appendChild(b);
      }
      descargas.hidden = false;
      const resumen = r.archivos.length > 1
        ? `Listo: ${r.juegos.length} juegos en ${r.archivos.length} tomos (${paginas} páginas en total). Tocá cada botón para descargar cada tomo.`
        : `Listo: ${r.juegos.length} juegos, ${paginas} páginas.`;
      estado.textContent = `${resumen} Número para repetir este cuaderno: ${r.semilla}.`;
      // con un solo PDF, se intenta descargar solo (si el navegador no lo deja, queda el botón)
      if (r.archivos.length === 1) {
        try { globalThis.Cuaderno.descargar(r.archivos[0]); } catch (err) { /* queda el botón */ }
      }
      mostrarVistaPrevia(r);
      descargas.querySelector('button').focus();
    } catch (err) {
      console.error(err);
      estado.textContent = 'No se pudo armar el PDF: ' + (err && err.message ? err.message : err) + '. Probá otra vez, o con menos juegos.';
    } finally {
      boton.disabled = false;
      boton.textContent = 'Armar el cuaderno en PDF';
    }
  });

  function mostrarVistaPrevia(r) {
    const cont = $('paginas');
    cont.innerHTML = '';
    // Vista previa del primer tomo (con muchos tomos, mostrar todo sería pesado para una tablet)
    const tomo = r.tomos[0];
    $('vista-previa-explica').textContent = (r.tomos.length > 1 ? `Tomo 1 de ${r.tomos.length}. ` : '') +
      'Las páginas de a dos, como el cuaderno abierto.';
    const lista = tomo.paginas;
    // de a dos, como el cuaderno abierto: la portada sola a la derecha, después izquierda + derecha
    const pares = [[null, lista[0]]];
    for (let i = 1; i < lista.length; i += 2) pares.push([lista[i], lista[i + 1] || null]);
    pares.forEach((par, n) => {
      const fig = document.createElement('figure');
      fig.style.margin = '0';
      const doble = document.createElement('div');
      doble.className = 'doble';
      for (const p of par) {
        const lado = document.createElement('div');
        if (p) lado.innerHTML = p.svg; else lado.className = 'vacia';
        doble.appendChild(lado);
      }
      const cap = document.createElement('figcaption');
      cap.className = 'doble-num';
      const desde = n === 0 ? 1 : 2 * n;
      cap.textContent = n === 0 ? 'Página 1 (tapa)' : `Páginas ${desde} y ${desde + 1}`;
      fig.append(doble, cap);
      fig.setAttribute('aria-label', cap.textContent);
      cont.appendChild(fig);
    });
    $('vista-previa').hidden = false;
  }

  // ============================================================ Inicio
  aplicarEscala();
  actualizarAvisos();
  const anterior = guardado.leer('partida', null);
  if (anterior && anterior.juego && NOMBRES[anterior.tipo]) {
    try {
      const p = armarPartida(anterior.tipo, anterior.juego);
      Object.assign(p, { escritas: anterior.escritas || {}, ayudadas: anterior.ayudadas || [], mal: anterior.mal || [], resuelta: !!anterior.resuelta });
      partida = p;
    } catch (e) { partida = null; }
  }
  irA(guardado.leer('seccion', 'jugar') === 'imprimir' ? 'imprimir' : 'jugar', false);
  if (partida) mostrarPartida(partida, false);
})();
