---
title: "¿Te llega un correo si alguien consigue RCE en tu EC2?"
description: "GuardDuty básico no ve dentro de la instancia. Dos capas, auditd con CloudWatch y Runtime Monitoring, probadas con un RCE de laboratorio."
date: 2027-01-02
cloud: aws
tags: [AWS, GuardDuty, CloudWatch, Detección, RCE, Blue Team, Laboratorio]
draft: true
---

> **BORRADOR — pendiente de ejecutar la prueba.** La infraestructura está escrita y validada (`terraform validate` y `plan`), pero las capturas, los tiempos de alerta y los hallazgos reales se añaden **después** de correr las pruebas. No publicar hasta completar las secciones marcadas con ⏳.

Continúa [Del emulador a AWS real](/blog/lab-deteccion-aws-real/). Allí GuardDuty nos avisaba de cosas que se ven **desde fuera** de la instancia: red, DNS, llamadas a la API. La pregunta de esta nota es más incómoda: si alguien consigue **ejecutar comandos dentro** de la EC2 a través de la app web, ¿te enteras?

> Laboratorio en cuenta personal, app vulnerable **a propósito**, accesible solo desde tu IP, datos sintéticos. Las técnicas se practican solo en recursos propios o con autorización.

## El punto ciego

GuardDuty, en su modo básico, analiza registros de red, DNS y CloudTrail. Un `id` o un `whoami` ejecutado por Apache no genera nada de eso. Y un web shell en PHP que no lanza procesos del sistema puede no dejar rastro ni siquiera con un agente: eso se cubre con integridad de archivos, tema para otra nota.

## El blanco: un «diagnóstico de red» mal escrito

```php
if ($uri === '/ping') {
    $h = $_GET['host'] ?? '127.0.0.1';
    echo shell_exec("ping -c 1 -W 1 " . $h . " 2>&1"); // inyección de comandos A PROPÓSITO
}
```

El clásico: la entrada del usuario va directa a una shell. `?host=127.0.0.1;id` ejecuta `id` como el usuario de Apache.

## Capa 1: auditd + CloudWatch (rápida y casi gratis)

- `auditd` marca con la clave `web_rce` cuando el usuario de Apache ejecuta binarios típicos de post-explotación: `id`, `whoami`, `uname`, `curl`, `wget`, `python3`, `ncat`, `base64`, `chmod`, `hostname`. El `ping` legítimo no se marca.
- El agente de CloudWatch envía `audit.log` a CloudWatch Logs (retención de 3 días).
- Un *metric filter* cuenta las líneas `type=SYSCALL` con `web_rce`, y una alarma publica en el mismo tema SNS.

⏳ *Pendiente: captura de la alarma pasando a ALARM, el correo y el tiempo real desde el `curl`.*

## Capa 2: GuardDuty Runtime Monitoring

Con el agente gestionado por GuardDuty (se instala vía SSM), el detector ve procesos y conexiones dentro de la instancia: shell reversa, comandos sospechosos, binarios recién descargados, minería.

```hcl
resource "aws_guardduty_detector_feature" "runtime_monitoring" {
  detector_id = aws_guardduty_detector.main.id
  name        = "RUNTIME_MONITORING"
  status      = "ENABLED"
  additional_configuration {
    name   = "EC2_AGENT_MANAGEMENT"
    status = "ENABLED"
  }
}
```

Costo: entra en el trial de 30 días; después, del orden de 1,50 USD por vCPU al mes (ver [Cuánto cuesta de verdad un laboratorio de seguridad en AWS](/blog/cuanto-cuesta-lab-aws/)). GuardDuty crea por su cuenta un VPC endpoint y un security group para el agente, que Terraform no gestiona.

⏳ *Pendiente: qué hallazgos aparecen de verdad para cada prueba y cuánto tardan.*

## Las pruebas

1. **Uso normal**, que no debe alertar: `/ping?host=127.0.0.1`.
2. **RCE básico**: `/ping?host=127.0.0.1;id;whoami`, que debe disparar la capa 1.
3. **Dominio de prueba de C2**: una consulta DNS a `guarddutyc2activityb.com`, que AWS ofrece para generar `Backdoor:EC2/C&CActivity.B!DNS` sin malware.
4. **Binario nuevo y shell reversa** hacia un listener en la misma instancia (capa 2). Está por confirmar si GuardDuty marca una shell reversa hacia `127.0.0.1`.

⏳ *Pendiente: tabla de resultados (prueba → capa que la detectó → minutos → correo sí/no).*

## Lo que esto no cubre

⏳ *Pendiente: el web shell sin procesos, la detección que llega tarde frente a un atacante rápido, y por qué la detección no reemplaza corregir la inyección.*

## Lista para llevarte

⏳ *Pendiente, tras las pruebas.*
