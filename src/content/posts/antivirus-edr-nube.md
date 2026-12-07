---
title: "Antivirus y EDR en la nube: qué detectan, qué no, y cómo escanear lo que sube a S3"
description: "Cómo decide un antivirus, probado con ClamAV: firmas, heurística y por qué una firma por hash es frágil. Luego, cuarentena de cargas en S3 con GuardDuty."
date: 2026-12-06
cloud: aws
tags: [Antivirus, EDR, GuardDuty, S3, Malware]
draft: false
---

Cuando una aplicación deja subir archivos (un adjunto, una factura, la foto de un perfil), acaba
de abrir una puerta a su cuenta de AWS. Lo que entra por esa puerta hay que escanearlo, y aquí
aparecen dos preguntas que la gente mezcla: ¿qué detecta de verdad un antivirus, y dónde pongo el
escaneo para que un archivo con malware no lo descargue después otro usuario?

En esta nota separo las dos. Primero reproduzco en un laboratorio cómo decide un antivirus y por
qué una firma se esquiva con un cambio mínimo. Después armo el patrón que uso en la nube: poner en
cuarentena cada carga hasta que un escáner la marque como limpia.

> Todo lo que sigue se prueba **solo en recursos propios o con autorización por escrito**. El
> antivirus corre en un contenedor aislado y uso el archivo de prueba **EICAR**, inofensivo por
> diseño; nunca una muestra real de malware. El laboratorio de S3 corre en Floci 2.6, un emulador
> local de AWS (cuenta `000000000000`), con datos ficticios.

## Cómo decide un antivirus

![Diagrama: un archivo pasa por cuatro capas de detección (firma, heurística, emulación y comportamiento); cada una indica qué atrapa y qué la evade, y abajo se separan antivirus y EDR](../../assets/blog/antivirus-edr-nube/capas-deteccion.png)
*Cada capa atrapa más que la anterior, pero cuesta más y hace más ruido. Un antivirus decide sobre el archivo; un EDR, sobre la conducta del proceso.*

La capa más vieja y más barata es la **firma**: un hash o un patrón de bytes que identifica malware
ya conocido. Funciona para lo que alguien ya analizó y es casi inmediata. Su límite es también su
definición: solo reconoce lo que está en la base. La **heurística** (reglas estáticas sobre
strings, estructura y entropía, como las reglas YARA) generaliza a variantes que comparten rasgos.
La **emulación** descomprime y ejecuta el archivo en una sandbox para ver qué hace. Y el **EDR**
ya no mira el archivo, sino el proceso en ejecución: qué llamadas al sistema hace, con quién habla,
si se inyecta en otro proceso o se deja persistencia.

Vamos a ver las dos primeras capas en vivo, porque son las que explican por qué el resto existe.

## El laboratorio con ClamAV

