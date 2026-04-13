# Fumigador Bot — WhatsApp

Bot de WhatsApp para registrar aplicaciones del fumigador directamente desde el celular.

## Comandos disponibles

- `"fumigué La Querencia lote 3, 75 ha, pastura, glifosato 3L y 2,4D 500cc, remito 5503"`
- `"últimas aplicaciones"`
- `"resumen del mes"`

---

## Setup paso a paso

### 1. GitHub — Crear repo nuevo

1. Entrá a [github.com](https://github.com) → **New repository**
2. Nombre: `fumigador-bot`
3. Privado, sin README
4. Subí estos dos archivos: `server.js` y `package.json`

---

### 2. Twilio — Comprar número nuevo

> ⚠️ No uses el sandbox, comprá un número dedicado para no mezclar con miplata-bot

1. Entrá a [twilio.com/console](https://console.twilio.com)
2. **Phone Numbers → Buy a number**
3. Buscá un número con capacidad WhatsApp (filtro: "WhatsApp")
4. Comprá (~$1.50/mes)
5. Activá WhatsApp en ese número:
   - **Messaging → Senders → WhatsApp Senders**
   - Agregá el número que compraste

---

### 3. Render — Crear nuevo servicio web

> Usás la misma cuenta de Render que miplata-bot

1. Entrá a [render.com](https://render.com) → **New → Web Service**
2. Conectá el repo `fumigador-bot` de GitHub
3. Configuración:
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
   - **Plan:** Free

---

### 4. Variables de entorno en Render

En tu servicio de Render → **Environment** → agregá:

| Variable | Valor |
|----------|-------|
| `ANTHROPIC_API_KEY` | Tu clave de Anthropic (la misma de miplata-bot sirve) |
| `FIREBASE_SERVICE_ACCOUNT` | JSON de la service account de Firebase (ver abajo) |

#### Cómo obtener el JSON de Firebase:
1. [console.firebase.google.com](https://console.firebase.google.com)
2. Tu proyecto `gestion-ganadera-73e48`
3. **Configuración → Cuentas de servicio**
4. **Generar nueva clave privada** → descargá el JSON
5. Abrí el JSON, copiá TODO el contenido y pegalo como valor de `FIREBASE_SERVICE_ACCOUNT`

---

### 5. Conectar Twilio con Render

Una vez que Render desplegó el servidor y tenés la URL (ej: `https://fumigador-bot.onrender.com`):

1. Twilio → tu número de WhatsApp → **Configure**
2. En **"A message comes in"** → Webhook → ponés:
   ```
   https://fumigador-bot.onrender.com/webhook
   ```
3. Método: **HTTP POST**
4. Guardás

---

### 6. Probar

1. Agregás el número de Twilio a WhatsApp
2. Mandás: `"fumigué La Querencia lote 3, 75 ha, pastura, glifosato 3L, remito 5503"`
3. Deberías recibir la confirmación y ver la aplicación en la app

---

## Notas

- La tarifa por defecto es **$7 USD/ha** — si querés cambiarla editá `USD_HA` en `server.js`
- Todas las aplicaciones cargadas por WhatsApp tienen `origen: "whatsapp"` en Firebase
- El estado por defecto es `FACTURADO` — se puede cambiar desde la app
- Si Render está en plan free, el servidor se "duerme" tras 15 min de inactividad. El primer mensaje puede tardar ~30 segundos en responder mientras "despierta"
