#!/usr/bin/env python3
"""
Generador de cuadernos de juegos de palabras en letra grande (alto contraste).

Dos tipos de juego:
  * PALABRA ESCONDIDA ("escondida"): una palabra se lee en vertical en la columna
    remarcada; hay una palabra horizontal por cada letra de ella.
  * CRUCIGRAMA ("crucigrama"): palabras horizontales y verticales que se cruzan,
    numeradas como un crucigrama clásico (sin cuadros negros de relleno).

En el cuaderno abierto:
  - cara IZQUIERDA: definiciones
  - cara DERECHA:   la grilla para completar
Al final van las soluciones.

Uso rápido:
    python generar.py                                  # 20 juegos mezclados
    python generar.py --tipo crucigrama --juegos 10
    python generar.py --tipo rosco --juegos 5
    python generar.py --tipo escondida --principales mate,abuela,tango
    python generar.py --orientacion apaisado
    python generar.py --semilla 1234                   # repetir el mismo cuaderno

No necesita instalar nada: usa Python y Microsoft Edge (o Chrome) para el PDF.
"""

import argparse
import html
import json
import random
import shutil
import subprocess
import tempfile
import time
import sys
import textwrap
import unicodedata
from pathlib import Path

AQUI = Path(__file__).resolve().parent

# ---------------------------------------------------------------- Página (mm)
ANCHO, ALTO = 210.0, 297.0          # A4 vertical (con --orientacion apaisado se invierte)
MARGEN_INTERNO = 24.0               # lado del lomo (encuadernado)
MARGEN_EXTERNO = 14.0
MARGEN_SUP = 16.0
MARGEN_INF = 16.0
ALTO_ENCABEZADO = 16.0              # "JUEGO n" + línea
SEPARACION_GRILLA = 8.0             # entre el encabezado y la grilla

FUENTE = "Arial, Verdana, Helvetica, sans-serif"
NEGRO = "#000000"
BLANCO = "#FFFFFF"

TRAZO_CELDA = 1.0        # mm  (~2,8 pt) borde de cada casilla
TRAZO_PRINCIPAL = 3.2    # mm  (~9 pt)   marco de la columna de la palabra escondida

LETRA_MAX = 11.0         # mm (~31 pt) tamaño máximo de las definiciones
LETRA_MIN = 6.4          # mm (~18 pt) nunca más chico que esto
ANCHO_CARACTER = 0.52    # ancho medio de un carácter en Arial negrita, en "em"


# ================================================================ Palabras
def normalizar(palabra: str) -> str:
    """Mayúsculas sin tildes, conservando la Ñ."""
    s = palabra.strip().upper().replace("Ñ", "\0")
    s = "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")
    return s.replace("\0", "Ñ")


def cargar_diccionario(ruta: Path) -> dict:
    dicc = {}
    for n, linea in enumerate(ruta.read_text(encoding="utf-8").splitlines(), 1):
        linea = linea.strip()
        if not linea or linea.startswith("#"):
            continue
        if "|" not in linea:
            print(f"  aviso: línea {n} sin '|', se ignora: {linea}", file=sys.stderr)
            continue
        pal, defi = (x.strip() for x in linea.split("|", 1))
        clave = normalizar(pal)
        if not clave.isalpha():
            print(f"  aviso: línea {n}: '{pal}' no es una sola palabra, se ignora", file=sys.stderr)
            continue
        dicc[clave] = defi
    return dicc


# ================================================================ Palabra escondida
def armar_escondida(principal, indice, usadas, ancho_max, rng, intentos=600):
    """Elige una palabra horizontal por cada letra de `principal`.

    Devuelve lista de (palabra, posicion_de_la_letra) o None.
    `indice[letra]` = lista de (palabra, posicion) donde aparece esa letra.
    """
    for estricto in (True, False):          # primero sin repetir palabras de otros juegos
        mejores = []
        for _ in range(intentos):
            filas, en_juego = [], {principal}
            izq = der = 0                    # columnas relativas a la columna principal
            for letra in principal:
                cands = [
                    (w, p) for (w, p) in indice.get(letra, ())
                    if w not in en_juego
                    and not (estricto and w in usadas)
                    and max(der, len(w) - 1 - p) - min(izq, -p) + 1 <= ancho_max
                ]
                if not cands:
                    break
                w, p = rng.choice(cands)
                filas.append((w, p))
                en_juego.add(w)
                izq, der = min(izq, -p), max(der, len(w) - 1 - p)
            else:
                mejores.append((der - izq + 1, filas))
                if len(mejores) >= 40:
                    break
        if mejores:
            # entre las grillas posibles, quedarse con una de las más angostas (casillas más grandes)
            ancho_min = min(a for a, _ in mejores)
            return rng.choice([f for a, f in mejores if a == ancho_min])
    return None


def juego_escondida(principal, dicc, indice, usadas, ancho_max, rng):
    filas = armar_escondida(principal, indice, usadas, ancho_max, rng)
    if filas is None:
        return None
    return {
        "tipo": "escondida",
        "principal": principal,
        "definicion_principal": dicc.get(principal, ""),
        "filas": [{"palabra": w, "posicion": p, "definicion": dicc[w]} for w, p in filas],
    }


# ================================================================ Crucigrama
H, V = "H", "V"


def _intento_crucigrama(pool, max_cols, max_filas, objetivo, rng):
    """Un intento de armado greedy. Devuelve lista de (palabra, fila, col, dir)."""
    grilla, dirs, colocadas, en_juego = {}, {}, [], set()
    primeras = [w for w in pool if 5 <= len(w) <= min(max_cols, 8)]
    if not primeras:
        return []
    w0 = rng.choice(primeras)
    caja = [0, 0, 0, len(w0) - 1]           # fila_min, fila_max, col_min, col_max

    def poner(w, f0, c0, d):
        df, dc = (0, 1) if d == H else (1, 0)
        for i, ch in enumerate(w):
            celda = (f0 + df * i, c0 + dc * i)
            grilla[celda] = ch
            dirs.setdefault(celda, set()).add(d)
        colocadas.append((w, f0, c0, d))
        en_juego.add(w)
        fin_f, fin_c = f0 + df * (len(w) - 1), c0 + dc * (len(w) - 1)
        caja[:] = [min(caja[0], f0), max(caja[1], fin_f), min(caja[2], c0), max(caja[3], fin_c)]

    def cruces_si_entra(w, f0, c0, d):
        df, dc = (0, 1) if d == H else (1, 0)
        n = len(w)
        fin_f, fin_c = f0 + df * (n - 1), c0 + dc * (n - 1)
        if (max(caja[1], fin_f) - min(caja[0], f0) + 1 > max_filas or
                max(caja[3], fin_c) - min(caja[2], c0) + 1 > max_cols):
            return -1
        if (f0 - df, c0 - dc) in grilla or (fin_f + df, fin_c + dc) in grilla:
            return -1
        cruces = 0
        for i, ch in enumerate(w):
            celda = (f0 + df * i, c0 + dc * i)
            if celda in grilla:
                if grilla[celda] != ch or d in dirs[celda]:
                    return -1
                cruces += 1
            else:
                # los vecinos perpendiculares tienen que estar vacíos
                f, c = celda
                if (f + dc, c + df) in grilla or (f - dc, c - df) in grilla:
                    return -1
        if cruces == 0 or cruces == n:
            return -1
        return cruces

    poner(w0, 0, 0, H)
    hubo_avance = True
    while hubo_avance and len(colocadas) < objetivo:
        hubo_avance = False
        rng.shuffle(pool)
        for w in pool:
            if w in en_juego:
                continue
            opciones = []
            for (f, c), ch in list(grilla.items()):
                for i, letra in enumerate(w):
                    if letra != ch:
                        continue
                    for d in (H, V):
                        if d in dirs[(f, c)]:
                            continue
                        f0, c0 = (f, c - i) if d == H else (f - i, c)
                        k = cruces_si_entra(w, f0, c0, d)
                        if k > 0:
                            opciones.append((k, f0, c0, d))
            if opciones:
                mejor = max(k for k, *_ in opciones)
                _, f0, c0, d = rng.choice([o for o in opciones if o[0] == mejor])
                poner(w, f0, c0, d)
                hubo_avance = True
                if len(colocadas) >= objetivo:
                    break
    return colocadas


