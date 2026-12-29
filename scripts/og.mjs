// Genera las imagenes para compartir (Open Graph, 1200x630): una general y una
// por articulo, con su titulo y la nube. Es lo que se ve al pegar el enlace en
// LinkedIn, WhatsApp, Telegram o X.
//
//   npm run og               -> las que faltan
//   npm run og -- --todas    -> todas otra vez (si cambiaste un titulo)
//
// Usa Chrome o Edge en modo sin ventana (no instala nada). Las imagenes van a
// public/og/ y se suben con el resto del codigo.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';

const AUTOR = 'Joaquin Centurion';
const CARGO = 'Cybersecurity Specialist & Solutions Architect';
const WEB = 'jkdevarg-github-io.pages.dev';
const NUBES = {
  aws: ['AWS', '#ff9900'],
  gcp: ['Google Cloud', '#4c8bf5'],
  azure: ['Azure', '#2f8fe0'],
  multicloud: ['Multi-cloud', '#a78bfa'],
  general: ['Seguridad', '#22c55e'],
};

const todas = process.argv.includes('--todas');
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
const SANS = url('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');
const MONO = url('node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2');
const ICONO = url('public/favicon.svg');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const html = ({ kicker, color, titulo, sub }) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><style>
  @font-face { font-family: I; src: url(${SANS}) format('woff2'); font-weight: 100 900; }
  @font-face { font-family: M; src: url(${MONO}) format('woff2'); font-weight: 100 800; }
  html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #0b0d12; }
  body { position: relative; font-family: I, sans-serif; color: #e8eaf0; }
  .glow { position: absolute; inset: 0;
    background: radial-gradient(40rem 22rem at 8% 0%, ${color}33, transparent 70%),
                radial-gradient(36rem 22rem at 100% 100%, rgba(99,102,241,.22), transparent 70%); }
  .grid { position: absolute; inset: 0; opacity: .5;
    background-image: linear-gradient(rgba(255,255,255,.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.04) 1px, transparent 1px);
    background-size: 40px 40px; }
  .bar { position: absolute; left: 0; top: 0; bottom: 0; width: 10px; background: ${color}; }
  .wrap { position: absolute; inset: 0; padding: 64px 80px 60px 90px; display: flex; flex-direction: column; }
  .kicker { display: inline-flex; align-items: center; gap: 12px; align-self: flex-start; padding: 8px 16px; border-radius: 999px;
    border: 2px solid ${color}88; background: ${color}22; font: 600 22px/1 M, monospace; letter-spacing: .04em; }
  .kicker i { width: 12px; height: 12px; border-radius: 50%; background: ${color}; }
  h1 { margin: auto 0 0; font-size: ${'${size}'}px; line-height: 1.12; letter-spacing: -.03em; font-weight: 800; max-width: 1000px; }
  .sub { margin-top: 22px; font-size: 26px; color: #a1a8b6; max-width: 980px; line-height: 1.4; }
  .foot { display: flex; align-items: center; justify-content: space-between; margin-top: 40px; padding-top: 26px; border-top: 2px solid #1f2430; }
  .who { display: flex; align-items: center; gap: 16px; }
  .who img { width: 52px; height: 52px; }
  .who b { display: block; font-size: 24px; }
  .who span { display: block; font-size: 18px; color: #a1a8b6; margin-top: 2px; }
  .web { font: 500 22px/1 M, monospace; color: #22d3ee; }
</style></head><body>
  <div class="glow"></div><div class="grid"></div><div class="bar"></div>
  <div class="wrap">
    <div class="kicker"><i></i>${esc(kicker)}</div>
    <h1>${esc(titulo)}</h1>
    ${sub ? `<p class="sub">${esc(sub)}</p>` : ''}
    <div class="foot">
      <div class="who"><img src="${ICONO}" alt=""><div><b>${AUTOR}</b><span>${CARGO}</span></div></div>
      <div class="web">${WEB}</div>
    </div>
  </div>
</body></html>`;

// Tamano del titulo segun su largo, para que no se salga.
const tamano = (t) => (t.length > 90 ? 48 : t.length > 60 ? 56 : t.length > 35 ? 66 : 78);

async function render(datos, salida) {
  const dir = await mkdtemp(join(tmpdir(), 'og-'));
  const pagina = join(dir, 'og.html');
  const png = join(dir, 'og.png');
  await writeFile(pagina, html(datos).replace('${size}', String(tamano(datos.titulo))));
  await promisify(execFile)(navegador, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--allow-file-access-from-files', `--user-data-dir=${join(dir, 'perfil')}`,
    '--window-size=1200,630', '--force-device-scale-factor=1', '--virtual-time-budget=3000',
    `--screenshot=${png}`, pathToFileURL(pagina).href,
  ], { timeout: 60_000 });
  await sharp(png).resize(1200, 630, { fit: 'cover', position: 'top' }).jpeg({ quality: 86, mozjpeg: true }).toFile(salida);
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  console.log(`  ${salida}`);
}

await mkdir('public/og', { recursive: true });

if (todas || !existsSync('public/og/default.jpg')) {
  await render(
    { kicker: 'AWS · Google Cloud · Azure', color: '#22d3ee', titulo: 'Seguridad en la nube, desde la práctica', sub: 'IAM, configuraciones inseguras y pentesting, con el material de mis charlas.' },
    'public/og/default.jpg',
  );
}

// Paginas fijas con imagen propia (la pagina la usa con image="/og/<id>.jpg").
const PAGINAS = [
  {
    id: 'herramientas',
    kicker: 'AWS · Google Cloud · Azure · Open source',
    color: '#a78bfa',
    titulo: 'Caja de herramientas de seguridad en la nube',
    sub: 'Para qué sirve cada servicio y herramienta, en una línea, por nube y categoría.',
  },
  {
    id: 'videos',
    kicker: 'Videos · En vivo',
    color: '#f43f5e',
    titulo: 'Laboratorios de seguridad en la nube, en video',
    sub: 'Los laboratorios del blog paso a paso, en YouTube y en directo.',
  },
  {
    id: 'charlas',
    kicker: 'Charlas · Capacitaciones',
    color: '#22c55e',
    titulo: 'Charlas y capacitaciones de seguridad en la nube',
    sub: 'Cada charla con sus slides, la grabación y el artículo que la amplía.',
  },
  {
    id: 'memoria',
    kicker: 'Juego · Memoria',
    color: '#facc15',
    titulo: '¿Sabes para qué sirve cada servicio de la nube?',
    sub: 'Empareja servicios de AWS, Google Cloud y Azure con lo que hacen.',
  },
];
for (const { id, ...datos } of PAGINAS) {
  const salida = `public/og/${id}.jpg`;
  if (todas || !existsSync(salida)) await render(datos, salida);
}

const campo = (fm, k) => fm.match(new RegExp(`^${k}:\\s*(.+?)\\s*$`, 'm'))?.[1]?.replace(/^['"]|['"]$/g, '');
for (const archivo of (await readdir('src/content/posts')).filter((f) => f.endsWith('.md'))) {
  const id = archivo.replace(/\.md$/, '');
  const salida = `public/og/${id}.jpg`;
  if (!todas && existsSync(salida)) continue;
  const fm = (await readFile(`src/content/posts/${archivo}`, 'utf8')).match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const [kicker, color] = NUBES[campo(fm, 'cloud')] ?? NUBES.general;
  await render({ kicker, color, titulo: campo(fm, 'title') ?? id }, salida);
}
