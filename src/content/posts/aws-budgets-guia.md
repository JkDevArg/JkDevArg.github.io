---
title: "AWS Budgets paso a paso: la alarma que pones antes de tocar nada"
description: "Guía práctica para montar un presupuesto con alertas en AWS: para qué sirve, el atajo de 1 clic, el flujo avanzado campo por campo y las buenas prácticas para no llevarte sustos en la factura."
date: 2026-12-10
cloud: aws
tags: [AWS, FinOps, Costos, Buenas prácticas, Billing]
draft: false
---

La primera vez que abres una cuenta de AWS para practicar, el miedo no es técnico: es la factura. «¿Y si dejo algo encendido? ¿Y si me cobran sin darme cuenta?». La buena noticia es que AWS trae una red de seguridad gratuita para eso, **AWS Budgets**, y lo primero que deberías hacer en una cuenta nueva —antes de crear un bucket, antes de levantar nada— es ponerla.

Esta nota es una guía paso a paso para montarla bien. Los textos de las pantallas son los reales de la consola; las imágenes son esquemas propios de cada paso, no capturas, para que se lea igual aunque AWS mueva un botón de sitio.

> Todo esto se hace en tu propia cuenta de AWS. Budgets no genera costo por sí mismo (los dos primeros presupuestos de acciones son gratis; las alertas de gasto no cuestan).

## Para qué sirve (y qué NO es)

AWS Budgets es un **vigilante de gasto que te avisa**. Le dices «no quiero pasar de 5 dólares al mes» y él compara, cada pocas horas, tu gasto contra ese límite. Cuando lo cruzas —o cuando proyecta que lo vas a cruzar— te manda un correo.

Lo importante es entender su límite: **avisa, no frena**. Por defecto Budgets no apaga nada ni te corta el gasto; solo te notifica para que actúes tú. (Sí existen las *budget actions*, que pueden aplicar una política o parar recursos al cruzar un umbral, pero eso es un paso aparte y hay que configurarlo a conciencia.)

![AWS Budgets fija un límite, vigila el gasto real y el proyectado, y avisa por correo o SNS al cruzar un umbral](../../assets/blog/aws-budgets-guia/como-funciona.png)
*Fijas un límite; Budgets vigila dos cosas —lo ya gastado y a dónde vas a fin de mes— y te avisa en cada umbral. No corta el gasto por su cuenta.*

Dos conceptos que vas a ver todo el rato y conviene separar:

- **Actual (gasto real):** lo que ya llevas consumido en el periodo. Si pones una alerta al 80 % real, te llega cuando *de verdad* ya gastaste el 80 %.
- **Forecasted (gasto proyectado):** la estimación de AWS de dónde cerrarás el mes al ritmo actual. Avisa *antes*, pero necesita algo de historial para afinar.

Budgets no es lo mismo que **Cost Anomaly Detection** (que detecta picos raros con machine learning) ni que una **alarma de facturación de CloudWatch** (más cruda). Para «no quiero pasarme de X al mes», Budgets es la herramienta directa.

## Antes de empezar: ¿quién puede crear presupuestos?

Un detalle que frena a mucha gente: la información de facturación está protegida aparte. Si entras con el **usuario root**, tienes acceso directo. Si entras con un **usuario IAM**, ese usuario necesita permisos sobre Billing (y, para que las alertas funcionen del todo, sobre Budgets, CloudWatch y SNS). En una cuenta nueva de práctica lo más simple es montar el presupuesto desde la cuenta de gestión y luego trabajar el día a día con un usuario de mínimo privilegio.

La consola es **Billing and Cost Management**, y dentro, en el menú de la izquierda, **Budgets**. Arriba, el botón **Create budget**.

## El atajo: la plantilla de «gasto cero»

Si solo quieres la red de seguridad y no te interesa afinar montos, AWS tiene un atajo de una sola pantalla. En **Create budget**, bajo **Budget setup**, eliges **Use a template (simplified)** y seleccionas la plantilla **Zero spend budget**: te avisa en cuanto tu gasto supere el *Free Tier* (es decir, en cuanto empieces a pagar algo). Pones tu correo y listo.

![Pantalla de Budget setup con la plantilla Zero spend budget seleccionada y el campo de correo](../../assets/blog/aws-budgets-guia/plantilla-gasto-cero.png)
*El atajo: `Use a template (simplified)` → `Zero spend budget`, tu correo, `Create budget`. Para una cuenta personal de laboratorio, con esto ya estás cubierto.*

Para la mayoría de cuentas personales de práctica, **esto basta**. Si quieres controlar el monto exacto y poner varios umbrales, usa la otra opción: **Customize (advanced)**. Lo vemos paso a paso.

## Paso 1 · El monto: cuánto te das de margen