def armar_crucigrama(dicc, usadas, max_cols, max_filas, objetivo, rng, intentos=60):
    largo_max = min(9, max(max_cols, max_filas))
    todas = [w for w in dicc if 3 <= len(w) <= largo_max]
    mejor, mejor_puntaje = None, None
    for estricto in (True, False):
        pool = [w for w in todas if not (estricto and w in usadas)]
        for _ in range(intentos):
            col = _intento_crucigrama(pool[:], max_cols, max_filas, objetivo, rng)
            if not col:
                continue
            celdas = sum(len(w) for w, *_ in col)
            # más palabras primero; después, más cruces (= menos celdas para las mismas palabras)
            puntaje = (len(col), -celdas + 2 * len(col))
            if mejor is None or puntaje > mejor_puntaje:
                mejor, mejor_puntaje = col, puntaje
            if len(col) >= objetivo and estricto:
                break
        if mejor and len(mejor) >= min(objetivo, 6):
            return mejor
    return mejor if mejor and len(mejor) >= 4 else None


def juego_crucigrama(dicc, usadas, max_cols, max_filas, objetivo, rng):
    colocadas = armar_crucigrama(dicc, usadas, max_cols, max_filas, objetivo, rng)
    if not colocadas:
        return None
    f_min = min(f for _, f, _, _ in colocadas)
    c_min = min(c for _, _, c, _ in colocadas)
    colocadas = [(w, f - f_min, c - c_min, d) for w, f, c, d in colocadas]

    celdas = {}
    for w, f0, c0, d in colocadas:
        df, dc = (0, 1) if d == H else (1, 0)
        for i, ch in enumerate(w):
            celdas[(f0 + df * i, c0 + dc * i)] = ch

    # Numeración clásica: de arriba hacia abajo y de izquierda a derecha
    inicios = sorted({(f, c) for _, f, c, _ in colocadas})
    numero = {celda: n for n, celda in enumerate(inicios, 1)}
    pistas = {H: [], V: []}
    for w, f0, c0, d in colocadas:
        pistas[d].append({"numero": numero[(f0, c0)], "palabra": w, "definicion": dicc[w],
                          "fila": f0, "columna": c0})
    for d in pistas:
        pistas[d].sort(key=lambda p: p["numero"])

    return {
        "tipo": "crucigrama",
        "filas_grilla": max(f for f, _ in celdas) + 1,
        "columnas_grilla": max(c for _, c in celdas) + 1,
        "celdas": [[f, c, ch] for (f, c), ch in sorted(celdas.items())],
        "numeros": [[f, c, n] for (f, c), n in sorted(numero.items())],
        "horizontales": pistas[H],
        "verticales": pistas[V],
    }


# ================================================================ Rosco
LETRAS_ROSCO = "ABCDEFGHIJLMNÑOPQRSTUVXYZ"   # el abecedario sin K ni W
PASO_FILA_ROSCO = 1.15                      # separación entre filas, en casillas


