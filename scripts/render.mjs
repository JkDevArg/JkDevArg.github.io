// Convierte en imagenes las fuentes de las ilustraciones de los articulos.
//
//   npm run render                  -> todas
//   npm run render -- vpc-segura    -> solo las de una carpeta
//
// Fuentes (en ilustraciones/<articulo>/):
//   *.html  Diagrama: HTML con un SVG adentro. Tamano con <meta name="size" content="1200x700">.
//   *.term  Captura de terminal: la salida REAL de los comandos, tal cual se copio
//           de la consola. Primera linea opcional "# titulo: ..." para la ventana.
//
// Salida: src/assets/blog/<articulo>/<nombre>.png, a doble resolucion y con
// fondo transparente, para usarla en el Markdown del articulo:
//   ![Texto alternativo](../../assets/blog/<articulo>/<nombre>.png)
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';

const ORIGEN = 'ilustraciones';
const DESTINO = 'src/assets/blog';
const solo = process.argv.slice(2).filter((a) => !a.startsWith('--'));

const navegador = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!navegador) {
  console.error('No encontre Chrome ni Edge. Indica la ruta con CHROME_PATH=...');
  process.exit(1);
}

const url = (p) => pathToFileURL(resolve(p)).href;
// Fuentes del propio blog, para que las imagenes usen la misma tipografia.
export const FUENTES = `
  @font-face { font-family: I; src: url(${url('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')}) format('woff2'); font-weight: 100 900; }
  @font-face { font-family: M; src: url(${url('node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2')}) format('woff2'); font-weight: 100 800; }`;

