// Catalogo de la pagina /herramientas/. Breve a proposito: para que sirve cada
// servicio o herramienta, en que categoria entra y, si existe, el articulo del
// blog donde se usa. Para anadir una, agrega un objeto a HERRAMIENTAS.
//
// - `cat`: una clave de CATEGORIAS (define el color y el filtro).
// - `tipo`: 'aws' (servicio de AWS) o 'abierta' (herramienta open source).
// - `post`: slug de un articulo (sin /blog/). Solo se enlaza si esta publicado.

export const CATEGORIAS = {
  deteccion: { label: 'Detección y respuesta', corto: 'Detección' },
  registro: { label: 'Registro y monitoreo', corto: 'Registro' },
  identidad: { label: 'Identidad y acceso', corto: 'Identidad' },
  datos: { label: 'Protección de datos', corto: 'Datos' },
  red: { label: 'Red y perímetro', corto: 'Red' },
  postura: { label: 'Postura y cumplimiento', corto: 'Postura' },
  costos: { label: 'Costos', corto: 'Costos' },
  abiertas: { label: 'Herramientas abiertas', corto: 'Open source' },
} as const;
export type CategoriaKey = keyof typeof CATEGORIAS;

export const TIPOS = {
  aws: 'Servicio de AWS',
  abierta: 'Open source',
} as const;
export type TipoKey = keyof typeof TIPOS;

export interface Herramienta {
  nombre: string;
  cat: CategoriaKey;
  tipo: TipoKey;
  para: string; // para que sirve (una frase)
  uso: string; // cuando usarla / ejemplo (una frase corta)
  post?: string;
}

