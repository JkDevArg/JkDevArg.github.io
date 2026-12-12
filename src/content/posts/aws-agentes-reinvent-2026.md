---
title: "Seguridad de agentes en AWS re:Invent 2026: qué es GA y qué es solo preview"
description: "AWS le dio identidad propia a los agentes de IA. Repaso de IAM for agents, WAF AI Security, Greenlight y Continuum — y qué puedes poner en producción hoy."
date: 2026-12-12
cloud: aws
tags: [IAM, IA, Agentes, WAF, re:Invent]
draft: false
---

En re:Invent 2026, AWS dejó claro hacia dónde va la seguridad en los próximos años: **los agentes de IA ya no son un caso raro, son una identidad de primera clase**. El bloque de anuncios gira alrededor de una idea sencilla y correcta — si un agente actúa por ti, tiene que tener su propia identidad, credenciales efímeras y alguien que verifique lo que hace antes de que lo haga.

La parte incómoda, la que importa cuando mañana tengas que decidir qué usar: **casi todo está en preview**. Una sola pieza es GA. Este es el mapa para no confundir "anunciado" con "listo para producción".

![Panorama de los anuncios de seguridad de agentes de AWS en re:Invent 2026, con badges de GA y preview](../../assets/blog/aws-agentes-reinvent-2026/panorama.png)

## IAM for agents: identidad propia para cada agente

Durante años, el patrón por defecto para un agente, un script o un workload no humano fue el peor posible: una clave de acceso estática, de larga vida, muchas veces compartida entre varios procesos. Si se filtra, sirve en cualquier parte; CloudTrail ve "la clave", no "quién"; y rotarla rompe a todos a la vez, así que nadie la rota.

![Comparación: antes una clave estática compartida, ahora una identidad verificable y efímera por agente compatible con SPIFFE](../../assets/blog/aws-agentes-reinvent-2026/identidad.png)

**IAM for agents** (preview, anunciado el 1 de diciembre) le da a cada agente o workload una **identidad verificable, construida sobre los roles IAM que ya conoces**. Lo relevante para un equipo de seguridad:

- Es **compatible con SPIFFE**: las credenciales son JWT-SVID o certificados X.509, de corta duración y con renovación automática.
- AWS **solo emite la identidad tras atestar** el servicio que ejecuta el agente (EKS, Bedrock AgentCore Runtime o Gateway).
- La identidad se **referencia en políticas IAM** y queda **auditada por agente en CloudTrail** — por fin "fue el agente B", no "fue la clave".

En el mismo paquete entran dos piezas más:

- **IAM Credential Broker** (preview): obtiene, cachea y renueva tokens OAuth y API keys para que un agente llame a servicios **externos** (Snowflake, Databricks, Salesforce, incluso Azure o GCP) recibiendo solo access tokens de corta duración, nunca el secreto de larga vida.
- **AWS Credential Daemon (`credsd`)**: un daemon **local** que sella las credenciales de la AWS CLI v2 en un backend protegido de la máquina (TPM 2.0, Secure Enclave, llavero de macOS) en vez de dejarlas en `~/.aws/credentials` en texto plano, y registra un log de auditoría del árbol de procesos que las pide.

Ojo con `credsd`: es **developer preview**. Los propios docs de AWS lo dicen sin rodeos — no lo uses en producción, y durante la preview los SDK todavía no entienden el ajuste `credential_daemon` (requiere un rodeo con `credential_process`). Es una mejora real para tu portátil de trabajo, no para tu flota.

## WAF AI Security: la única pieza GA

Si solo te vas a llevar una cosa a producción de todo re:Invent en este tema, es esta. **AWS WAF AI Security** es **generalmente disponible desde el 23 de noviembre**.

![Flujo de WAF AI Security: descubre endpoints de IA y los filtra en dos capas, protocolo y contenido](../../assets/blog/aws-agentes-reinvent-2026/waf-ai.png)

Hace tres cosas:

1. **Descubre** endpoints LLM, MCP y A2A detrás de CloudFront, Application Load Balancer y API Gateway — incluyendo los que no sabías que estaban expuestos (shadow APIs), apoyándose en el nuevo API Portal de API Gateway.
2. **Valida el protocolo**: bloquea mensajes MCP y A2A malformados antes de que lleguen a tu aplicación.
3. **Inspecciona el contenido** con Amazon Bedrock Guardrails: detecta prompt injection, jailbreak y contenido dañino, **incluida la inyección indirecta** en los resultados de herramientas MCP y en respuestas A2A — el vector que más cuesta ver a ojo.

