/*
 * Arma el cuaderno en PDF dentro del navegador, sin servidor:
 * Motor dibuja cada página en SVG (como generar.py) y svg2pdf.js la pasa a una hoja A4 de jsPDF.
 * Arial se convierte en Helvetica, que es una de las letras que vienen dentro de todo PDF
 * (tiene las mismas medidas que Arial y trae la Ñ y las tildes).
 */
(function () {
  'use strict';
  const M = globalThis.Motor;
  const pausa = () => new Promise(r => setTimeout(r, 0));

  /**
   * opciones: las del formulario (como los argumentos de generar.py).
   * avisar(texto): para mostrar el progreso.
   * Devuelve { doc, nombre, paginas, juegos, semilla, ancho, alto }.
   */
  async function armar(textoDiccionario, opciones, avisar = () => {}) {
    if (!globalThis.jspdf || !globalThis.svg2pdf) throw new Error('no se cargaron las herramientas para el PDF');
    const { jsPDF } = globalThis.jspdf;

    avisar('Eligiendo las palabras…');
    await pausa();
    const r = await M.generarCuaderno(textoDiccionario, opciones, async (n, total) => {
      avisar(`Armando los juegos: ${n} de ${total}…`);
      await pausa();
    });

    const orientacion = r.ancho > r.alto ? 'landscape' : 'portrait';
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: orientacion, compress: true });
    doc.setProperties({ title: opciones.titulo || 'Cuaderno de juegos de palabras', subject: 'Juegos de palabras en letra grande', creator: 'Juegos de palabras en letra grande' });

    const lienzo = document.getElementById('lienzo-pdf');
    for (let i = 0; i < r.paginas.length; i++) {
      avisar(`Armando el PDF: página ${i + 1} de ${r.paginas.length}…`);
      if (i > 0) doc.addPage('a4', orientacion);
      lienzo.innerHTML = r.paginas[i].svg;
      const svg = lienzo.querySelector('svg');
      await globalThis.svg2pdf.svg2pdf(svg, doc, { x: 0, y: 0, width: r.ancho, height: r.alto });
      if (i % 4 === 3) await pausa();
    }
    lienzo.innerHTML = '';

    // controles: tantas páginas como el cuaderno y todas A4 en la orientación pedida
    if (doc.getNumberOfPages() !== r.paginas.length) throw new Error('el PDF no tiene todas las páginas');
    for (let i = 1; i <= doc.getNumberOfPages(); i++) {
      const t = doc.internal.pageSize;
      doc.setPage(i);
      if (Math.abs(t.getWidth() - r.ancho) > 0.5 || Math.abs(t.getHeight() - r.alto) > 0.5) throw new Error('una página no es A4');
    }

    const tipo = String(opciones.tipo || 'mixto').replace(/,/g, '-');
    const nombre = `cuaderno_${r.semilla}_${tipo}_${opciones.orientacion || 'vertical'}.pdf`;
    return Object.assign({ doc, nombre }, r);
  }

  globalThis.Cuaderno = { armar };
})();
