// Cinematica 3D de "Sobre mi" (Three.js). Se carga en diferido desde
// src/components/CinematicaNubes.astro solo cuando la escena entra en pantalla.
//
// Guion (segundos):
//   0.0 - 3.2  la camara llega a una computadora; la terminal escribe sola
//   3.2 - 4.6  la camara empuja hacia la pantalla; destello
//   4.6 - 8.6  dentro: aparecen las nubes (AWS, Google Cloud, Azure), se
//              conectan al nucleo y empiezan a viajar paquetes
//   8.6 -      reposo: balanceo suave y paralaje con el cursor
//
// Todo se dibuja con geometria propia y texturas de <canvas>: no se descarga
// ningun modelo ni imagen de terceros.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const T = { llegada: 3.2, empuje: 4.6, flashSube: 4.15, flashBaja: 5.5, nucleo: 4.8, nubes: 5.2, lineas: 6.4, paquetes: 7.1, reposo: 8.6 };

const NUBES = [
  { nombre: 'AWS', color: '#ff9900', pos: new THREE.Vector3(-6.4, 1.9, -1.6) },
  { nombre: 'Google Cloud', color: '#4c8bf5', pos: new THREE.Vector3(0.3, 4.4, -4.8) },
  { nombre: 'Azure', color: '#2f8fe0', pos: new THREE.Vector3(6.6, 1.2, -1.2) },
];
const CIAN = new THREE.Color('#22d3ee');
const FONDO = '#05070c';

const LINEAS = [
  { txt: 'xampl3@lab:~$ ssh nube.lab', color: '#67e8f9' },
  { txt: '[ ok ] llave verificada', color: '#86efac' },
  { txt: '[ ok ] acceso concedido', color: '#86efac' },
  { txt: '', color: '#67e8f9' },
  { txt: 'xampl3@nube:~$ ./entrar --a aws,gcp,azure', color: '#67e8f9' },
  { txt: '> abriendo la nube...', color: '#fde68a' },
];

// ---------- utilidades ----------
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const prog = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const easeIn = (x: number) => x * x * x;
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeBack = (x: number) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return x <= 0 ? 0 : 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
};

function texturaBrillo() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function brillo(tex: THREE.Texture, color: THREE.ColorRepresentation, escala: number, opacidad = 1) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity: opacidad, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  s.scale.setScalar(escala);
  return s;
}

function etiqueta(texto: string, color: string, fuente: string) {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.font = `700 54px ${fuente}`;
  const w = g.measureText(texto).width;
  // pastilla oscura con borde del color de la nube: se lee sobre cualquier fondo
  const ancho = w + 96, x0 = (640 - ancho) / 2;
  g.beginPath();
  g.roundRect(x0, 18, ancho, 92, 46);
  g.fillStyle = 'rgba(5, 7, 12, 0.78)';
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = color;
  g.stroke();
  g.fillStyle = color;
  g.beginPath();
  g.arc(x0 + 40, 64, 11, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.textBaseline = 'middle';
  g.fillText(texto, x0 + 64, 67);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Siempre encima (sin prueba de profundidad) y sin niebla ni tono: ninguna se apaga.
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }),
  );
  s.renderOrder = 10;
  s.scale.set(4.4, 0.88, 1);
  return s;
}

// ---------- la escena ----------
export interface Cinematica {
  repetir(): void;
  saltar(): void;
  destruir(): void;
}