export const HERRAMIENTAS: Herramienta[] = [
  // Deteccion y respuesta
  { nombre: 'Amazon GuardDuty', cat: 'deteccion', tipo: 'aws', post: 'lab-deteccion-aws-real',
    para: 'Detecta amenazas analizando CloudTrail, VPC Flow Logs y DNS, sin instalar nada.',
    uso: 'Alertas de C2, minería o credenciales usadas desde fuera.' },
  { nombre: 'GuardDuty Runtime Monitoring', cat: 'deteccion', tipo: 'aws',
    para: 'Ve procesos y conexiones dentro de EC2, ECS y EKS mediante un agente.',
    uso: 'Una shell reversa o comandos raros después de un RCE.' },
  { nombre: 'Amazon Detective', cat: 'deteccion', tipo: 'aws',
    para: 'Agrupa la actividad relacionada con un hallazgo y la muestra en una línea de tiempo.',
    uso: '«¿Qué más hizo esta credencial antes y después?»' },
  { nombre: 'Amazon Security Lake', cat: 'deteccion', tipo: 'aws',
    para: 'Centraliza los logs de seguridad en tu cuenta en formato estándar (OCSF).',
    uso: 'Alimentar un SIEM con datos ya normalizados.' },
  { nombre: 'Amazon EventBridge', cat: 'deteccion', tipo: 'aws', post: 'guardduty-hallazgos-de-muestra',
    para: 'Enruta eventos, como un hallazgo, hacia SNS, Lambda u otros destinos.',
    uso: 'Un correo o una remediación automática cuando algo se detecta.' },

  // Registro y monitoreo
  { nombre: 'AWS CloudTrail', cat: 'registro', tipo: 'aws', post: 'probar-deteccion-en-local',
    para: 'Registra quién hizo cada llamada a la API, cuándo y desde dónde.',
    uso: 'Auditoría e investigación de cualquier incidente.' },
  { nombre: 'Amazon CloudWatch', cat: 'registro', tipo: 'aws',
    para: 'Guarda logs y métricas, y dispara alarmas cuando algo cruza un umbral.',
    uso: 'Una alarma cuando aparece un patrón sospechoso en tus logs.' },
  { nombre: 'VPC Flow Logs', cat: 'registro', tipo: 'aws',
    para: 'Registra el tráfico IP que entra y sale de las interfaces de red de tu VPC.',
    uso: 'Ver conexiones a IPs sospechosas o posible exfiltración.' },
  { nombre: 'AWS Config', cat: 'registro', tipo: 'aws',
    para: 'Guarda el historial de configuración de tus recursos y evalúa reglas sobre ellos.',
    uso: 'Saber cuándo y quién hizo público un bucket.' },

  // Identidad y acceso
  { nombre: 'AWS IAM', cat: 'identidad', tipo: 'aws', post: 'iam-minimo-privilegio-aws',
    para: 'Usuarios, roles y políticas: define quién puede hacer qué.',
    uso: 'Aplicar mínimo privilegio a personas y servicios.' },
  { nombre: 'IAM Identity Center', cat: 'identidad', tipo: 'aws',
    para: 'Inicio de sesión único para personas en varias cuentas, con credenciales temporales.',
    uso: 'Dejar de repartir usuarios IAM con llaves de larga duración.' },
  { nombre: 'IAM Access Analyzer', cat: 'identidad', tipo: 'aws',
    para: 'Encuentra recursos compartidos con el exterior y permisos que nadie usa.',
    uso: 'Revisar qué buckets o roles se pueden usar desde otras cuentas.' },
  { nombre: 'AWS STS', cat: 'identidad', tipo: 'aws', post: 'sts-en-local',
    para: 'Emite credenciales temporales cuando alguien asume un rol.',
    uso: 'Acceso entre cuentas o desde CI/CD sin llaves fijas.' },
  { nombre: 'AWS Organizations (SCP)', cat: 'identidad', tipo: 'aws', post: 'multi-cuenta-scp',
    para: 'Agrupa cuentas y aplica límites que ni el administrador de la cuenta puede saltar.',
    uso: 'Prohibir regiones o impedir que alguien apague CloudTrail.' },

  // Proteccion de datos
  { nombre: 'AWS KMS', cat: 'datos', tipo: 'aws', post: 'secretos-kms',
    para: 'Crea y controla las llaves con las que se cifran tus datos.',
    uso: 'Cifrar S3, EBS o RDS con llaves que tú controlas.' },
  { nombre: 'AWS Secrets Manager', cat: 'datos', tipo: 'aws', post: 'secretos-kms',
    para: 'Guarda y rota contraseñas y API keys fuera del código.',
    uso: 'Sacar la contraseña de la base de datos del .env.' },
  { nombre: 'Amazon Macie', cat: 'datos', tipo: 'aws',
    para: 'Descubre datos sensibles, como datos personales, dentro de tus buckets S3.',
    uso: 'Saber si hay documentos de identidad o tarjetas donde no deberían.' },
  { nombre: 'S3 Block Public Access', cat: 'datos', tipo: 'aws', post: 's3-expuesto',
    para: 'Bloquea cualquier acceso público a S3, por cuenta o por bucket.',
    uso: 'Que un bucket no quede abierto por un error de política.' },
  { nombre: 'AWS Certificate Manager', cat: 'datos', tipo: 'aws',
    para: 'Emite certificados TLS públicos gratuitos y los renueva solo.',
    uso: 'HTTPS en tu balanceador o CloudFront sin vencimientos sorpresa.' },

  // Red y perimetro
  { nombre: 'Security Groups', cat: 'red', tipo: 'aws', post: 'vpc-referencia',
    para: 'Firewall con estado que decide qué tráfico llega a cada instancia.',
    uso: 'Abrir un puerto solo a tu IP y nunca a 0.0.0.0/0.' },
  { nombre: 'AWS WAF', cat: 'red', tipo: 'aws',
    para: 'Filtra peticiones HTTP: inyección SQL, XSS, bots y límites de tasa.',
    uso: 'Poner un escudo delante de una app web expuesta.' },
  { nombre: 'AWS Shield', cat: 'red', tipo: 'aws',
    para: 'Protección contra DDoS: Standard viene incluido; Advanced es de pago.',
    uso: 'Aguantar ataques de volumen sobre CloudFront o un balanceador.' },
  { nombre: 'AWS Network Firewall', cat: 'red', tipo: 'aws',
    para: 'Firewall gestionado para la VPC, con inspección y reglas tipo IDS.',
    uso: 'Filtrar la salida a Internet por dominio o firma.' },
  { nombre: 'SSM Session Manager', cat: 'red', tipo: 'aws', post: 'lab-deteccion-aws-real',
    para: 'Entra a tus servidores sin abrir SSH ni manejar llaves, y deja registro.',
    uso: 'Cerrar el puerto 22 para siempre.' },

  // Postura y cumplimiento
  { nombre: 'AWS Security Hub CSPM', cat: 'postura', tipo: 'aws',
    para: 'Revisa tu cuenta contra buenas prácticas (CIS, AWS FSBP) y junta hallazgos.',
    uso: 'Una lista priorizada de lo que está mal configurado.' },
  { nombre: 'Amazon Inspector', cat: 'postura', tipo: 'aws',
    para: 'Escanea EC2, imágenes de contenedor y Lambda en busca de CVEs.',
    uso: 'Saber qué servidor tiene una librería vulnerable.' },
  { nombre: 'AWS Trusted Advisor', cat: 'postura', tipo: 'aws',
    para: 'Recomendaciones de seguridad, costo y límites de servicio.',
    uso: 'Un primer chequeo rápido de una cuenta que heredaste.' },

  // Costos
  { nombre: 'AWS Budgets', cat: 'costos', tipo: 'aws', post: 'aws-budgets-guia',
    para: 'Te avisa cuando el gasto real o el proyectado cruza un umbral.',
    uso: 'Lo primero que pones en una cuenta de práctica.' },
  { nombre: 'AWS Cost Explorer', cat: 'costos', tipo: 'aws', post: 'cuanto-cuesta-lab-aws',
    para: 'Muestra el gasto por servicio y por día. La consola es gratis; la API cobra.',
    uso: 'Ver qué te está costando y desde cuándo.' },
  { nombre: 'Cost Anomaly Detection', cat: 'costos', tipo: 'aws',
    para: 'Detecta picos de gasto fuera de lo normal con aprendizaje automático.',
    uso: 'Enterarte de una llave filtrada minando en tu cuenta.' },

  // Herramientas abiertas
  { nombre: 'Prowler', cat: 'abiertas', tipo: 'abierta',
    para: 'Audita la seguridad de AWS (y otras nubes) desde la terminal con cientos de chequeos.',
    uso: 'Un informe de hallazgos de una cuenta en minutos.' },
  { nombre: 'ScoutSuite', cat: 'abiertas', tipo: 'abierta',
    para: 'Auditoría multinube que genera un informe HTML de configuraciones riesgosas.',
    uso: 'Revisar varias nubes con la misma herramienta.' },
  { nombre: 'Pacu', cat: 'abiertas', tipo: 'abierta',
    para: 'Framework de explotación para AWS, para pentesting autorizado.',
    uso: 'Probar qué puede hacer una llave comprometida.' },
  { nombre: 'Stratus Red Team', cat: 'abiertas', tipo: 'abierta',
    para: 'Emula técnicas de ataque reales en la nube y limpia lo que crea.',
    uso: 'Comprobar si tu detección salta de verdad.' },
  { nombre: 'CloudGoat', cat: 'abiertas', tipo: 'abierta',
    para: 'Escenarios de AWS vulnerables a propósito para practicar.',
    uso: 'Entrenar escaladas de privilegios en un entorno seguro.' },
  { nombre: 'Floci', cat: 'abiertas', tipo: 'abierta', post: 'floci-vs-aws-emulator',
    para: 'Emulador local de AWS para practicar sin cuenta ni costo.',
    uso: 'Enseñar o probar antes de gastar en la nube real.' },
  { nombre: 'Terraform', cat: 'abiertas', tipo: 'abierta', post: 'lab-deteccion-aws-real',
    para: 'Infraestructura como código: describe, crea y destruye recursos.',
    uso: 'Levantar el laboratorio con apply y borrarlo con destroy.' },
  { nombre: 'Trivy', cat: 'abiertas', tipo: 'abierta',
    para: 'Escanea imágenes, IaC y repositorios en busca de CVEs y malas configuraciones.',
    uso: 'Revisar tu Terraform y tus contenedores antes de desplegar.' },
];