Dos advertencias prácticas: la inspección de contenido **se factura aparte** (consume Bedrock Guardrails), así que actívala donde de verdad llega texto no confiable, no en todo por defecto. Y, como todo WAF, protege el perímetro: no sustituye a validar entradas en tu propia lógica.

## Greenlight y Continuum: lo que viene (en preview)

Dos nombres que suenan a producto nuevo y que, confirmo, **son reales y oficiales** de AWS:

**AWS Greenlight** (preview, 1 de diciembre) aplica **razonamiento automatizado** — la misma base matemática que AWS usa para evaluar políticas IAM — para **verificar cada acción de un agente antes de ejecutarla**, fuera del propio agente y con un modelo *deny-by-default*. Escribes las reglas en lenguaje natural, se convierten en reglas deterministas verificadas, y se despliegan en Bedrock AgentCore Gateway y Strands. Hoy está disponible como *power* para Kiro y como plugin para Claude Code y Codex.

**AWS Continuum** (preview) es una plataforma de seguridad con varias piezas:

- **Continuum for agents**: inventaría agentes de IA en AWS, Azure y Google Cloud — incluidos los no registrados — mostrando identidad, permisos, modelos, herramientas y exceso de privilegios.
- **Continuum for software supply chain** (public preview): revisa paquetes OSS, skills de agentes y servidores MCP, y bloquea los maliciosos.
- **Continuum for threats** (gated preview): detección y contención sobre la actividad de los agentes.

La parte de agentes y de amenazas está en **preview por solicitud** (gated), así que cuéntalo como "a vigilar", no como algo que despliegues este trimestre.

## El estado real, en una tabla

Para que no se mezcle lo anunciado con lo disponible:

| Función | Estado | Fecha | Para qué |
|---|---|---|---|
| **WAF AI Security** | **GA** | 23-nov-2026 | Filtrar tráfico LLM/MCP/A2A en el perímetro |
| IAM agent & workload identity | Preview | 1-dic-2026 | Identidad verificable por agente (SPIFFE) |
| IAM Credential Broker | Preview | nov-2026 | Tokens efímeros para servicios externos |
| AWS Credential Daemon (`credsd`) | Developer preview | dic-2026 | Sellar credenciales de la CLI en local |
| AWS Greenlight | Preview | 1-dic-2026 | Verificar acciones de agentes (deny-by-default) |
| AWS Continuum | Preview (gated/public) | dic-2026 | Visibilidad, supply chain y amenazas de agentes |

## Qué hacer con esto

- **Hoy, en producción:** evalúa **WAF AI Security** si expones cualquier endpoint LLM, MCP o A2A. El descubrimiento solo ya te dice qué tienes expuesto sin saberlo. Mide el costo de Bedrock Guardrails antes de activarlo en todo.
- **Esta semana, en tu laptop:** prueba **`credsd`** en tu entorno de desarrollo para sacar las credenciales de la CLI de los archivos planos. Es preview, pero el riesgo es tuyo y local.
- **A planificar, no a desplegar:** **IAM for agents**, **Greenlight** y **Continuum**. Apunta la dirección — identidad por agente, credenciales efímeras, verificación de acciones — y empieza a inventariar qué agentes y qué servidores MCP ya corren en tu cuenta, porque ese inventario lo vas a necesitar sí o sí cuando estas piezas lleguen a GA.

La foto de fondo es la que importa: AWS está trasladando IAM entero al mundo de los agentes. La pregunta ya no es *si* tus agentes tendrán identidad propia, sino cuándo migras a ella — y conviene llegar con los deberes de visibilidad hechos.

---

**Fuentes oficiales:**

- [AWS IAM agent & workload identity (preview)](https://aws.amazon.com/about-aws/whats-new/2026/12/aws-iam-agent-workload-identity/) · [IAM for agents](https://aws.amazon.com/iam/agents/)
- [AWS WAF AI Security (GA)](https://aws.amazon.com/about-aws/whats-new/2026/11/waf-ai-endpoint-discovery-protection/) · [docs](https://docs.aws.amazon.com/waf/latest/developerguide/waf-ai-security.html)
- [AWS Credential Daemon (`credsd`)](https://docs.aws.amazon.com/cli/latest/userguide/cli-authentication-credsd.html)
- [AWS Greenlight (preview)](https://aws.amazon.com/about-aws/whats-new/2026/12/aws-greenlight-preview/) · [docs](https://docs.aws.amazon.com/greenlight/latest/userguide/what-is-greenlight.html)
- [AWS Continuum — software supply chain (preview)](https://aws.amazon.com/about-aws/whats-new/2026/12/continuum-software-supply-chain-preview/) · [web app (gated preview)](https://aws.amazon.com/about-aws/whats-new/2026/12/aws-continuum-web-app-gated-preview/)