En **Customize (advanced)** eliges primero el tipo —**Cost budget** (presupuesto de costo)— y pasas a **Set budget amount**. Aquí defines el límite:

![Pantalla Set budget amount con Period Monthly, Recurring budget, método Fixed y monto 5.00 USD](../../assets/blog/aws-budgets-guia/presupuesto-monto.png)
*Un presupuesto mensual, recurrente y fijo de 5 USD. Es el punto de partida típico para una cuenta de práctica.*

Los campos que importan:

- **Period:** `Monthly` para un control mes a mes (es lo habitual). También hay `Daily`, `Quarterly`, `Annually`.
- **Budget renewal type:** `Recurring budget` se reinicia solo cada periodo; `Expiring budget` es de un solo periodo y no vuelve. Para vigilancia continua, **Recurring**.
- **Budgeting method:** `Fixed` repite el mismo tope cada mes. (`Planned` permite montos distintos por mes y `Auto-adjusting` se ajusta a tu historial; para empezar, `Fixed`.)
- **Enter your budgeted amount:** tu límite. Para un laboratorio, un número bajo y honesto —5 o 10 USD— hace que la alerta signifique algo.

Hay un paso opcional, **Budget scope**, para filtrar por servicio, etiqueta o cuenta. Para un presupuesto general de «toda la cuenta», lo saltas con **Next**.

## Paso 2 · Las alertas: que te avisen a tiempo

Esta es la parte que de verdad te salva. En **Set alert threshold** defines cuándo quieres el correo. Y el truco de una buena configuración es **poner dos umbrales**, no uno:

![Pantalla Set alert threshold con un umbral de 80% Actual y otro de 100% Forecasted, más el correo](../../assets/blog/aws-budgets-guia/alertas-umbrales.png)
*Dos alertas: una sobre el gasto real (pronto) y otra sobre el proyectado (anticipación). Cada umbral necesita un destino —aquí, tu correo.*

- **Umbral 1 — 80 %, Actual:** «ya gasté el 80 % de mi margen». Te llega cuando el gasto real cruza esa línea. Es la alerta de *esto ya está pasando*.
- **Umbral 2 — 100 %, Forecasted:** «al ritmo actual, voy a cerrar el mes en el 100 %». Te llega *antes* de gastarlo, por la proyección. Es la alerta de *vas camino de pasarte*.

Cada umbral es `Absolute value` (un monto en dólares) o `% of budgeted amount` (un porcentaje), y se marca como `Actual` o `Forecasted`. Puedes añadir más con **Add an alert threshold**.

En **Notification preferences** pones a dónde va el aviso: **Email recipients** (hasta 10 correos; cada uno debe verificar su dirección antes de recibir nada), un tema de **Amazon SNS** (para automatizar: disparar una Lambda, mandar a Slack, etc.) o **AWS Chatbot**. Cada alerta necesita al menos uno de estos destinos. Revisas y **Create budget**.

## Vía CLI (si prefieres la terminal)

Lo mismo se hace con la AWS CLI. El presupuesto y las notificaciones van en dos JSON; este es el esqueleto de un presupuesto mensual fijo de 5 USD:

```bash
# budget.json
{
  "BudgetName": "lab-mensual",
  "BudgetLimit": { "Amount": "5", "Unit": "USD" },
  "TimeUnit": "MONTHLY",
  "BudgetType": "COST"
}
```

```bash
# notificaciones.json  — avisa al 80% real
[
  {
    "Notification": {
      "NotificationType": "ACTUAL",
      "ComparisonOperator": "GREATER_THAN",
      "Threshold": 80,
      "ThresholdType": "PERCENTAGE"
    },
    "Subscribers": [
      { "SubscriptionType": "EMAIL", "Address": "tu-correo@ejemplo.com" }
    ]
  }
]
```

```bash
aws budgets create-budget \
  --account-id 123456789012 \
  --budget file://budget.json \
  --notifications-with-subscribers file://notificaciones.json
```

> Sustituye `123456789012` por tu *account ID* real y el correo por el tuyo. Desde la consola, en la plantilla, puedes descargar este mismo JSON con **Template settings → JSON** para reutilizarlo en CloudFormation.

## Paso 3 (opcional) · Que la acción haga algo: *budget actions*

Hasta aquí Budgets avisa. Si quieres que, además, **reaccione** al cruzar un umbral, eso son las *budget actions*. Es el salto de «me llegó un correo» a «AWS tomó una medida por mí». Potente, y por lo mismo hay que montarlo con la cabeza fría.

Lo primero que conviene entender: una acción **se engancha a un umbral de alerta concreto**, no al presupuesto en bloque. En el paso de alertas, bajo **Attach actions - Optional**, con **Add Action**, le cuelgas una acción a —por ejemplo— ese umbral del 100 % proyectado.