// Estilo comun de los diagramas: los .html lo reciben donde ponen /*BASE*/.
// Fondo oscuro siempre (como los bloques de codigo), para que se lea igual en
// el modo claro y en el oscuro del blog.
const BASE = `${FUENTES}
  html, body { margin: 0; background: transparent; }
  .lienzo { margin: 24px; border-radius: 16px; background: #0f1420; border: 1px solid #232a38; overflow: hidden; }
  svg { display: block; font-family: I, sans-serif; }
  svg .titulo { font: 700 22px I, sans-serif; fill: #f3f5f8; }
  svg .sub { font: 500 14px I, sans-serif; fill: #8b93a3; }
  svg .t { font: 600 15px I, sans-serif; fill: #e8eaf0; }
  svg .tc { font: 500 13px I, sans-serif; fill: #a1a8b6; }
  svg .m { font: 500 12.5px M, monospace; fill: #c7ccd6; }
  svg .etq { font: 600 11px M, monospace; letter-spacing: .08em; text-transform: uppercase; }
  svg .caja { fill: #151b28; stroke: #2b3344; stroke-width: 1.5; }
  svg .zona { fill: none; stroke: #2b3344; stroke-width: 1.5; stroke-dasharray: 6 5; }
  svg .flecha { fill: none; stroke: #7c8493; stroke-width: 2; }
  svg .bien { stroke: #4ade80; } svg .mal { stroke: #f87171; } svg .aws { stroke: #ff9900; } svg .acento { stroke: #22d3ee; }
  svg .f-bien { fill: #4ade80; } svg .f-mal { fill: #f87171; } svg .f-aws { fill: #ff9900; } svg .f-acento { fill: #22d3ee; } svg .f-gris { fill: #7c8493; }`;

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Colorea cada linea de la terminal segun lo que es.
function linea(l) {
  const e = esc(l);
  if (/^\$ /.test(l)) return `<div class="cmd"><span class="p">$</span> ${esc(l.slice(2))}</div>`;
  if (/^\s*#/.test(l)) return `<div class="com">${e}</div>`;
  if (/→\s*PERMITIDO|\bPERMITIDO\b/.test(l) && !/DENEGADO/.test(l)) return `<div class="ok">${e}</div>`;
  if (/AccessDenied|not authorized|DENEGADO|InvalidClientTokenId|Forbidden|denied/i.test(l)) return `<div class="err">${e}</div>`;
  if (/^\s*[{}\[\]"]/.test(l)) return `<div class="json">${e}</div>`;
  return `<div>${e || '&nbsp;'}</div>`;
}

function htmlTerminal(texto) {
  let titulo = 'Terminal';
  const lineas = texto.replace(/\r/g, '').split('\n');
  if (/^#\s*titulo:/i.test(lineas[0])) titulo = lineas.shift().replace(/^#\s*titulo:\s*/i, '');
  while (lineas.length && !lineas.at(-1).trim()) lineas.pop();
  return `<!doctype html><html><head><meta charset="utf-8"><style>${FUENTES}
    html, body { margin: 0; background: transparent; }
    .win { margin: 24px; width: 1040px; border-radius: 14px; overflow: hidden; background: #121722;
      border: 1px solid #262d3b; box-shadow: 0 20px 50px -20px rgba(0,0,0,.6); }
    .bar { display: flex; align-items: center; gap: 8px; padding: 12px 16px; background: #171d2a; border-bottom: 1px solid #262d3b;
      font: 500 13px/1 I, sans-serif; color: #8b93a3; }
    .bar i { width: 12px; height: 12px; border-radius: 50%; display: inline-block; }
    .bar span { margin-left: 10px; }
    pre { margin: 0; padding: 18px 20px 20px; font: 400 14px/1.65 M, monospace; color: #d7dbe3; white-space: pre-wrap; word-break: break-word; }
    .cmd { color: #f3f5f8; } .p { color: #22d3ee; font-weight: 700; }
    .com { color: #6b7385; } .ok { color: #4ade80; } .err { color: #f87171; } .json { color: #c3c9d4; }
  </style></head><body><div class="win"><div class="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>${esc(titulo)}</span></div>
  <pre>${lineas.map(linea).join('')}</pre></div></body></html>`;
}

async function capturar(html, salida, ancho, alto) {
  const dir = await mkdtemp(join(tmpdir(), 'render-'));
  const pagina = join(dir, 'p.html');
  const png = join(dir, 'p.png');
  await writeFile(pagina, html);
  await promisify(execFile)(navegador, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--allow-file-access-from-files', `--user-data-dir=${join(dir, 'perfil')}`, '--default-background-color=00000000',
    `--window-size=${ancho},${alto}`, '--force-device-scale-factor=2', '--virtual-time-budget=3000',
    `--screenshot=${png}`, pathToFileURL(pagina).href,
  ], { timeout: 60_000 });
  // Recorta el espacio transparente sobrante (la ventana del navegador es mas alta que el contenido).
  await sharp(png).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).png({ compressionLevel: 9 }).toFile(salida);
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}

if (!existsSync(ORIGEN)) {
  console.log(`No hay carpeta ${ORIGEN}/.`);
  process.exit(0);
}
for (const articulo of await readdir(ORIGEN)) {
  if (solo.length && !solo.includes(articulo)) continue;
  await mkdir(join(DESTINO, articulo), { recursive: true });
  for (const f of await readdir(join(ORIGEN, articulo))) {
    const fuente = join(ORIGEN, articulo, f);
    const nombre = f.replace(/\.(html|term)$/, '');
    const salida = join(DESTINO, articulo, `${nombre}.png`);
    if (f.endsWith('.term')) {
      await capturar(htmlTerminal(await readFile(fuente, 'utf8')), salida, 1100, 2400);
    } else if (f.endsWith('.html')) {
      let html = await readFile(fuente, 'utf8');
      const [ancho, alto] = (html.match(/<meta name="size" content="(\d+)x(\d+)"/) ?? [0, 1200, 700]).slice(1).map(Number);
      html = html.replace('/*BASE*/', BASE);
      await capturar(html, salida, ancho, alto + 200);
    } else continue;
    console.log(`  ${salida}`);
  }
}