[ClamAV](https://www.clamav.net/) es el antivirus de código abierto estándar. Lo corro en su
contenedor oficial (`clamav/clamav:stable`), que al arrancar descarga la base de firmas con
`freshclam`. Empiezo por el tamaño de esa base:

![Terminal: clamscan --version y sigtool --info muestran la base main con 3.287.027 firmas y la daily con 355.834, en total 3,6 millones](../../assets/blog/antivirus-edr-nube/01-escala.png)
*La base `main` se actualiza por semana; la `daily`, varias veces al día. Juntas, 3,6 millones de firmas. Esa es la escala de "lo ya conocido".*

Para probar sin tocar malware real existe **EICAR**: una cadena de 68 bytes, definida por el
[EICAR](https://www.eicar.org/download-anti-malware-testfile/), que todos los antivirus reconocen
como si fuera una amenaza, pero que no hace absolutamente nada. Es el estándar para comprobar que
un antivirus está vivo. La creo dentro del contenedor y la escaneo:

![Terminal: clamscan eicar.com devuelve Eicar-Test-Signature FOUND, con 1 archivo infectado](../../assets/blog/antivirus-edr-nube/02-eicar.png)
*Una firma exacta: ClamAV reconoce la cadena de EICAR al instante. Esto es lo que mejor hace un antivirus.*

ClamAV también mira dentro de los archivos comprimidos. Pero si el contenedor va cifrado, no puede
leerlo:

![Terminal: clamscan detecta el EICAR dentro de un ZIP normal; con un ZIP cifrado devuelve OK, y solo con --alert-encrypted avisa Heuristics.Encrypted.Zip](../../assets/blog/antivirus-edr-nube/03-zip.png)
*Dentro de un ZIP normal, la firma se ve. Dentro de un ZIP cifrado, no: sin la clave el antivirus no lee el contenido. Lo más que puede hacer es, con `--alert-encrypted`, avisar de que el archivo viene cifrado y tratarlo con sospecha.*

Esto ya adelanta una idea clave: un adjunto cifrado (un ZIP con contraseña en un correo) es opaco
para el escaneo. No es que el antivirus falle; es que no tiene con qué.

### Por qué una firma por hash es frágil

Una firma puede ser tan específica como el hash de un archivo. Creo una firma propia que detecta
un documento concreto por su MD5, y luego le cambio **un solo byte**:

![Terminal: con una firma por hash en firmas.hdb, clamscan detecta factura.txt pero da OK en factura-modificada.txt, que es el mismo archivo con un byte extra](../../assets/blog/antivirus-edr-nube/04-firma-hash.png)
*La misma factura con un byte de más ya no coincide con el hash. Una firma por hash es exacta y, por eso mismo, frágil: cualquier cambio la rompe.*

Aquí está el motivo por el que las capas superiores existen. Si la detección fuera solo por hash,
recompilar o reempaquetar bastaría para pasar desapercibido. Por eso un antivirus serio no se queda
en el hash: usa patrones más flexibles. Lo muestro con una regla **YARA** que busca marcadores de
un descargador en PowerShell, no un archivo exacto:

![Terminal: una regla YARA detecta dos scripts de PowerShell escritos de forma distinta y deja pasar un script legítimo](../../assets/blog/antivirus-edr-nube/05-yara.png)
*Dos descargadores escritos de forma distinta caen con la misma regla, porque comparten patrones; el script legítimo no. Un patrón generaliza donde un hash no llega.*

La lección para construir, no para evadir: **un solo escaneo, con un solo motor, en un solo
momento, no es garantía de nada**. Una firma cubre lo conocido; lo nuevo necesita heurística,
emulación y, en el host, comportamiento. Y como las firmas se actualizan a diario, algo que hoy da
limpio puede dar positivo mañana. Esto último decide dónde pongo el escaneo en la arquitectura.

## Antivirus nativo de la nube

En AWS no instalo ClamAV en cada instancia a mano: hay servicios gestionados que hacen el escaneo.

**GuardDuty Malware Protection for EC2** escanea sin agente los volúmenes EBS de una instancia.
Según la [documentación de AWS](https://docs.aws.amazon.com/guardduty/latest/ug/malware-protection.html),
GuardDuty toma un snapshot del volumen, lo comparte con su cuenta de servicio y lo escanea ahí, sin
tocar la instancia. El escaneo se dispara con un hallazgo sospechoso (una vez cada 24 h por
recurso) o bajo demanda con el ARN de la instancia. Cada volumen termina como `CLEAN`,
`THREATS_FOUND` o `NOT_SCANNED`, y los eventos quedan en el log group
`/aws/guardduty/malware-scan-events`. Tiene letra chica que conviene conocer: no escanea volúmenes
cifrados con la clave de cifrado de EBS, omite los de más de 2048 GB y solo mira los primeros 11
por instancia.

**GuardDuty Malware Protection for S3** es el que me interesa para las cargas de una aplicación:
escanea cada objeto que se sube a un bucket protegido y escribe el resultado en una **etiqueta**.
Es la pieza del patrón de cuarentena que armo abajo.

En Azure, **Microsoft Defender for Storage** hace lo equivalente. Según
[Microsoft](https://learn.microsoft.com/en-us/azure/defender-for-cloud/understand-malware-scan-results),
escanea el blob al subirse y escribe dos *index tags*: el resultado (`No threats found`,
`Malicious`, `Error` o `Not scanned`) y la hora. Con un detalle importante que también aplica a
AWS: quien pueda modificar etiquetas puede alterarlas, así que Microsoft recomienda no usarlas como
**único** control y apoyarse además en Event Grid o en la tabla `StorageMalwareScanningResults` de
Log Analytics.

## Laboratorio: cuarentena por etiquetas en S3

El patrón es: un objeto recién subido está **en cuarentena** hasta que GuardDuty lo escanee y lo
marque limpio. Mientras no tenga la etiqueta `GuardDutyMalwareScanStatus=NO_THREATS_FOUND`, la
aplicación no lo puede leer.

![Diagrama: un objeto se sube, GuardDuty lo escanea y lo etiqueta; la política del bucket deja leer solo lo etiquetado NO_THREATS_FOUND, y bloquea la amenaza y lo no escaneado](../../assets/blog/antivirus-edr-nube/cuarentena.png)
*La política del bucket es la compuerta. Por defecto todo está cerrado: sin la etiqueta de "limpio", no se lee.*

Lo monto en Floci con tres objetos ya escaneados: una factura limpia, un adjunto con amenaza y uno
sin escanear todavía.

![Terminal: el bucket tiene tres objetos; factura.pdf está etiquetada NO_THREATS_FOUND, adjunto-raro.exe THREATS_FOUND y sin-escanear.bin no tiene etiqueta](../../assets/blog/antivirus-edr-nube/06-estado.png)
*GuardDuty anota el resultado del escaneo en una etiqueta por objeto. Los valores posibles son `NO_THREATS_FOUND`, `THREATS_FOUND`, `UNSUPPORTED`, `ACCESS_DENIED` y `FAILED`.*

La política de cuarentena es la que AWS documenta para control de acceso por etiquetas (TBAC). En
producción se ve así, con el ARN del rol de GuardDuty como única excepción:

```json
{
  "Sid": "NoLeerSalvoLimpio",
  "Effect": "Deny",
  "NotPrincipal": { "AWS": [
    "arn:aws:sts::111122223333:assumed-role/NombreDelRol/GuardDutyMalwareProtection",
    "arn:aws:iam::111122223333:role/NombreDelRol"
  ]},
  "Action": ["s3:GetObject", "s3:GetObjectVersion"],
  "Resource": "arn:aws:s3:::cargas-app-ejemplo/*",
  "Condition": {
    "StringNotEquals": { "s3:ExistingObjectTag/GuardDutyMalwareScanStatus": "NO_THREATS_FOUND" }
  }
}
```

Una segunda sentencia niega `s3:PutObjectTagging` sobre esa clave a todos menos al rol de GuardDuty,
para que nadie pueda marcarse a sí mismo como limpio. Aplico la política y pruebo como
`app-lectora`, la identidad de la aplicación, que tiene `s3:GetObject` por su política de identidad:

![Terminal: app-lectora recibe AccessDenied al leer adjunto-raro.exe (THREATS_FOUND) y sin-escanear.bin (sin etiqueta), por un deny explícito en la política del bucket](../../assets/blog/antivirus-edr-nube/07-bloqueo.png)
*La aplicación tiene permiso de lectura, pero la política del bucket manda: lo marcado como amenaza y lo que aún no se escaneó quedan fuera.*

Y lo más importante: la aplicación **no puede falsificar** el estado para liberar un objeto, porque
la segunda sentencia le niega escribir esa etiqueta.

![Terminal: app-lectora recibe AccessDenied al intentar poner la etiqueta GuardDutyMalwareScanStatus=NO_THREATS_FOUND en un objeto](../../assets/blog/antivirus-edr-nube/08-sin-falsificar.png)
*La etiqueta de estado queda reservada al escáner. Sin esta sentencia, un atacante con acceso a la app marcaría su propio archivo como limpio.*

### Lo que Floci no reproduce

Este laboratorio tiene un límite que conviene decir claro: **Floci 2.6 no evalúa la condición
`s3:ExistingObjectTag`**. Es decir, no mira la etiqueta del objeto al autorizar la lectura, así que
en el emulador la compuerta nunca se abre, ni siquiera para un objeto limpio.

![Terminal: factura.pdf está etiquetada NO_THREATS_FOUND, pero app-lectora igual recibe AccessDenied al leerla en Floci](../../assets/blog/antivirus-edr-nube/09-diferencia.png)
*En AWS real, con la etiqueta `NO_THREATS_FOUND`, esta lectura devolvería el objeto. Floci no evalúa `s3:ExistingObjectTag`, así que sigue negando.*

Lo que Floci **sí** evalúa, y por eso el laboratorio es útil, es la condición `s3:RequestObjectTagKeys`
de la segunda sentencia: la prevención de falsificación de la captura anterior es real. El efecto de
la etiqueta sobre la lectura lo respaldo en la documentación de AWS, no en el emulador; es la misma
clase de diferencia que vengo marcando en las otras notas (como `aws:SecureTransport`, que Floci
tampoco llena).

## Cómo lo reviso

En una cuenta real, lo que miro de este control:

```bash
# Buckets con Malware Protection for S3 activo
aws guardduty list-malware-protection-plans
aws guardduty get-malware-protection-plan --malware-protection-plan-id <id>

# ¿La política del bucket cierra la compuerta por la etiqueta de estado?
aws s3api get-bucket-policy --bucket cargas-app-ejemplo --query Policy --output text

# Escaneo de EC2: configuración del detector y hallazgos de malware
aws guardduty get-detector --detector-id <id> --query Features
aws guardduty list-findings --detector-id <id> \
  --finding-criteria '{"Criterion":{"type":{"Eq":["Execution:EC2/MaliciousFile"]}}}'
```

Y los puntos que no se ven en un comando pero deciden si el patrón sirve:

- **La etiqueta se puede quedar vieja.** Un `NO_THREATS_FOUND` de hace un mes se calculó con firmas
  de hace un mes. GuardDuty no reescanea solo; para refrescarlo hay que volver a subir el objeto o
  usar el escaneo bajo demanda.
- **El rol del escáner necesita permiso de etiquetado.** Si se lo quitan, GuardDuty no puede marcar
  los objetos y todo queda en cuarentena para siempre. Es un buen candidato a alarma.
- **La etiqueta no es un control por sí sola si cualquiera puede escribirla.** La segunda sentencia
  de la política es la que la convierte en control; sin ella, es solo un adorno.
- **Un archivo cifrado no se escanea.** Como el ZIP con contraseña del laboratorio, GuardDuty lo
  marca `UNSUPPORTED`, y tu política decide si eso se trata como "bloqueado" o como "revisar a mano".

## Lista para llevarte

- [ ] Toda carga de usuario entra a un bucket con Malware Protection for S3 activo.
- [ ] La política del bucket niega leer salvo `GuardDutyMalwareScanStatus=NO_THREATS_FOUND`.
- [ ] Una segunda sentencia reserva esa etiqueta al rol del escáner: nadie más la escribe.
- [ ] `UNSUPPORTED` (incluido lo cifrado) se trata como bloqueado o se revisa, nunca como limpio.
- [ ] Una alarma cuando el rol del escáner pierde el permiso de etiquetar, o cuando aparece
      `THREATS_FOUND`.
- [ ] Para EC2, Malware Protection activo y los hallazgos de malware integrados en el flujo de
      respuesta.
- [ ] La etiqueta no es el único control: EventBridge o los hallazgos de GuardDuty alimentan la
      cuarentena y la alerta.
- [ ] No confundir antivirus con EDR: el primero filtra archivos, el segundo vigila conductas. Para
      servidores de verdad, los dos.

Un antivirus es una capa, no un veredicto: reconoce lo conocido y poco más. La defensa está en
encadenar capas (firma, patrón, comportamiento) y en no dejar que nadie lea una carga hasta que algo
la haya mirado.

## Fuentes

- ClamAV: [documentación oficial](https://docs.clamav.net/) y [sitio del proyecto](https://www.clamav.net/).
- EICAR: [archivo de prueba antimalware](https://www.eicar.org/download-anti-malware-testfile/).
- AWS, GuardDuty: [Malware Protection for EC2](https://docs.aws.amazon.com/guardduty/latest/ug/malware-protection.html) y [cómo escanea los volúmenes EBS](https://docs.aws.amazon.com/guardduty/latest/ug/guardduty_malware_protection-ebs-volume-data.html).
- AWS, GuardDuty: [cómo funciona Malware Protection for S3](https://docs.aws.amazon.com/guardduty/latest/ug/how-malware-protection-for-s3-gdu-works.html) y [control de acceso por etiquetas (TBAC)](https://docs.aws.amazon.com/guardduty/latest/ug/tag-based-access-s3-malware-protection.html).
- AWS, GuardDuty: [valores de estado del escaneo de objetos de S3](https://docs.aws.amazon.com/guardduty/latest/ug/monitoring-malware-protection-s3-scans-gdu.html).
- Microsoft: [resultados del escaneo de malware en Defender for Storage](https://learn.microsoft.com/en-us/azure/defender-for-cloud/understand-malware-scan-results) e [introducción al escaneo](https://learn.microsoft.com/en-us/azure/defender-for-cloud/introduction-malware-scanning).