![Flujo de una budget action: el umbral cruzado hace que Budgets asuma un rol IAM y ejecute la acción, automática o previa aprobación](../../assets/blog/aws-budgets-guia/budget-actions.png)
*La acción cuelga de un umbral. Al cruzarlo, Budgets asume un rol IAM y ejecuta —sola o tras tu aprobación. No se revierte por su cuenta.*

**Qué puede hacer** (eliges en *Which action type should be applied when the budget threshold has been exceeded*):

- **Aplicar una IAM policy** a usuarios, grupos o roles — por ejemplo, adjuntar una política de solo-lectura o de denegar, para frenar que se sigan creando recursos.
- **Adjuntar una SCP** (*Service Control Policy*) a nivel de organización. Solo la **cuenta de gestión** puede aplicar SCPs.
- **Parar instancias EC2 o RDS** concretas que marques — corta el gasto por hora de golpe.

Puedes enganchar **varias acciones** a una misma alerta.

**Quién la ejecuta: un rol IAM.** En **Select IAM role** eliges un rol que Budgets *asume* para actuar en tu nombre. Ese rol necesita dos cosas: permiso para hacer la acción (p. ej. `iam:AttachUserPolicy`, `ec2:StopInstances`, `rds:StopDBInstance`…) y una política de confianza que deje al servicio `budgets.amazonaws.com` asumirlo (con condiciones `aws:SourceAccount`/`aws:SourceArn` para evitar el *confused deputy*). AWS recomienda usar su política gestionada para esto.

**¿Automática o con tu visto bueno?** El campo clave es *Do you want to automatically run this action when this threshold is exceeded*:

- **Yes:** al cruzar el umbral, la acción se ejecuta sola.
- **No:** queda en estado **Requires approval**. Tú entras, revisas y la disparas con **Run action → Yes, I am sure**. Para algo que puede cortar servicio, empieza siempre por aquí.

**No se revierte sola.** Cuando subas el presupuesto o pase el susto, deshaces la acción **a mano** desde **Action history** (queda como **Reversed**; **Reset** la vuelve a evaluar en el mismo periodo). El historial de la consola guarda los últimos 60 días; el completo está en CloudTrail.

> Cuidado con esto en una cuenta donde haya algo en marcha: una acción puede quitarte permisos o parar una instancia en medio de una prueba. Pruébalas sabiendo exactamente a quién afectan, y usa primero el modo con aprobación manual.

## Buenas prácticas

- **Pon el presupuesto lo primero.** En una cuenta nueva, antes de crear recursos. La factura que duele es la que nadie estaba mirando.
- **Dos umbrales, no uno:** 80 % *Actual* + 100 % *Forecasted*. Uno te dice qué está pasando; el otro, a dónde vas.
- **Monto honesto y bajo** en laboratorio. Un presupuesto de 500 USD para practicar no te avisa de nada útil; uno de 5 o 10 sí.
- **Recurring + Monthly** para vigilancia continua que se reinicia sola cada mes.
- **En cuenta nueva, fíate del umbral real.** El *Forecasted* necesita historial para afinar; al principio puede dar proyecciones nerviosas.
- **Usa SNS si quieres automatizar.** Correo para que te enteres; un tema de SNS si quieres que una Lambda reaccione (apagar algo, avisar a un canal).
- **Un presupuesto general + algunos por servicio.** Uno de «toda la cuenta» como red global, y si algo concreto te preocupa (p. ej. transferencia de datos), uno filtrado para ese servicio.
- **Las *budget actions* con cuidado.** Que un umbral aplique una política restrictiva o pare recursos es potente, pero puede cortarte algo en marcha. Pruébalas sabiendo qué van a tocar.

## Lo que conviene no olvidar

- **Budgets avisa, no frena** (salvo *budget actions*). No es un tope duro de gasto.
- **Los datos llegan con retraso.** La facturación se actualiza cada varias horas, no al segundo. Una alerta puede llegar un rato después del gasto real.
- **La alerta real se manda una vez por periodo**, la primera vez que cruzas el umbral. La proyectada puede repetirse si la estimación sube, baja y vuelve a subir.
- **Los correos se verifican.** Si no te llegan avisos, revisa que el destinatario confirmó su dirección.

Montar el presupuesto con sus alertas toma cinco minutos y te quita el miedo de encima: ya puedes practicar en AWS sabiendo que, si algo se te escapa, un correo te lo dirá antes de que se convierta en una factura. Y si quieres el siguiente escalón, las *budget actions* dejan que un umbral *actúe* —no solo avise—, con la precaución que vimos. Empieza por la alerta, que es gratis y no rompe nada; añade las acciones cuando sepas exactamente qué quieres que toquen.