def juego_rosco(dicc, usadas, largo_max, filas_por_parte, rng):
    """Una palabra por letra: preferentemente que EMPIECE con la letra; si no hay, que la CONTENGA."""
    candidatas = [w for w in dicc if 3 <= len(w) <= largo_max]
    items, en_juego = [], set()
    for letra in LETRAS_ROSCO:
        elegido = None
        # Orden de preferencia: que EMPIECE con la letra (aunque se repita de otro juego del cuaderno)
        # antes que "contiene"; y dentro de cada caso, primero palabras no usadas en otros juegos.
        # Con letras raras (X, Ñ...) hay muy pocas que empiecen: ahí se prefiere variar con "contiene"
        # antes que repetir siempre la misma palabra.
        rara = sum(w[0] == letra for w in candidatas) < 3
        orden = ([("empieza", True), ("contiene", True), ("empieza", False), ("contiene", False)] if rara
                 else [("empieza", True), ("empieza", False), ("contiene", True), ("contiene", False)])
        for modo, estricto in orden:
            libres = [w for w in candidatas if w not in en_juego and not (estricto and w in usadas)]
            if rara and not estricto:
                # letra rara y sin palabras nuevas: sortear entre todas las opciones para no repetir siempre
                opciones = ([("empieza", w) for w in libres if w[0] == letra]
                            + [("contiene", w) for w in libres if letra in w[1:]])
            elif modo == "empieza":
                opciones = [(modo, w) for w in libres if w[0] == letra]
            else:
                opciones = [(modo, w) for w in libres if letra in w[1:]]
            if opciones:
                elegido = rng.choice(opciones)
                break
        if not elegido:
            print(f"  aviso: rosco sin palabra para la letra {letra}", file=sys.stderr)
            continue
        modo, w = elegido
        en_juego.add(w)
        items.append({"letra": letra, "modo": modo, "palabra": w, "definicion": dicc[w]})
    if len(items) < 10:
        return None
    # repartir las letras en partes parejas (cada parte = definiciones + grilla en una hoja doble)
    partes_n = -(-len(items) // filas_por_parte)
    base, extra = divmod(len(items), partes_n)
    partes, i = [], 0
    for k in range(partes_n):
        n = base + (1 if k < extra else 0)
        partes.append(list(range(i, i + n)))
        i += n
    return {"tipo": "rosco", "items": items, "partes": partes}


def tamano_rosco(casilla_min):
    """(largo máximo de palabra, filas por parte) según el tamaño de página."""
    ancho = ANCHO - MARGEN_INTERNO - MARGEN_EXTERNO
    alto = ALTO - MARGEN_SUP - ALTO_ENCABEZADO - SEPARACION_GRILLA - MARGEN_INF
    largo_max = min(10, int(ancho / casilla_min - 1.6))
    # además, no más de 9 letras por parte: así las definiciones entran con letra grande
    filas = min(9, int(alto // (casilla_min * PASO_FILA_ROSCO)))
    return largo_max, filas


def palabras_de(juego):
    if juego["tipo"] == "escondida":
        return [juego["principal"]] + [f["palabra"] for f in juego["filas"]]
    if juego["tipo"] == "rosco":
        return [it["palabra"] for it in juego["items"]]
    return [p["palabra"] for p in juego["horizontales"] + juego["verticales"]]


# ================================================================ Generación
def tamano_crucigrama(casilla_min):
    """Cuántas columnas y filas entran en la página con casillas de al menos `casilla_min` mm."""
    ancho = ANCHO - MARGEN_INTERNO - MARGEN_EXTERNO
    alto = ALTO - MARGEN_SUP - ALTO_ENCABEZADO - SEPARACION_GRILLA - MARGEN_INF
    return int(ancho // casilla_min), int(alto // casilla_min)


def generar_juegos(dicc, tipos, rng, a, principales=None):
    indice = {}
    for w in dicc:
        if len(w) < 3:
            continue
        for p, c in enumerate(w):
            indice.setdefault(c, []).append((w, p))

    elegidas = [normalizar(p) for p in (principales or [])]
    aleatorias = [w for w in dicc if a.min <= len(w) <= a.max]
    rng.shuffle(aleatorias)
    max_cols, max_filas = tamano_crucigrama(a.casilla)

    usadas, juegos = set(), []
    reserva = []   # palabras ya usadas en otros juegos: sirven de escondida si se acaban las nuevas
    for tipo in tipos:
        juego = None
        if tipo == "escondida":
            while juego is None and (elegidas or aleatorias or reserva):
                if elegidas:
                    principal = elegidas.pop(0)
                elif aleatorias:
                    principal = aleatorias.pop()
                    if principal in usadas:
                        reserva.append(principal)
                        continue
                else:
                    # en cuadernos muy largos: repetir una palabra de otro juego (nunca otra escondida)
                    principal = reserva.pop()
                    if any(j["tipo"] == "escondida" and j["principal"] == principal for j in juegos):
                        continue
                juego = juego_escondida(principal, dicc, indice, usadas, a.ancho, rng)
                if juego is None:
                    print(f"  aviso: no se pudo armar un juego con '{principal}'", file=sys.stderr)
        elif tipo == "rosco":
            # en el rosco las casillas pueden ser un poco más chicas (cada fila es corta y está separada)
            juego = juego_rosco(dicc, usadas, *tamano_rosco(min(a.casilla, 14.0)), rng)
            if juego is None:
                print("  aviso: no se pudo armar un rosco", file=sys.stderr)
        else:
            juego = juego_crucigrama(dicc, usadas, max_cols, max_filas, a.palabras, rng)
            if juego is None:
                print("  aviso: no se pudo armar un crucigrama", file=sys.stderr)
        if juego:
            usadas.update(palabras_de(juego))
            juegos.append(juego)
    return juegos


# ================================================================ SVG helpers
def esc(t):
    return html.escape(str(t), quote=True)


def svg_pagina(contenido: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{ANCHO}mm" height="{ALTO}mm" '
        f'viewBox="0 0 {ANCHO} {ALTO}">\n'
        f'<rect x="0" y="0" width="{ANCHO}" height="{ALTO}" fill="{BLANCO}"/>\n'
        f'{contenido}\n</svg>\n'
    )


def texto(x, y, t, tam, anchor="start", peso="bold"):
    return (f'<text x="{x:.2f}" y="{y:.2f}" font-family="{FUENTE}" font-size="{tam:.2f}" '
            f'font-weight="{peso}" fill="{NEGRO}" text-anchor="{anchor}">{esc(t)}</text>')


def casilla(x, y, lado):
    return (f'<rect x="{x:.2f}" y="{y:.2f}" width="{lado:.2f}" height="{lado:.2f}" '
            f'fill="{BLANCO}" stroke="{NEGRO}" stroke-width="{TRAZO_CELDA}"/>')


def configurar_orientacion(orientacion: str):
    global ANCHO, ALTO
    ANCHO, ALTO = (297.0, 210.0) if orientacion == "apaisado" else (210.0, 297.0)


def apaisado():
    return ANCHO > ALTO


def margenes(es_derecha: bool):
    """(x_izquierda, x_derecha) del área útil según de qué lado del cuaderno cae."""
    if es_derecha:   # el lomo queda a la izquierda
        return MARGEN_INTERNO, ANCHO - MARGEN_EXTERNO
    return MARGEN_EXTERNO, ANCHO - MARGEN_INTERNO


def encabezado(n, x0, x1, subtitulo, titulo=None):
    y = MARGEN_SUP + 11
    partes = [texto(x0, y, titulo or f"JUEGO {n}", 13),
              texto(x1, y, subtitulo, 9, anchor="end"),
              f'<line x1="{x0}" y1="{y + 5}" x2="{x1}" y2="{y + 5}" stroke="{NEGRO}" stroke-width="1.6"/>']
    return "\n".join(partes), y + 5


def nombre_tipo(juego):
    return {"crucigrama": "CRUCIGRAMA", "rosco": "ROSCO"}.get(juego["tipo"], "PALABRA ESCONDIDA")


# ---------------------------------------------------------------- Grillas
def grilla_escondida(juego, x0, y0, ancho, alto, solucion=False, celda_max=26.0):
    """Dibuja la grilla de palabra escondida centrada en el rectángulo dado."""
    filas = juego["filas"]
    izq = min(-f["posicion"] for f in filas)
    ncols = max(len(f["palabra"]) - 1 - f["posicion"] for f in filas) - izq + 1
    nfilas = len(filas)
    # una columna extra a la izquierda para los números de fila, y un poco arriba para la flecha
    celda = min(celda_max, ancho / (ncols + 1), alto / (nfilas + 0.9))
    gx = x0 + (ancho - (ncols + 1) * celda) / 2 + celda   # x de la columna 0 de la grilla
    gy = y0 + 0.9 * celda                                  # y de la fila 0
    col_p = -izq                                           # columna de la palabra escondida

    out = []
    cx = gx + (col_p + 0.5) * celda
    t = 0.32 * celda
    out.append(f'<polygon points="{cx - t:.2f},{gy - 0.75 * celda:.2f} {cx + t:.2f},{gy - 0.75 * celda:.2f} '
               f'{cx:.2f},{gy - 0.18 * celda:.2f}" fill="{NEGRO}"/>')
    for i, f in enumerate(filas):
        y = gy + i * celda
        c0 = -f["posicion"] - izq
        out.append(texto(gx + c0 * celda - 0.22 * celda, y + 0.72 * celda, i + 1, 0.62 * celda, anchor="end"))
        for j, letra in enumerate(f["palabra"]):
            x = gx + (c0 + j) * celda
            out.append(casilla(x, y, celda))
            if solucion:
                out.append(texto(x + celda / 2, y + 0.74 * celda, letra, 0.64 * celda, anchor="middle"))
    # Marco grueso de la columna de la palabra escondida (encima de todo)
    out.append(f'<rect x="{gx + col_p * celda:.2f}" y="{gy:.2f}" width="{celda:.2f}" '
               f'height="{nfilas * celda:.2f}" fill="none" stroke="{NEGRO}" '
               f'stroke-width="{TRAZO_PRINCIPAL}" stroke-linejoin="miter"/>')
    return "\n".join(out)


def grilla_crucigrama(juego, x0, y0, ancho, alto, solucion=False, celda_max=26.0):
    """Dibuja el crucigrama (sólo las casillas con letra) centrado en el rectángulo dado."""
    ncols, nfilas = juego["columnas_grilla"], juego["filas_grilla"]
    celda = min(celda_max, ancho / ncols, alto / nfilas)
    gx = x0 + (ancho - ncols * celda) / 2
    gy = y0
    out = []
    for f, c, letra in juego["celdas"]:
        x, y = gx + c * celda, gy + f * celda
        out.append(casilla(x, y, celda))
        if solucion:
            out.append(texto(x + celda / 2, y + 0.84 * celda, letra, 0.56 * celda, anchor="middle"))
    tam_num = (0.27 if solucion else 0.38) * celda   # en la solución, más chico para no tapar la letra
    for f, c, n in juego["numeros"]:
        x, y = gx + c * celda, gy + f * celda
        out.append(texto(x + 0.08 * celda, y + 0.08 * celda + tam_num * 0.78, n, tam_num))
    return "\n".join(out)


def grilla_rosco(juego, x0, y0, ancho, alto, parte, solucion=False, celda_max=24.0):
    """Una fila por letra: la letra dentro de un círculo grueso y, al lado, las casillas de la respuesta."""
    items = [juego["items"][i] for i in parte]
    largo = max(len(it["palabra"]) for it in items)
    celda = min(celda_max, alto / (len(items) * PASO_FILA_ROSCO), ancho / (largo + 1.6))
    out = []
    for k, it in enumerate(items):
        y = y0 + k * celda * PASO_FILA_ROSCO
        r = celda * 0.5
        cx, cy = x0 + r, y + r
        out.append(f'<circle cx="{cx:.2f}" cy="{cy:.2f}" r="{r - 0.7:.2f}" fill="{BLANCO}" '
                   f'stroke="{NEGRO}" stroke-width="1.4"/>')
        out.append(texto(cx, y + 0.72 * celda, it["letra"], 0.6 * celda, anchor="middle"))
        xc = x0 + 1.6 * celda
        for j, letra in enumerate(it["palabra"]):
            out.append(casilla(xc + j * celda, y, celda))
            if solucion:
                out.append(texto(xc + (j + 0.5) * celda, y + 0.74 * celda, letra, 0.64 * celda, anchor="middle"))
    return "\n".join(out)


def grilla(juego, *args, **kw):
    if juego["tipo"] == "rosco":
        return grilla_rosco(juego, *args, **kw)
    fn = grilla_crucigrama if juego["tipo"] == "crucigrama" else grilla_escondida
    return fn(juego, *args, **kw)


# ---------------------------------------------------------------- Texto en columnas
def maquetar_texto(secciones, x0, x1, y_ini, y_fin, final=None, columnas_posibles=(1,)):
    """Ubica definiciones con la letra más grande que entre.

    secciones: lista de (titulo_o_None, [(numero, texto), ...])
    final: (titulo, texto) opcional, que va abajo ocupando todo el ancho (palabra escondida).
    Devuelve SVG (string).
    """
    def medir(tam, ncols):
        sep = 12.0
        ancho_col = (x1 - x0 - sep * (ncols - 1)) / ncols
        sangria = tam * 1.75
        alto_linea = tam * 1.28
        por_linea = max(4, int((ancho_col - sangria) / (tam * ANCHO_CARACTER)))
        bloques = []    # (alto, tipo, datos)
        demasiado_ancho = False
        for titulo, items in secciones:
            if titulo:
                bloques.append((tam * 1.9, "titulo", titulo))
            for num, t in items:
                lineas = textwrap.wrap(t, por_linea, break_long_words=False)
                # una palabra sola más ancha que la columna se saldría del margen
                demasiado_ancho |= any(ancho_texto(p, tam) > ancho_col - sangria for p in t.split())
                bloques.append((len(lineas) * alto_linea + tam * 0.55, "item", (num, lineas)))
        # repartir en columnas, en orden, equilibrando la altura (un título nunca queda al pie)
        cols, resto = [], bloques
        for k in range(ncols, 1, -1):
            objetivo = sum(b[0] for b in resto) / k
            acum, corte = 0.0, len(resto)
            for i, b in enumerate(resto):
                if acum + b[0] / 2 > objetivo and i > 0:
                    corte = i
                    break
                acum += b[0]
            while corte > 1 and resto[corte - 1][1] == "titulo":
                corte -= 1
            cols.append(resto[:corte])
            resto = resto[corte:]
        cols.append(resto)
        alto_cols = max(sum(b[0] for b in col) for col in cols) if cols else 0
        bloque_final = textwrap.wrap(final[1], int((x1 - x0) / (tam * ANCHO_CARACTER))) if final else []
        total = alto_cols + (tam * 3.6 + len(bloque_final) * alto_linea if final else 0)
        return (y_ini + tam * 1.6 + total <= y_fin and not demasiado_ancho,
                dict(tam=tam, cols=cols, ancho_col=ancho_col, sep=sep, sangria=sangria,
                     alto_linea=alto_linea, bloque_final=bloque_final))

    mejor = None
    for ncols in columnas_posibles:
        tam = LETRA_MAX
        while True:
            entra, d = medir(tam, ncols)
            if entra or tam <= LETRA_MIN:
                break
            tam -= 0.2
        if mejor is None or d["tam"] > mejor["tam"] + 0.01:
            mejor = d
    tam, alto_linea, sangria = mejor["tam"], mejor["alto_linea"], mejor["sangria"]

    c = []
    y_top = y_ini + tam * 1.6
    y_max = y_top
    for k, col in enumerate(mejor["cols"]):
        xc = x0 + k * (mejor["ancho_col"] + mejor["sep"])
        y = y_top
        for alto, tipo, datos in col:
            if tipo == "titulo":
                y += tam * 0.25
                c.append(texto(xc, y, datos, tam))
                c.append(f'<line x1="{xc:.2f}" y1="{y + tam * 0.3:.2f}" x2="{xc + mejor["ancho_col"]:.2f}" '
                         f'y2="{y + tam * 0.3:.2f}" stroke="{NEGRO}" stroke-width="0.8"/>')
                y += alto - tam * 0.25
                continue
            num, lineas = datos
            c.append(texto(xc, y, num, tam))
            for l in lineas:
                c.append(texto(xc + sangria, y, l, tam))
                y += alto_linea
            y += tam * 0.55
        y_max = max(y_max, y)

    if final:
        y = y_max + tam * 0.4
        c.append(f'<line x1="{x0}" y1="{y:.2f}" x2="{x1}" y2="{y:.2f}" stroke="{NEGRO}" stroke-width="1.2"/>')
        y += tam * 1.8
        t = tam * 0.42
        c.append(f'<polygon points="{x0:.2f},{y - tam * 0.8:.2f} {x0 + 2 * t:.2f},{y - tam * 0.8:.2f} '
                 f'{x0 + t:.2f},{y - tam * 0.05:.2f}" fill="{NEGRO}"/>')
        c.append(texto(x0 + tam * 1.3, y, final[0], tam))
        y += tam * 1.4
        for l in mejor["bloque_final"]:
            c.append(texto(x0, y, l, tam))
            y += alto_linea
    return "\n".join(c)


def ancho_texto(s, tam):
    """Ancho aproximado (mm) de un texto en Arial negrita: las mayúsculas son más anchas."""
    return sum((0.74 if c.isupper() else ANCHO_CARACTER) for c in s) * tam


def con_letras(definicion, palabra):
    return f"{definicion} ({len(palabra)}\u00a0letras)"   # espacio duro: "(5 letras)" no se corta


# ================================================================ Páginas
def pagina_portada(titulo, subtitulo, numerados, tomo=None):
    """numerados: lista de (número de juego, juego). tomo: (número, total) o None."""
    juegos = [j for _, j in numerados]
    cx = ANCHO / 2
    c = [f'<rect x="12" y="12" width="{ANCHO - 24}" height="{ALTO - 24}" fill="none" '
         f'stroke="{NEGRO}" stroke-width="3"/>']
    # en apaisado la hoja es baja: el título arranca más arriba para que "TOMO X DE Y"
    # no quede pegado a los renglones de abajo
    y = ALTO * (0.22 if apaisado() else 0.32)
    for l in textwrap.wrap(titulo, 14) or [""]:
        c.append(texto(cx, y, l, 20, anchor="middle"))
        y += 24
    if subtitulo:
        for l in textwrap.wrap(subtitulo, 26):
            c.append(texto(cx, y + 6, l, 11, anchor="middle"))
            y += 14
    if tomo:
        y += 18
        c.append(texto(cx, y, f"TOMO {tomo[0]} DE {tomo[1]}", 14, anchor="middle"))
    nombres = {"escondida": "palabra escondida", "crucigrama": "crucigramas", "rosco": "roscos"}
    tipos = [nombres[t] for t in nombres if any(j["tipo"] == t for j in juegos)]
    detalle = tipos[0] if len(tipos) == 1 else ", ".join(tipos[:-1]) + " y " + tipos[-1]
    lineas = [f"{len(juegos)} juegos", detalle[0].upper() + detalle[1:]]
    if tomo:
        lineas.append(f"Juegos {numerados[0][0]} al {numerados[-1][0]}")
    for k, l in enumerate(lineas):
        c.append(texto(cx, ALTO - 30 - 12 * (len(lineas) - 1 - k), l, 9, anchor="middle", peso="normal"))
    return svg_pagina("\n".join(c))


# ---------------------------------------------------------------- Índice y números de página
FILA_INDICE = 12.0       # mm de alto de cada renglón del índice
LETRA_INDICE = 8.0       # mm (~23 pt)
NOMBRE_CORTO = {"escondida": "Palabra escondida", "crucigrama": "Crucigrama", "rosco": "Rosco"}


def capacidad_indice():
    """(renglones por columna, columnas) que entran en una página de índice."""
    y_primera = MARGEN_SUP + ALTO_ENCABEZADO + 16
    filas = int((ALTO - MARGEN_INF - y_primera) // FILA_INDICE)
    return filas, (2 if apaisado() else 1)


def pagina_indice(entradas, es_derecha, k, total, tomo=None):
    """entradas: lista de (número de juego, tipo, página del juego, página de la solución)."""
    x0, x1 = margenes(es_derecha)
    subt = f"({k + 1} de {total})" if total > 1 else (f"TOMO {tomo[0]}" if tomo else "")
    cab, y_ini = encabezado(None, x0, x1, subt, titulo="ÍNDICE")
    filas, ncols = capacidad_indice()
    sep = 14.0
    w = (x1 - x0 - sep * (ncols - 1)) / ncols
    c = [cab]
    for col in range(ncols):
        bloque = entradas[col * filas:(col + 1) * filas]
        if not bloque:
            break
        xc = x0 + col * (w + sep)
        y_h = y_ini + 11
        # en apaisado la columna es angosta: "Escondida" en vez de "Palabra escondida"
        # "Tipo" a 24 mm como mínimo: si no, en apaisado se pega a "Juego" y se lee "JuegoTipo"
        x_tipo, x_pag = xc + max(0.15 * w, 24.0), xc + (0.70 if ncols == 1 else 0.74) * w
        # en la columna angosta los encabezados van un poco más chicos para que no se toquen
        tam_cab = 6.5 if ncols == 1 else 6.0
        c.append(texto(xc, y_h, "Juego", tam_cab))
        c.append(texto(x_tipo, y_h, "Tipo", tam_cab))
        c.append(texto(x_pag, y_h, "Página", tam_cab, anchor="end"))
        c.append(texto(xc + w, y_h, "Solución", tam_cab, anchor="end"))
        c.append(f'<line x1="{xc:.2f}" y1="{y_h + 3:.2f}" x2="{xc + w:.2f}" y2="{y_h + 3:.2f}" '
                 f'stroke="{NEGRO}" stroke-width="1.0"/>')
        for i, (n, tipo, pag, sol) in enumerate(bloque):
            base = y_h + 3 + (i + 1) * FILA_INDICE
            nombre = NOMBRE_CORTO[tipo] if ncols == 1 else NOMBRE_CORTO[tipo].replace("Palabra escondida", "Escondida")
            c.append(texto(xc, base - 3.2, n, LETRA_INDICE))
            c.append(texto(x_tipo, base - 3.2, nombre, LETRA_INDICE, peso="normal"))
            c.append(texto(x_pag, base - 3.2, pag, LETRA_INDICE, anchor="end"))
            c.append(texto(xc + w, base - 3.2, sol, LETRA_INDICE, anchor="end"))
            # renglón separador: ayuda a seguir la fila con la vista
            c.append(f'<line x1="{xc:.2f}" y1="{base:.2f}" x2="{xc + w:.2f}" y2="{base:.2f}" '
                     f'stroke="{NEGRO}" stroke-width="0.35"/>')
    return svg_pagina("\n".join(c))


def con_numero_de_pagina(svg, num):
    """Agrega el número de página abajo, en la esquina exterior (donde se ve al hojear)."""
    derecha = num % 2 == 1
    x = ANCHO - MARGEN_EXTERNO if derecha else MARGEN_EXTERNO
    marca = texto(x, ALTO - 6.5, num, 8.5, anchor="end" if derecha else "start")
    i = svg.rfind("</svg>")
    return svg[:i] + marca + "\n" + svg[i:]


def pagina_instrucciones(juegos, es_derecha):
    x0, x1 = margenes(es_derecha)
    tipos = {j["tipo"] for j in juegos}
    parrafos = ["En la página de la izquierda están las definiciones. "
                "En la página de la derecha está la grilla. Escribí una letra en cada casilla."]
    if "escondida" in tipos:
        parrafos.append("PALABRA ESCONDIDA: cada número de la grilla es una palabra horizontal. "
                        "La columna con el borde más grueso, marcada con un triángulo negro, "
                        "esconde una palabra que se lee de arriba hacia abajo.")
    if "crucigrama" in tipos:
        parrafos.append("CRUCIGRAMA: las palabras se cruzan. El número de cada definición está en la "
                        "casilla donde empieza la palabra. Las horizontales se escriben de izquierda a "
                        "derecha y las verticales de arriba hacia abajo.")
    if "rosco" in tipos:
        parrafos.append("ROSCO: hay una palabra por cada letra del abecedario. \"Empieza con\" quiere decir "
                        "que la palabra arranca con esa letra; \"Contiene\", que la tiene en algún lugar. "
                        "Cada rosco ocupa varias hojas.")
    parrafos.append("En la página siguiente está el ÍNDICE, que dice en qué página está cada juego "
                    "y su solución. El número de cada página está abajo, en la esquina.")
    parrafos.append("Las soluciones están al final del cuaderno.")

    y_ini = MARGEN_SUP + 20
    f = 9.0
    while True:
        por_linea = int((x1 - x0) / (f * ANCHO_CARACTER))
        bloques = [textwrap.wrap(p, por_linea) for p in parrafos]
        alto = sum(len(b) * f * 1.3 + f * 0.8 for b in bloques)
        if y_ini + 20 + alto <= ALTO - MARGEN_INF or f <= LETRA_MIN:
            break
        f -= 0.2
    c, y = [texto(x0, y_ini, "Cómo se juega", 13)], y_ini + 20
    for b in bloques:
        for l in b:
            c.append(texto(x0, y, l, f))
            y += f * 1.3
        y += f * 0.8
    return svg_pagina("\n".join(c))


def subtitulo_juego(juego, parte):
    if juego["tipo"] == "rosco" and len(juego["partes"]) > 1:
        return f"ROSCO ({parte + 1} de {len(juego['partes'])})"
    return nombre_tipo(juego)


def pista_rosco(it):
    modo = "Empieza con" if it["modo"] == "empieza" else "Contiene la"
    return f"{modo} {it['letra']}. " + con_letras(it["definicion"], it["palabra"])


def pagina_definiciones(juego, n, es_derecha, parte=0):
    x0, x1 = margenes(es_derecha)
    cab, y_ini = encabezado(n, x0, x1, subtitulo_juego(juego, parte))
    y_fin = ALTO - MARGEN_INF
    columnas = (1, 2) if apaisado() else (1,)

    if juego["tipo"] == "rosco":
        items = [(juego["items"][i]["letra"], pista_rosco(juego["items"][i])) for i in juego["partes"][parte]]
        cuerpo = maquetar_texto([(None, items)], x0, x1, y_ini, y_fin, columnas_posibles=columnas)
    elif juego["tipo"] == "crucigrama":
        secciones = [
            ("HORIZONTALES", [(f"{p['numero']}.", con_letras(p["definicion"], p["palabra"]))
                              for p in juego["horizontales"]]),
            ("VERTICALES", [(f"{p['numero']}.", con_letras(p["definicion"], p["palabra"]))
                            for p in juego["verticales"]]),
        ]
        cuerpo = maquetar_texto(secciones, x0, x1, y_ini, y_fin, columnas_posibles=columnas)
    else:
        items = [(f"{i + 1}.", con_letras(f["definicion"], f["palabra"])) for i, f in enumerate(juego["filas"])]
        principal = juego["principal"]
        final_txt = (con_letras(juego["definicion_principal"], principal)
                     if juego["definicion_principal"] else f"({len(principal)} letras)")
        cuerpo = maquetar_texto([(None, items)], x0, x1, y_ini, y_fin,
                                final=("Palabra escondida:", final_txt), columnas_posibles=columnas)
    return svg_pagina(cab + "\n" + cuerpo)


def pagina_grilla(juego, n, es_derecha, parte=0):
    x0, x1 = margenes(es_derecha)
    cab, y_ini = encabezado(n, x0, x1, subtitulo_juego(juego, parte))
    y0 = y_ini + SEPARACION_GRILLA
    extra = {"parte": juego["partes"][parte]} if juego["tipo"] == "rosco" else {}
    return svg_pagina(cab + "\n" + grilla(juego, x0, y0, x1 - x0, ALTO - MARGEN_INF - y0, **extra))


def titulo_solucion(n, juego):
    if juego["tipo"] in ("crucigrama", "rosco"):
        return f"Juego {n}:  {juego['tipo']}"
    return f"Juego {n}:  {juego['principal']}"


def pagina_solucion_rosco(n, juego, es_derecha):
    """Lista letra → palabra, en dos columnas, con letra grande."""
    x0, x1 = margenes(es_derecha)
    cab, y_ini = encabezado(n, x0, x1, f"JUEGO {n} · ROSCO", titulo="SOLUCIONES")
    items = [(it["letra"], it["palabra"]) for it in juego["items"]]
    cuerpo = maquetar_texto([(None, items)], x0, x1, y_ini, ALTO - MARGEN_INF,
                            columnas_posibles=(2, 3) if apaisado() else (2,))
    return svg_pagina(cab + "\n" + cuerpo)


def pagina_soluciones(juegos_con_numero, es_derecha):
    x0, x1 = margenes(es_derecha)
    c = [texto(x0, MARGEN_SUP + 11, "SOLUCIONES", 13),
         f'<line x1="{x0}" y1="{MARGEN_SUP + 16}" x2="{x1}" y2="{MARGEN_SUP + 16}" stroke="{NEGRO}" stroke-width="1.6"/>']
    top = MARGEN_SUP + 22
    if len(juegos_con_numero) == 1:   # una sola solución (crucigrama): ocupa toda la página
        n, juego = juegos_con_numero[0]
        c.append(texto(x0, top + 10, titulo_solucion(n, juego), 8.5))
        c.append(grilla(juego, x0, top + 16, x1 - x0, ALTO - MARGEN_INF - top - 16, solucion=True))
        return svg_pagina("\n".join(c))
    if apaisado():   # dos soluciones una al lado de la otra
        ancho_b, alto_b = (x1 - x0 - 10) / 2, ALTO - MARGEN_INF - top
        for k, (n, juego) in enumerate(juegos_con_numero):
            xb = x0 + k * (ancho_b + 10)
            c.append(texto(xb, top + 10, titulo_solucion(n, juego), 8.5))
            c.append(grilla(juego, xb, top + 14, ancho_b, alto_b - 14, solucion=True, celda_max=16))
    else:
        alto_bloque = (ALTO - MARGEN_INF - top) / 2
        for k, (n, juego) in enumerate(juegos_con_numero):
            y = top + k * alto_bloque
            c.append(texto(x0, y + 10, titulo_solucion(n, juego), 8.5))
            c.append(grilla(juego, x0, y + 14, x1 - x0, alto_bloque - 20, solucion=True, celda_max=16))
    return svg_pagina("\n".join(c))


def pagina_blanca():
    return svg_pagina("")


# ================================================================ Cuaderno
def armar_cuaderno(numerados, titulo, subtitulo, tomo=None):
    """Devuelve lista de (nombre_archivo, svg).

    numerados: lista de (número de juego, juego) — en un tomo, los números siguen la numeración
    de todo el cuaderno. Orden de las páginas:
      1 portada (derecha) · 2 cómo se juega · 3.. índice · (blanco si hace falta) ·
      juegos: definiciones en página PAR (izquierda) y grilla en IMPAR (derecha) · soluciones.
    Todas las páginas llevan número, salvo la portada y las que quedan en blanco.
    """
    # 1) Ubicar cada página (sin dibujar todavía): el índice necesita saber los números.
    plan = [("portada", None), ("instrucciones", None)]
    filas, ncols = capacidad_indice()
    n_indice = max(1, -(-len(numerados) // (filas * ncols)))
    plan += [(f"indice{k + 1}", ("indice", k)) for k in range(n_indice)]
    if (len(plan) + 1) % 2 == 1:      # el primer juego tiene que empezar en página par (izquierda)
        plan.append(("blanco", None))
    pag_juego, pag_solucion = {}, {}
    for n, j in numerados:
        pag_juego[n] = len(plan) + 1
        # el rosco ocupa varias hojas dobles (una por parte); los demás juegos, una
        for p in range(len(j.get("partes", [None]))):
            sufijo = f"_parte{p + 1}" if j["tipo"] == "rosco" else ""
            plan.append((f"juego{n:03d}{sufijo}_definiciones", ("definiciones", n, j, p)))
            plan.append((f"juego{n:03d}{sufijo}_grilla", ("grilla", n, j, p)))
    # Soluciones: palabra escondida de a 2 por página; cada crucigrama y cada rosco en su propia página
    escondidas = [x for x in numerados if x[1]["tipo"] == "escondida"]
    grupos = [escondidas[k:k + 2] for k in range(0, len(escondidas), 2)]
    grupos += [[x] for x in numerados if x[1]["tipo"] == "crucigrama"]
    grupos += [[x] for x in numerados if x[1]["tipo"] == "rosco"]
    for k, grupo in enumerate(grupos, 1):
        for n, _ in grupo:
            pag_solucion[n] = len(plan) + 1
        plan.append((f"soluciones{k:02d}", ("soluciones", grupo)))
    if len(plan) % 2:
        plan.append(("blanco_final", None))

    # 2) Dibujar
    entradas = [(n, j["tipo"], pag_juego[n], pag_solucion[n]) for n, j in numerados]
    por_pagina = filas * ncols
    paginas = []
    for num, (nombre, que) in enumerate(plan, 1):
        derecha = num % 2 == 1
        if nombre == "portada":
            svg = pagina_portada(titulo, subtitulo, numerados, tomo)
        elif nombre == "instrucciones":
            svg = pagina_instrucciones([j for _, j in numerados], derecha)
        elif que is None:
            svg = pagina_blanca()
        elif que[0] == "indice":
            k = que[1]
            svg = pagina_indice(entradas[k * por_pagina:(k + 1) * por_pagina], derecha, k, n_indice, tomo)
        elif que[0] == "definiciones":
            svg = pagina_definiciones(que[2], que[1], derecha, que[3])
        elif que[0] == "grilla":
            svg = pagina_grilla(que[2], que[1], derecha, que[3])
        else:
            grupo = que[1]
            if grupo[0][1]["tipo"] == "rosco":
                svg = pagina_solucion_rosco(grupo[0][0], grupo[0][1], derecha)
            else:
                svg = pagina_soluciones(grupo, derecha)
        if que is not None or nombre == "instrucciones":
            svg = con_numero_de_pagina(svg, num)
        paginas.append((nombre, svg))
    return paginas


def buscar_navegador():
    candidatos = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ]
    for c in candidatos:
        if Path(c).exists():
            return c
    for nombre in ("msedge", "google-chrome", "chromium", "chromium-browser", "chrome"):
        p = shutil.which(nombre)
        if p:
            return p
    return None


def escribir_html(paginas, ruta_html: Path):
    cuerpo = "\n".join(f'<div class="pag">{svg}</div>' for _, svg in paginas)
    ruta_html.write_text(f"""<!DOCTYPE html>
<html lang="es-AR"><head><meta charset="utf-8"><title>Cuaderno de juegos de palabras</title>
<style>
  @page {{ size: {ANCHO:g}mm {ALTO:g}mm; margin: 0; }}
  html, body {{ margin: 0; padding: 0; background: #888; }}
  .pag {{ width: {ANCHO:g}mm; height: {ALTO:g}mm; overflow: hidden; break-after: page; background: #fff; }}
  .pag:last-child {{ break-after: auto; }}
  .pag svg {{ display: block; width: {ANCHO:g}mm; height: {ALTO:g}mm; }}
  @media screen {{ .pag {{ margin: 8mm auto; box-shadow: 0 0 6px #000; }} }}
  @media print {{ html, body {{ background: #fff; }} }}
</style></head><body>
{cuerpo}
</body></html>
""", encoding="utf-8")


def exportar_pdf(ruta_html: Path, ruta_pdf: Path):
    nav = buscar_navegador()
    if not nav:
        print("No encontré Edge ni Chrome. Abrí el archivo HTML y usá Imprimir > Guardar como PDF.")
        return False
    if ruta_pdf.exists():
        ruta_pdf.unlink()
    # Perfil propio: si el navegador ya está abierto, sin esto la exportación puede fallar sin avisar.
    perfil = Path(tempfile.gettempdir()) / "cuaderno-pdf-perfil"
    ruta_pdf = ruta_pdf.resolve()
    cmd = [nav, "--headless", "--disable-gpu", "--no-pdf-header-footer", "--print-to-pdf-no-header",
           f"--user-data-dir={perfil}", f"--print-to-pdf={ruta_pdf}", ruta_html.resolve().as_uri()]
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=300)
    # A veces el navegador devuelve el control enseguida y escribe el PDF unos segundos después:
    # esperar a que el archivo aparezca y deje de crecer.
    limite, tam_anterior, quieto = time.time() + 240, -1, 0
    while time.time() < limite:
        tam = ruta_pdf.stat().st_size if ruta_pdf.exists() else -1
        quieto = quieto + 1 if (tam > 0 and tam == tam_anterior) else 0
        if quieto >= 3:
            return True
        tam_anterior = tam
        time.sleep(0.5)
    return ruta_pdf.exists()


# ================================================================ main
TIPOS = ("escondida", "crucigrama", "rosco")


def lista_de_tipos(tipo, cantidad):
    """'mixto' = los tres tipos alternados; o una lista separada por comas, que se repite en ese orden."""
    ciclo = list(TIPOS) if tipo == "mixto" else [t.strip() for t in tipo.split(",") if t.strip()]
    malos = [t for t in ciclo if t not in TIPOS]
    if malos or not ciclo:
        sys.exit(f"Tipo desconocido: {', '.join(malos) or tipo}. Opciones: mixto, {', '.join(TIPOS)}")
    return [ciclo[i % len(ciclo)] for i in range(cantidad)]


def main():
    ap = argparse.ArgumentParser(description="Genera un cuaderno de juegos de palabras en letra grande.")
    ap.add_argument("--tipo", default="mixto",
                    help="mixto (default: alterna los tres), escondida, crucigrama, rosco, "
                         "o varios separados por coma (ej: crucigrama,rosco)")
    ap.add_argument("--juegos", type=int, default=20, help="cantidad de juegos (default 20)")
    ap.add_argument("--titulo", default="Palabras Cruzadas", help="título de la portada")
    ap.add_argument("--subtitulo", default="Letra grande", help="texto debajo del título")
    ap.add_argument("--orientacion", choices=["vertical", "apaisado"], default="vertical",
                    help="hojas A4 verticales (default) o apaisadas")
    ap.add_argument("--tomos", type=int, default=1,
                    help="dividir el cuaderno en varios tomos (un PDF por tomo, cada uno con su "
                         "portada, índice y soluciones)")
    g1 = ap.add_argument_group("palabra escondida")
    g1.add_argument("--principales", default="",
                    help="palabras escondidas elegidas a mano, separadas por coma (ej: mate,abuela)")
    g1.add_argument("--min", type=int, default=4, help="largo mínimo de la palabra escondida (default 4)")
    g1.add_argument("--max", type=int, default=7, help="largo máximo de la palabra escondida (default 7)")
    g1.add_argument("--ancho", type=int, default=10,
                    help="máximo de casillas por fila; menos = casillas más grandes (default 10)")
    g2 = ap.add_argument_group("crucigrama")
    g2.add_argument("--palabras", type=int, default=10,
                    help="palabras por crucigrama (default 10; menos = definiciones más grandes)")
    g2.add_argument("--casilla", type=float, default=17.0,
                    help="tamaño mínimo de cada casilla en mm (default 17)")
    ap.add_argument("--semilla", type=int, default=None, help="número para repetir el mismo cuaderno")
    ap.add_argument("--diccionario", default=str(AQUI / "palabras.txt"))
    ap.add_argument("--salida", default=str(AQUI / "salida"), help="carpeta de salida")
    ap.add_argument("--sin-pdf", action="store_true", help="sólo generar SVG y HTML")
    a = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    configurar_orientacion(a.orientacion)
    semilla = a.semilla if a.semilla is not None else random.randrange(1, 1_000_000)
    rng = random.Random(semilla)
    dicc = cargar_diccionario(Path(a.diccionario))
    principales = [p for p in (x.strip() for x in a.principales.split(",")) if p] or None
    cantidad = len(principales) if (principales and a.tipo == "escondida") else a.juegos

    juegos = generar_juegos(dicc, lista_de_tipos(a.tipo, cantidad), rng, a, principales)
    if not juegos:
        sys.exit("No se pudo generar ningún juego.")

    carpeta = Path(a.salida) / f"cuaderno_{semilla}_{a.tipo.replace(',', '-')}_{a.orientacion}"
    carpeta.mkdir(parents=True, exist_ok=True)
    for viejo in list(carpeta.glob("svg/**/*.svg")) + list(carpeta.glob("cuaderno*.html")):
        viejo.unlink()
    (carpeta / "juegos.json").write_text(json.dumps(juegos, ensure_ascii=False, indent=2), encoding="utf-8")

    # Repartir los juegos en tomos parejos; la numeración de los juegos sigue de un tomo al otro
    numerados = list(enumerate(juegos, 1))
    n_tomos = max(1, min(a.tomos, len(juegos)))
    base, extra = divmod(len(numerados), n_tomos)
    tomos, i = [], 0
    for t in range(n_tomos):
        cant = base + (1 if t < extra else 0)
        tomos.append(numerados[i:i + cant])
        i += cant

    archivos = []   # (ruta_html, ruta_pdf, descripción)
    for t, parte in enumerate(tomos, 1):
        tomo = (t, n_tomos) if n_tomos > 1 else None
        sufijo = f"_tomo{t}" if tomo else ""
        carpeta_svg = carpeta / "svg" / f"tomo{t}" if tomo else carpeta / "svg"
        carpeta_svg.mkdir(parents=True, exist_ok=True)
        paginas = armar_cuaderno(parte, a.titulo, a.subtitulo, tomo)
        for k, (nombre, svg) in enumerate(paginas, 1):
            (carpeta_svg / f"{k:03d}_{nombre}.svg").write_text(svg, encoding="utf-8")
        ruta_html = carpeta / f"cuaderno{sufijo}.html"
        escribir_html(paginas, ruta_html)
        desc = (f"Tomo {t}: juegos {parte[0][0]} al {parte[-1][0]}, {len(paginas)} páginas" if tomo
                else f"{len(paginas)} páginas")
        archivos.append((ruta_html, carpeta / f"cuaderno{sufijo}.pdf", desc))

    print(f"Tipo: {a.tipo}   Orientación: {a.orientacion}   Semilla: {semilla}   "
          f"Juegos: {len(juegos)}   Tomos: {n_tomos}")
    for _, _, desc in archivos:
        print(f"  {desc}")
    for n, j in enumerate(juegos, 1):
        if j["tipo"] == "escondida":
            print(f"  Juego {n:2d} (escondida):  {j['principal']:<10} -> "
                  + ", ".join(f['palabra'] for f in j['filas']))
        elif j["tipo"] == "rosco":
            contiene = [it["letra"] for it in j["items"] if it["modo"] == "contiene"]
            print(f"  Juego {n:2d} (rosco):      {len(j['items'])} letras en {len(j['partes'])} partes"
                  + (f" (contiene: {', '.join(contiene)})" if contiene else "") + " -> "
                  + ", ".join(palabras_de(j)))
        else:
            print(f"  Juego {n:2d} (crucigrama): {len(j['horizontales'])} horiz. + {len(j['verticales'])} vert., "
                  f"{j['columnas_grilla']}x{j['filas_grilla']} -> "
                  + ", ".join(palabras_de(j)))

    if not a.sin_pdf:
        print()
        for ruta_html, ruta_pdf, _ in archivos:
            if exportar_pdf(ruta_html, ruta_pdf):
                print(f"PDF listo: {ruta_pdf}")
            else:
                print(f"No se pudo crear el PDF. Abrí {ruta_html} en el navegador e imprimí a PDF.")
    print(f"Carpeta: {carpeta}")


if __name__ == "__main__":
    main()
