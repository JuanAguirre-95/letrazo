# Letrazo: juegos de palabras en letra grande

> **También hay una versión web** en [`web/`](web/README.md): sirve para jugar en la pantalla y para armar el PDF en el
> navegador, y está publicada en <https://letrazo.juanix3000.workers.dev>. Usa este mismo `palabras.txt`.

Genera cuadernos de juegos de palabras para imprimir, pensados para personas con baja visión:
fondo blanco, todo en negro, bordes gruesos y letra muy grande (definiciones de 22 a 31 pt, en negrita).

## Tipos de juego

**Palabra escondida.** Hay una palabra horizontal por cada letra de la palabra escondida. Esa palabra
se lee de arriba hacia abajo, en la columna con el borde más grueso, marcada con un triángulo negro.

**Crucigrama.** Palabras horizontales y verticales que se cruzan. Cada definición lleva el número de la
casilla donde empieza la palabra. Solo se dibujan las casillas de las palabras, sin cuadros negros de
relleno: se lee mejor y gasta menos tinta.

**Rosco.** Una palabra por cada letra del abecedario (A a Z con la Ñ, sin K ni W). La pista dice
"Empieza con…" o, si no hay ninguna palabra que empiece con esa letra, "Contiene la…". Cada letra va
dentro de un círculo grueso, con sus casillas al lado. Como son 25 definiciones, cada rosco ocupa
3 hojas dobles, de unas 8 letras cada una, para que la letra no quede chica.

Con el cuaderno abierto:
- **cara izquierda** → definiciones del juego (con la cantidad de letras de cada palabra)
- **cara derecha** → la grilla para completar

Al final van las soluciones.

## Cómo generar un cuaderno

Solo hace falta Python 3 y Microsoft Edge o Google Chrome (para armar el PDF). No hay que instalar nada más.

```powershell
python generar.py --juegos 20 --titulo "Crucigramas de la Abuela"
```

Por defecto alterna los tres tipos de juego (`--tipo mixto`). Se crea una carpeta
`salida/cuaderno_<semilla>_<tipo>_<orientacion>/` con:
- `cuaderno.pdf` → para mandar a imprimir
- `svg/` → cada página por separado en SVG
- `cuaderno.html` → vista previa (también se puede imprimir desde el navegador)
- `juegos.json` → las palabras de cada juego

### Opciones

| Opción | Qué hace |
|---|---|
| `--tipo mixto` | los tres tipos alternados (por defecto) |
| `--tipo rosco` (o `escondida`, `crucigrama`) | un solo tipo de juego |
| `--tipo crucigrama,rosco` | varios tipos separados por coma, alternados en ese orden |
| `--juegos 30` | cantidad de juegos |
| `--titulo "..."` / `--subtitulo "..."` | textos de la portada |
| `--orientacion apaisado` | hojas A4 apaisadas (por defecto: `vertical`) |
| `--tomos 4` | divide los juegos en varios cuadernos (`cuaderno_tomo1.pdf`, `cuaderno_tomo2.pdf`…), cada uno con su portada, índice y soluciones. La numeración de los juegos sigue de un tomo al otro |
| `--semilla 2026` | volver a generar exactamente el mismo cuaderno |

Palabra escondida:

| Opción | Qué hace |
|---|---|
| `--principales mate,abuela,tango` | elegir a mano las palabras escondidas |
| `--min 4 --max 6` | largo de la palabra escondida |
| `--ancho 8` | máximo de casillas por fila: con menos, las casillas salen más grandes |

Crucigrama:

| Opción | Qué hace |
|---|---|
| `--palabras 8` | palabras por crucigrama (por defecto 10). Con menos, las definiciones salen con letra más grande |
| `--casilla 20` | tamaño mínimo de cada casilla en mm (por defecto 17). Más grande = crucigramas más chicos |

En **apaisado**, si entra mejor, las definiciones se acomodan en dos columnas para mantener la letra grande
(en los crucigramas: horizontales a la izquierda, verticales a la derecha).

## Agregar palabras

Editar `palabras.txt`: una línea por palabra con el formato `palabra | definición`.
Se pueden escribir con tildes; en la grilla se usan mayúsculas sin tilde (la Ñ se respeta).
Las mismas palabras sirven para todos los tipos de juego. Para el rosco conviene tener palabras que
**empiecen** con letras difíciles (Ñ, Q, X, Y, Z, U, I, J, O): cuantas más haya, menos veces aparece
"Contiene la…" y menos se repiten palabras entre roscos.

## Cómo imprimir y encuadernar

- Imprimir **doble faz** en A4:
  - cuaderno **vertical** → voltear por el **borde largo**
  - cuaderno **apaisado** (encuadernado del lado izquierdo) → voltear por el **borde corto**
- Imprimir en **tamaño real / 100 %** (no "ajustar a la página").
- La página 1 es la portada. Detrás va "Cómo se juega" y después el **índice**, con la página de
  cada juego y la de su solución. Desde ahí cada juego queda con las definiciones a la izquierda
  y la grilla a la derecha.
- Todas las páginas llevan su **número** abajo, en la esquina de afuera, salvo la portada y las hojas en blanco.
- Con muchos juegos conviene dividir en tomos: 25 juegos son unas 110 páginas (55 hojas doble faz).
- El margen del lado del lomo es más ancho para dejar lugar al anillado o la encuadernación.
