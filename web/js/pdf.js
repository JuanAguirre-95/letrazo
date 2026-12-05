/*
 * Arma el cuaderno en PDF dentro del navegador, sin servidor:
 * Motor dibuja cada página en SVG (las mismas que generar.py) y svg2pdf.js la pasa a una hoja A4
 * de jsPDF como texto y trazos vectoriales (nada se convierte en imagen, se imprime nítido).
 * Arial se convierte en Helvetica, una de las letras que vienen con todo lector de PDF
 * (mismas medidas que Arial, con Ñ y tildes).
 *
 * Con tomos se arma un PDF por tomo, cada uno con su portada, índice y soluciones.
 */
(function () {
  'use strict';
  const M = globalThis.Motor;
  const pausa = () => new Promise(r => setTimeout(r, 0));

  /** Un PDF a partir de las páginas SVG de un tomo. Devuelve un Blob. */
  async function pdfDePaginas(paginas, ancho, alto, titulo, avisar) {
    const { jsPDF } = globalThis.jspdf;
    const orientacion = ancho > alto ? 'landscape' : 'portrait';
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: orientacion, compress: true });
    doc.setProperties({ title: titulo, subject: 'Juegos de palabras en letra grande', creator: 'Letrazo' });
    // Al imprimir: tamaño real (sin achicar) y doble faz volteando por el borde que corresponde.
    // Los lectores que lo respetan ya traen la impresora configurada así.
    doc.viewerPreferences({
      PrintScaling: 'None',
      Duplex: orientacion === 'portrait' ? 'DuplexFlipLongEdge' : 'DuplexFlipShortEdge',
      PickTrayByPDFSize: true,
      DisplayDocTitle: true,
    });

    // En la pantalla, de a dos páginas con la portada sola, como el cuaderno abierto:
    // definiciones (pares) a la izquierda y grilla (impares) a la derecha.
    doc.setDisplayMode('fullpage', 'tworight');

    const lienzo = document.getElementById('lienzo-pdf');
    for (let i = 0; i < paginas.length; i++) {
      avisar(i + 1, paginas.length);
      if (i > 0) doc.addPage('a4', orientacion);
      lienzo.innerHTML = paginas[i].svg;
      await globalThis.svg2pdf.svg2pdf(lienzo.querySelector('svg'), doc, { x: 0, y: 0, width: ancho, height: alto });
      lienzo.innerHTML = '';
      if (i % 3 === 2) await pausa();   // deja respirar al navegador (y a la tablet)
    }

    // controles: tantas páginas como el cuaderno y todas A4 en la orientación pedida
    if (doc.getNumberOfPages() !== paginas.length) throw new Error('el PDF no tiene todas las páginas');
    for (let i = 1; i <= doc.getNumberOfPages(); i++) {
      doc.setPage(i);
      const t = doc.internal.pageSize;
      if (Math.abs(t.getWidth() - ancho) > 0.5 || Math.abs(t.getHeight() - alto) > 0.5) throw new Error('una página no es A4');
    }
    return doc.output('blob');
  }

  /**
   * opciones: las del formulario (como los argumentos de generar.py, con `tomos`).
   * avisar(texto): para mostrar el progreso.
   * Devuelve { archivos: [{nombre, blob, paginas, tomo}], juegos, tomos, semilla, ancho, alto }.
   */
  async function armar(textoDiccionario, opciones, avisar = () => {}) {
    if (!globalThis.jspdf || !globalThis.svg2pdf) throw new Error('no se cargaron las herramientas para el PDF');
    avisar('Eligiendo las palabras…');
    await pausa();
    const r = await M.generarCuaderno(textoDiccionario, opciones, async (n, total) => {
      avisar(`Armando los juegos: ${n} de ${total}…`);
      await pausa();
    });

    const base = `cuaderno_${r.semilla}_${String(opciones.tipo || 'mixto').replace(/,/g, '-')}_${opciones.orientacion || 'vertical'}`;
    const archivos = [];
    for (const tomo of r.tomos) {
      const deTomo = tomo.numero ? `Tomo ${tomo.numero} de ${tomo.total}: ` : '';
      const titulo = (opciones.titulo || 'Cuaderno de juegos de palabras') + (tomo.numero ? ` (tomo ${tomo.numero} de ${tomo.total})` : '');
      const blob = await pdfDePaginas(tomo.paginas, r.ancho, r.alto, titulo,
        (n, total) => avisar(`${deTomo}armando el PDF, página ${n} de ${total}…`));
      archivos.push({ nombre: base + (tomo.numero ? `_tomo${tomo.numero}` : '') + '.pdf', blob, paginas: tomo.paginas.length, tomo });
    }
    return Object.assign({ archivos }, r);
  }

  /**
   * Descarga un PDF. Anda en computadoras y en Safari de iPad/iPhone (iOS 13 o más nuevo):
   * ahí aparece el aviso de descarga y el archivo queda en la app Archivos, desde donde se imprime.
   */
  function descargar(archivo) {
    const url = URL.createObjectURL(archivo.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = archivo.nombre;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }

  globalThis.Cuaderno = { armar, descargar };
})();