export function iniciar(
  contenedor: HTMLElement,
  opciones: { reducido: boolean; flash: HTMLElement; alCambiarFase: (fase: 'intro' | 'reposo') => void },
): Cinematica {
  const estilos = getComputedStyle(document.body);
  const mono = estilos.getPropertyValue('--ff-mono').trim() || 'monospace';
  const sans = estilos.fontFamily || 'sans-serif';

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(FONDO);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  contenedor.prepend(renderer.domElement);

  const escena = new THREE.Scene();
  escena.fog = new THREE.FogExp2(FONDO, 0.032);
  const camara = new THREE.PerspectiveCamera(45, 16 / 9, 0.05, 200);
  const brilloTex = texturaBrillo();

  // Luz
  escena.add(new THREE.HemisphereLight('#9fb4ff', '#0b0d12', 0.55));
  const clave = new THREE.DirectionalLight('#ffffff', 1.4);
  clave.position.set(7, 8, 9);
  escena.add(clave);
  const contra = new THREE.DirectionalLight('#a78bfa', 1.2);
  contra.position.set(5, 4, -8);
  escena.add(contra);

  // Suelo de neon y estrellas (compartidos por las dos partes)
  const rejilla = new THREE.GridHelper(140, 140, CIAN, '#1c2433');
  const matRejilla = rejilla.material as THREE.Material;
  matRejilla.transparent = true;
  matRejilla.opacity = 0.32;
  escena.add(rejilla);

  const nEstrellas = 1400;
  const posEstrellas = new Float32Array(nEstrellas * 3);
  for (let i = 0; i < nEstrellas; i++) {
    const r = 35 + Math.random() * 55;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(Math.random() * 1.6 - 0.6);
    posEstrellas.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)], i * 3);
  }
  const geoEstrellas = new THREE.BufferGeometry();
  geoEstrellas.setAttribute('position', new THREE.BufferAttribute(posEstrellas, 3));
  const estrellas = new THREE.Points(
    geoEstrellas,
    new THREE.PointsMaterial({ color: '#a9bbdc', size: 0.16, transparent: true, opacity: 0.85, depthWrite: false, fog: false }),
  );
  escena.add(estrellas);

  // ---------- Parte 1: la computadora ----------
  const pc = new THREE.Group();
  escena.add(pc);
  const metal = new THREE.MeshStandardMaterial({ color: '#1b2130', roughness: 0.45, metalness: 0.55 });
  const metalOscuro = new THREE.MeshStandardMaterial({ color: '#121722', roughness: 0.6, metalness: 0.4 });

  const cuerpo = new THREE.Mesh(new RoundedBoxGeometry(3.4, 2.6, 2.0, 4, 0.18), metal);
  cuerpo.position.set(0, 1.75, -0.85);
  pc.add(cuerpo);
  const marco = new THREE.Mesh(new RoundedBoxGeometry(3.05, 2.25, 0.08, 2, 0.04), metalOscuro);
  marco.position.set(0, 1.8, 0.14);
  pc.add(marco);

  // Pantalla: terminal dibujada en un canvas
  const lienzoTerm = document.createElement('canvas');
  lienzoTerm.width = 1024;
  lienzoTerm.height = 732;
  const gTerm = lienzoTerm.getContext('2d')!;
  const texTerm = new THREE.CanvasTexture(lienzoTerm);
  texTerm.colorSpace = THREE.SRGBColorSpace;
  texTerm.anisotropy = 4;
  const pantalla = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.0), new THREE.MeshBasicMaterial({ map: texTerm, toneMapped: false }));
  pantalla.position.set(0, 1.8, 0.19);
  pc.add(pantalla);
  const resplandor = brillo(brilloTex, CIAN, 7, 0.16);
  resplandor.position.set(0, 1.8, 0.5);
  pc.add(resplandor);
  const luzPantalla = new THREE.PointLight(CIAN, 6, 9, 1.6);
  luzPantalla.position.set(0, 1.6, 1.6);
  pc.add(luzPantalla);

  const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 12), new THREE.MeshBasicMaterial({ color: '#4ade80' }));
  led.position.set(1.32, 0.71, 0.2);
  pc.add(led);
  const cuello = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.36, 20), metalOscuro);
  cuello.position.set(0, 0.29, -0.85);
  pc.add(cuello);
  const base = new THREE.Mesh(new RoundedBoxGeometry(1.7, 0.12, 1.15, 2, 0.05), metal);
  base.position.set(0, 0.06, -0.85);
  pc.add(base);

  // Teclado con teclas que se iluminan en ola
  const teclado = new THREE.Group();
  teclado.position.set(0, 0.07, 1.35);
  teclado.rotation.x = -0.05;
  pc.add(teclado);
  teclado.add(new THREE.Mesh(new RoundedBoxGeometry(3.3, 0.14, 1.1, 2, 0.05), metal));
  const filas = 4, cols = 14;
  const teclas = new THREE.InstancedMesh(
    new RoundedBoxGeometry(0.18, 0.07, 0.18, 1, 0.025),
    // Sin iluminacion: el color de cada tecla (setColorAt) es su brillo.
    new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    filas * cols,
  );
  const m = new THREE.Matrix4();
  for (let f = 0; f < filas; f++)
    for (let c = 0; c < cols; c++) {
      m.makeTranslation(-1.43 + c * 0.22, 0.09, -0.36 + f * 0.24);
      teclas.setMatrixAt(f * cols + c, m);
      teclas.setColorAt(f * cols + c, new THREE.Color(0, 0, 0));
    }
  teclado.add(teclas);
  const colorTecla = new THREE.Color();

  let ultimoTexto = '';
  function dibujarTerminal(t: number, reloj: number) {
    const total = Math.max(0, Math.floor((t - 0.35) * 42));
    const cursor = Math.floor(reloj * 2.2) % 2 === 0;
    const clave = `${total}|${cursor}`;
    if (clave === ultimoTexto) return;
    ultimoTexto = clave;
    const g = gTerm, W = lienzoTerm.width, H = lienzoTerm.height;
    const fondo = g.createLinearGradient(0, 0, 0, H);
    fondo.addColorStop(0, '#04151d');
    fondo.addColorStop(1, '#020b10');
    g.fillStyle = fondo;
    g.fillRect(0, 0, W, H);
    // barra de titulo
    g.fillStyle = '#0b2531';
    g.fillRect(0, 0, W, 58);
    ['#f87171', '#fbbf24', '#4ade80'].forEach((col, i) => {
      g.fillStyle = col;
      g.beginPath();
      g.arc(34 + i * 30, 29, 9, 0, Math.PI * 2);
      g.fill();
    });
    g.font = `500 26px ${mono}`;
    g.fillStyle = '#7dd3fc';
    g.textBaseline = 'middle';
    g.fillText('terminal — laboratorio', 140, 30);
    // texto que se escribe
    g.font = `500 40px ${mono}`;
    g.textBaseline = 'alphabetic';
    let quedan = total, y = 128, ultX = 48, ultY = 128;
    for (const l of LINEAS) {
      if (quedan <= 0) break;
      const parte = l.txt.slice(0, quedan);
      quedan -= l.txt.length + 1;
      g.fillStyle = l.color;
      g.shadowColor = l.color;
      g.shadowBlur = 14;
      g.fillText(parte, 48, y);
      ultX = 48 + g.measureText(parte).width;
      ultY = y;
      y += 66;
    }
    g.shadowBlur = 0;
    if (cursor) {
      g.fillStyle = '#67e8f9';
      g.fillRect(ultX + 6, ultY - 32, 20, 40);
    }
    // lineas de barrido y vineta
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let yy = 0; yy < H; yy += 4) g.fillRect(0, yy, W, 1.5);
    const v = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.85);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    texTerm.needsUpdate = true;
  }

  // ---------- Parte 2: las nubes ----------
  const mundo = new THREE.Group();
  mundo.visible = false;
  escena.add(mundo);

  const nucleo = new THREE.Group();
  nucleo.position.set(0, 0.6, 0);
  mundo.add(nucleo);
  const nucleoAlambre = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(0.95, 1)),
    new THREE.LineBasicMaterial({ color: CIAN, transparent: true, opacity: 0.9 }),
  );
  const nucleoSolido = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.5, 0),
    new THREE.MeshStandardMaterial({ color: '#0e7490', emissive: CIAN, emissiveIntensity: 1.2, flatShading: true }),
  );
  const anillo = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.018, 8, 96), new THREE.MeshBasicMaterial({ color: CIAN, transparent: true, opacity: 0.7 }));
  anillo.rotation.x = Math.PI / 2.4;
  const anillo2 = anillo.clone();
  anillo2.rotation.set(Math.PI / 1.7, 0.5, 0);
  nucleo.add(nucleoAlambre, nucleoSolido, anillo, anillo2, brillo(brilloTex, CIAN, 5, 0.55));

  const geoBola = new THREE.IcosahedronGeometry(1, 2);
  const BOLAS: [number, number, number, number][] = [
    [0, 0, 0, 1.15], [1.05, -0.15, 0.1, 0.85], [-1.05, -0.2, 0, 0.8], [0.45, 0.55, -0.1, 0.8],
    [-0.5, 0.45, 0.15, 0.72], [1.75, -0.38, 0, 0.55], [-1.75, -0.42, 0, 0.5], [0, -0.32, 0.55, 0.75],
  ];

  const nubes = NUBES.map((n, i) => {
    const c = new THREE.Color(n.color);
    const g = new THREE.Group();
    g.position.copy(n.pos);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff').lerp(c, 0.2),
      emissive: c,
      emissiveIntensity: 0.28,
      roughness: 0.55,
      flatShading: true,
    });
    const bolas = new THREE.Group();
    for (const [x, y, z, r] of BOLAS) {
      const b = new THREE.Mesh(geoBola, mat);
      b.position.set(x, y, z);
      b.scale.setScalar(r);
      bolas.add(b);
    }
    g.add(bolas);
    const halo = brillo(brilloTex, c, 8, 0.55);
    g.add(halo);

    // anillo de particulas alrededor de la nube
    const nP = 140;
    const pp = new Float32Array(nP * 3);
    for (let k = 0; k < nP; k++) {
      const a = (k / nP) * Math.PI * 2;
      const r = 2.6 + Math.random() * 0.5;
      pp.set([Math.cos(a) * r, (Math.random() - 0.5) * 0.35, Math.sin(a) * r * 0.55], k * 3);
    }
    const gp = new THREE.BufferGeometry();
    gp.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    const particulas = new THREE.Points(
      gp,
      new THREE.PointsMaterial({ color: c, size: 0.07, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    particulas.rotation.x = 0.25;
    g.add(particulas);

    const rotulo = etiqueta(n.nombre, n.color, sans);
    rotulo.position.set(0, -1.85, 0.4);
    g.add(rotulo);
    mundo.add(g);

    // conexion con el nucleo
    const medio = nucleo.position.clone().lerp(n.pos, 0.5).add(new THREE.Vector3(0, 1.8, 0.8));
    const curva = new THREE.QuadraticBezierCurve3(nucleo.position.clone(), medio, n.pos.clone().add(new THREE.Vector3(0, -0.6, 0)));
    const puntos = curva.getPoints(80);
    const geoLinea = new THREE.BufferGeometry().setFromPoints(puntos);
    geoLinea.setDrawRange(0, 0);
    const linea = new THREE.Line(geoLinea, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.75 }));
    mundo.add(linea);
    const paquetes = [0, 1, 2].map(() => {
      const s = brillo(brilloTex, c, 0.6, 1);
      s.visible = false;
      mundo.add(s);
      return s;
    });
    return { g, bolas, halo, particulas, rotulo, linea, curva, paquetes, base: n.pos.clone(), i };
  });

  // ---------- camara ----------
  const A0 = new THREE.Vector3(5.8, 3.9, 10.5), A1 = new THREE.Vector3(0, 1.8, 6.2), A2 = new THREE.Vector3(0, 1.8, 1.42);
  const mA0 = new THREE.Vector3(0, 1.2, 0), mA1 = new THREE.Vector3(0, 1.8, 0);
  const C0 = new THREE.Vector3(0, 0.4, 27), C1 = new THREE.Vector3(0, 1.4, 15.5), mC = new THREE.Vector3(0, 1.4, -1.2);
  const pos = new THREE.Vector3(), mira = new THREE.Vector3(), tmp = new THREE.Vector3();
  let alejamiento = 1; // mas lejos en pantallas estrechas
  const raton = { x: 0, y: 0, sx: 0, sy: 0 };

  function camaraEn(t: number, reloj: number) {
    // en movil la escena se ve desde mas lejos para que quepa; al entrar a la
    // pantalla ese alejamiento se deshace poco a poco (sin saltos).
    // La computadora es estrecha: le basta la mitad del alejamiento extra.
    const factorPc = 1 + (alejamiento - 1) * 0.5;
    let factor = alejamiento;
    if (t < T.llegada) {
      const p = easeInOut(prog(t, 0, T.llegada));
      pos.lerpVectors(A0, A1, p);
      pos.y += Math.sin(p * Math.PI) * 1.2;
      mira.lerpVectors(mA0, mA1, p);
      factor = factorPc;
    } else if (t < T.empuje) {
      const p = easeIn(prog(t, T.llegada, T.empuje));
      pos.lerpVectors(A1, A2, p);
      mira.copy(mA1);
      factor = factorPc + (1 - factorPc) * clamp(p * 1.6);
    } else {
      pos.lerpVectors(C0, C1, easeOut(prog(t, T.empuje, T.reposo)));
      mira.copy(mC);
      // balanceo suave en reposo
      const r = clamp((t - T.reposo) / 2);
      if (r > 0) {
        tmp.subVectors(pos, mira).applyAxisAngle(THREE.Object3D.DEFAULT_UP, Math.sin(reloj * 0.16) * 0.32 * r);
        pos.copy(mira).add(tmp);
        pos.y += Math.sin(reloj * 0.23) * 0.5 * r;
      }
    }
    pos.sub(mira).multiplyScalar(factor).add(mira);
    pos.x += raton.sx * 1.3;
    pos.y += raton.sy * 0.7;
    camara.position.copy(pos);
    camara.lookAt(mira);
  }

  // ---------- estado ----------
  let t = 0, reloj = 0, ultimo = 0, raf = 0, visible = true, fase: 'intro' | 'reposo' | null = null;
  const reducido = opciones.reducido;
  if (reducido) t = T.reposo + 3;

  function actualizar(dt: number) {
    if (!reducido) {
      t += dt;
      reloj += dt;
    }
    raton.sx += (raton.x - raton.sx) * Math.min(1, dt * 3);
    raton.sy += (raton.y - raton.sy) * Math.min(1, dt * 3);

    const dentro = t >= T.empuje;
    pc.visible = !dentro;
    mundo.visible = dentro;
    rejilla.position.y = dentro ? -3.2 : 0;
    estrellas.rotation.y = reloj * 0.01;

    // destello al atravesar la pantalla
    const f = t < T.empuje ? easeIn(prog(t, T.flashSube, T.empuje)) : 1 - easeOut(prog(t, T.empuje, T.flashBaja));
    opciones.flash.style.opacity = reducido ? '0' : f.toFixed(3);

    if (!dentro) {
      dibujarTerminal(t, reloj);
      for (let k = 0; k < filas * cols; k++) {
        const ola = Math.max(0, Math.sin(reloj * 3 - (k % cols) * 0.45 - Math.floor(k / cols) * 0.6));
        colorTecla.copy(CIAN).multiplyScalar(0.08 + ola * 0.75);
        teclas.setColorAt(k, colorTecla);
      }
      teclas.instanceColor!.needsUpdate = true;
      led.visible = Math.floor(reloj * 1.5) % 2 === 0;
      resplandor.material.opacity = 0.15 + Math.sin(reloj * 6) * 0.02;
    } else {
      const sn = easeBack(prog(t, T.nucleo, T.nucleo + 0.8));
      nucleo.scale.setScalar(Math.max(0.001, sn));
      nucleoAlambre.rotation.set(reloj * 0.3, reloj * 0.45, 0);
      nucleoSolido.rotation.set(-reloj * 0.5, reloj * 0.2, 0);
      anillo.rotation.z = reloj * 0.6;
      anillo2.rotation.z = -reloj * 0.45;

      for (const n of nubes) {
        const ini = T.nubes + n.i * 0.35;
        const e = easeBack(prog(t, ini, ini + 0.9));
        n.g.scale.setScalar(Math.max(0.001, e));
        n.g.position.copy(n.base);
        n.g.position.y += Math.sin(reloj * 0.8 + n.i * 2) * 0.18;
        n.bolas.rotation.y = Math.sin(reloj * 0.3 + n.i) * 0.25;
        n.particulas.rotation.y = reloj * (0.25 + n.i * 0.07);
        n.rotulo.material.opacity = prog(t, ini + 0.5, ini + 1.2);
        const pl = easeInOut(prog(t, T.lineas + n.i * 0.2, T.lineas + n.i * 0.2 + 0.9));
        n.linea.geometry.setDrawRange(0, Math.floor(81 * pl));
        const activos = t >= T.paquetes;
        n.paquetes.forEach((s, k) => {
          s.visible = activos;
          if (activos) s.position.copy(n.curva.getPointAt((reloj * 0.32 + k / 3 + n.i * 0.13) % 1));
        });
      }
    }

    camaraEn(t, reloj);

    const nuevaFase = t >= T.reposo ? 'reposo' : 'intro';
    if (nuevaFase !== fase) {
      fase = nuevaFase;
      opciones.alCambiarFase(fase);
    }
  }

  function cuadro(ahora: number) {
    const dt = ultimo ? Math.min((ahora - ultimo) / 1000, 0.05) : 0;
    ultimo = ahora;
    actualizar(dt);
    renderer.render(escena, camara);
    raf = visible && !reducido ? requestAnimationFrame(cuadro) : 0;
  }
  function arrancar() {
    if (raf || reducido) return;
    ultimo = 0;
    raf = requestAnimationFrame(cuadro);
  }
  function parar() {
    cancelAnimationFrame(raf);
    raf = 0;
  }
  function pintarUnaVez() {
    actualizar(0);
    renderer.render(escena, camara);
  }

  function ajustar() {
    const w = contenedor.clientWidth, h = contenedor.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camara.aspect = w / h;
    alejamiento = camara.aspect < 1.6 ? 1 + (1.6 - camara.aspect) * 1.3 : 1;
    camara.updateProjectionMatrix();
    if (reducido || !raf) pintarUnaVez();
  }
  const ro = new ResizeObserver(ajustar);
  ro.observe(contenedor);

  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting && document.visibilityState === 'visible';
    if (visible) arrancar();
    else parar();
  });
  io.observe(contenedor);
  const alCambiarVisibilidad = () => {
    visible = document.visibilityState === 'visible';
    if (visible) arrancar();
    else parar();
  };
  document.addEventListener('visibilitychange', alCambiarVisibilidad);

  const alMoverRaton = (e: PointerEvent) => {
    if (reducido) return;
    const r = contenedor.getBoundingClientRect();
    raton.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    raton.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
  };
  const alSalirRaton = () => {
    raton.x = 0;
    raton.y = 0;
  };
  contenedor.addEventListener('pointermove', alMoverRaton, { passive: true });
  contenedor.addEventListener('pointerleave', alSalirRaton);

  ajustar();
  if (reducido) pintarUnaVez();
  else arrancar();

  return {
    repetir() {
      if (reducido) return;
      t = 0;
      ultimoTexto = '';
      arrancar();
    },
    saltar() {
      if (t < T.reposo) t = T.reposo;
      if (reducido) pintarUnaVez();
    },
    destruir() {
      parar();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', alCambiarVisibilidad);
      contenedor.removeEventListener('pointermove', alMoverRaton);
      contenedor.removeEventListener('pointerleave', alSalirRaton);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
