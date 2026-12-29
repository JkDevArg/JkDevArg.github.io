// Datos globales del blog. Cambiar aqui se refleja en cabecera, pie, SEO,
// RSS y datos estructurados.

export const SITE = {
  url: 'https://jkdevarg-github-io.pages.dev', // sin "/" final. Si conectas un dominio propio, cambialo aqui.
  repo: 'https://github.com/JkDevArg/JkDevArg.github.io', // para el enlace "Editar en GitHub"
  author: 'Joaquin Centurion',
  role: 'Cybersecurity Specialist & Solutions Architect',
  title: 'Joaquin Centurion',
  tagline: 'Seguridad en la nube: AWS, Google Cloud y Azure',
  // Texto bajo el titulo en Google y al compartir: hasta ~155 caracteres.
  description:
    'Blog de Joaquin Centurion sobre seguridad en la nube: IAM, configuraciones, pentesting y buenas prácticas en AWS, Google Cloud y Azure.',
  lang: 'es',
  locale: 'es_PE',
  ogImage: '/og/default.jpg',
};

// Nubes = categorias. La clave es la que va en el campo `cloud` de cada articulo
// y en la URL (/categoria/aws/).
export const CLOUDS = {
  aws: { label: 'AWS', name: 'Amazon Web Services', color: '#ff9900' },
  gcp: { label: 'Google Cloud', name: 'Google Cloud', color: '#4c8bf5' },
  azure: { label: 'Azure', name: 'Microsoft Azure', color: '#2f8fe0' },
  multicloud: { label: 'Multi-cloud', name: 'Multi-cloud', color: '#a78bfa' },
  general: { label: 'Seguridad', name: 'Seguridad en general', color: '#22c55e' },
} as const;
export type CloudKey = keyof typeof CLOUDS;
export const CLOUD_KEYS = Object.keys(CLOUDS) as CloudKey[];

export const NAV = [
  { label: 'Blog', href: '/blog/' },
  { label: 'Herramientas', href: '/herramientas/' },
  { label: 'Videos', href: '/videos/' },
  { label: 'Charlas', href: '/charlas/' },
  { label: 'Sobre mí', href: '/sobre-mi/' },
] as const;

// sameAs: perfiles tuyos que Google puede asociar a tu nombre.
// Anade aqui tu LinkedIn personal cuando quieras.
export const SOCIAL = [
  { label: 'GitHub', href: 'https://github.com/JkDevArg', sameAs: true },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/joaquincenturion/', sameAs: true },
  { label: 'YouTube', href: 'https://www.youtube.com/@Ciberseguridadparatodos-z6d', sameAs: true },
  { label: 'HackL4bs', href: 'https://hackl4bs.com/', sameAs: false },
] as const;

// Canales donde haces directos (en vivo). Pon tu usuario y descomenta los que
// uses; se muestran en /videos/. Si la lista queda vacía, esa sección no
// aparece. platform: 'youtube' | 'twitch' | 'kick'.
export const STREAMS: { platform: 'youtube' | 'twitch' | 'kick'; label: string; href: string }[] = [
  { platform: 'youtube', label: 'YouTube', href: 'https://www.youtube.com/@Ciberseguridadparatodos-z6d' },
  // Añade tus otros canales cuando los uses:
  // { platform: 'twitch', label: 'Twitch', href: 'https://www.twitch.tv/TU-CANAL' },
  // { platform: 'kick', label: 'Kick', href: 'https://kick.com/TU-CANAL' },
];
