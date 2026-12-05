# Juegos de palabras en letra grande: página web

Es la versión web de `generar.py`. Sirve para dos cosas:

1. **Jugar en la pantalla** el crucigrama, la palabra escondida y el rosco. Se escribe en las casillas,
   se ven las definiciones, se puede revisar, pedir que muestre una letra o ver la solución.
2. **Armar el cuaderno en PDF** como `generar.py`: se elige el tipo de juego, la cantidad, la orientación
   (vertical o apaisada), el título y, si se quiere, un número para repetir el cuaderno.

Todo pasa en el navegador. No hay servidor ni base de datos y no se manda nada por internet.
La partida en curso y el tamaño de letra se guardan en el mismo navegador.

## Accesibilidad

Está pensada para personas mayores con baja visión:

- Letra grande en negrita (22 px como base). Los botones **A+ / A−** la agrandan hasta casi el doble.
- Todo en negro sobre blanco. Ningún dato depende del color:
  - la casilla elegida se ve **invertida** (negra con letra blanca);
  - la palabra elegida tiene **borde grueso** y fondo gris;
  - una letra equivocada tiene el **borde cortado y una ✗**;
  - una letra puesta por la ayuda aparece **subrayada**.
- La definición elegida queda siempre a la vista, arriba de la grilla, y también hay un mensaje de ayuda fijo.
- No hay menús escondidos: las dos secciones (jugar e imprimir) son dos botones grandes siempre visibles.
- Con teclado: Tab, flechas, Retroceso, y Enter o Espacio para pasar de horizontal a vertical.
  El foco tiene doble borde grueso.
- Para lectores de pantalla: cada casilla dice qué palabra es, qué número de letra y con qué se cruza.
  Los mensajes se anuncian solos.
- En tablet las casillas miden 66 px. En un celular, la grilla se desliza hacia los costados y la página no se corre.
- También respeta el modo de alto contraste de Windows.

## Cómo correrla en la computadora

Solo hace falta [Node.js](https://nodejs.org) 18 o más nuevo. No hay que instalar paquetes.

```powershell
node web/tools/servir.js
```

Después abrí <http://localhost:8080>. El servidor usa los archivos de `web/` tal cual y arma la lista de
palabras en el momento desde `palabras.txt`, así que para ver un cambio alcanza con recargar la página.

Para ver exactamente lo que se va a subir (la carpeta `web/dist`, con los mismos encabezados de seguridad que pone Cloudflare):

```powershell
node web/tools/build.js
```

```powershell
node web/tools/servir.js --dist
```

`web/dist/index.html` también se puede abrir con doble clic, sin servidor.

### Pruebas

```powershell
node web/tools/probar.js
```

Arma varios cuadernos, en vertical y apaisado, y revisa estas reglas:

- todas las páginas son A4 y la cantidad es par;
- las definiciones tienen entre 18 y 31 pt;
- todas las palabras están en el diccionario;
- las grillas coinciden con las palabras;
- el rosco tiene como máximo 9 letras por parte.

`build.js` corre estas pruebas antes de armar `dist`. Si fallan, el deploy se corta y la página publicada queda como estaba.

## Las palabras

La única lista de palabras es **`palabras.txt`**, en la carpeta de arriba, y la usan el script y la web.
Al armar la web, `build.js` la copia tal cual en `dist/palabras.js`. Para agregar palabras, se edita
`palabras.txt` y se hace commit; Cloudflare vuelve a publicar la página solo.

## Cómo está armada

```
web/
  index.html        la página (las dos secciones)
  estilos.css       el diseño de alto contraste
  js/motor.js       la lógica de generar.py en JavaScript: armado de los 3 juegos, numeración,
                    maquetado del texto y SVG de las páginas (mismas medidas y letra mínima)
  js/app.js         la pantalla: jugar y el formulario
  js/pdf.js         SVG -> PDF con jsPDF + svg2pdf.js, y control de páginas A4
  vendor/           jsPDF 4.2.1 y svg2pdf.js 2.9.0 (MIT), copiados para no depender de otro sitio
  tools/build.js    arma web/dist para publicar
  tools/servir.js   servidor local
  tools/probar.js   pruebas del motor
```

Es el mismo esquema que Loud Atlas: HTML y JavaScript sin framework, un `build.js` con Node que arma `dist/`
y Cloudflare Pages conectado al repositorio de GitHub.

Para el PDF, Arial pasa a Helvetica, que viene en todos los PDF: tiene las mismas medidas, la Ñ y las tildes.
Como no lleva fuentes adentro, un cuaderno de 20 juegos pesa unos 120 KB.

**Si cambiás una regla de diseño o de armado, cambiala en los dos lugares**: en `generar.py` y en `web/js/motor.js`.

Una diferencia con el script: **el mismo número de semilla da cuadernos distintos en Python y en la web.**
Cada uno tiene su propio azar, pero en cada uno la misma semilla siempre repite el mismo cuaderno.

## Publicar en Cloudflare Pages (deploy automático desde GitHub)

### 1. Subir el proyecto a GitHub (una sola vez)

En GitHub, creá un repositorio vacío, por ejemplo `juegos-visuales`, sin README ni licencia. Después, desde esta carpeta:

```powershell
git remote add origin https://github.com/<tu-usuario>/juegos-visuales.git
```

```powershell
git push -u origin main
```

O con la CLI de GitHub, todo junto:

```powershell
gh repo create juegos-visuales --public --source . --push
```

### 2. Conectar Cloudflare Pages (una sola vez)

1. Entrá a <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → pestaña **Pages** →
   **Connect to Git**.
2. Autorizá a Cloudflare a leer GitHub, si todavía no lo hiciste para Loud Atlas, y elegí el repositorio `juegos-visuales`.
3. Configuración del build:

   | Campo | Valor |
   |---|---|
   | Production branch | `main` |
   | Framework preset | `None` |
   | Build command | `node web/tools/build.js` |
   | Build output directory | `web/dist` |
   | Root directory | *(vacío)* |

   Si el build se queja de la versión de Node, agregá la variable de entorno `NODE_VERSION` = `20` en
   **Settings → Variables and Secrets**.
4. **Save and Deploy**. Queda publicada en `https://<nombre-del-proyecto>.pages.dev`.

### 3. Desde ahí, es automático

- Cada `git push` a `main` vuelve a publicar la página, con las pruebas incluidas.
- Cada rama o pull request tiene su propia dirección de prueba (*preview*).
- Si querés un dominio propio, se agrega en **Custom domains**.

También se puede subir a mano: corré `node web/tools/build.js` y arrastrá la carpeta `web/dist` a
**Workers & Pages → Create → Pages → Upload assets**.
