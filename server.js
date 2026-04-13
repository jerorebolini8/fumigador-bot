const express = require('express');
const twilio = require('twilio');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// ── Firebase Admin ──
const firebaseConfig = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
initializeApp({ credential: cert(firebaseConfig) });
const db = getFirestore();

// ── Anthropic ──
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const USD_HA = 7; // tarifa por defecto

function fmtFecha(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

async function interpretarMensaje(mensaje) {
  const hoy = new Date().toISOString().split('T')[0];

  const prompt = `Sos el asistente de un fumigador agrícola. El operario te manda mensajes por WhatsApp en español informal y vos tenés que interpretarlos y devolver un JSON.

Hoy es ${hoy}.

El operario puede hacer estas cosas:
1. Registrar una APLICACIÓN (fumigación): "fumigué La Querencia lote 3, 75 ha, pastura, glifosato 3L y 2,4D 500cc, remito 5503"
2. Consultar las ÚLTIMAS aplicaciones: "qué fumigué últimamente?", "últimas aplicaciones", "últimos trabajos"
3. Consultar el RESUMEN: "cuántas ha hice este mes?", "cómo voy?", "resumen"

Para una APLICACIÓN respondé:
{
  "accion": "aplicacion",
  "cliente": "nombre del campo o cliente",
  "lote": "nombre del lote o null",
  "ha": número de hectáreas como número,
  "cultivo": "nombre del cultivo o null",
  "producto": "productos en formato 'Nombre|dosis unidad; Nombre2|dosis2 unidad2' o texto libre si no está claro",
  "remito": "número de remito como string o null",
  "fecha": "YYYY-MM-DD (hoy si no dice otra cosa)",
  "estado": "FACTURADO"
}

Para ÚLTIMAS aplicaciones: {"accion": "ultimas"}
Para RESUMEN: {"accion": "resumen"}
Para cualquier cosa que no entiendas: {"accion": "desconocido"}

Reglas:
- Si menciona productos con dosis (ej: "glifosato 3L", "2,4D 500cc"), formatealo como "Glifosato 48%|3 L; 2,4-D|500 cc"
- Si no menciona dosis, ponelo solo como "Nombre|"  
- El campo "ha" siempre tiene que ser un número, nunca un string
- Si no menciona fecha, usá hoy: ${hoy}

Respondé SOLO con JSON válido, sin texto extra, sin markdown.

Mensaje del operario: "${mensaje}"`;

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 400,
    messages: [{ role: 'user', content: prompt }]
  });

  const text = response.content[0].text.trim();
  return JSON.parse(text);
}

async function getUltimasAplicaciones(limit = 5) {
  const snap = await db.collection('fumigaciones')
    .orderBy('fecha', 'desc')
    .limit(limit)
    .get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function getResumen() {
  const ahora = new Date();
  const mesActual = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}`;
  const snap = await db.collection('fumigaciones').get();
  const todas = snap.docs.map(d => d.data());

  const esteMes = todas.filter(f => f.fecha && f.fecha.startsWith(mesActual));
  const haEsteMes = esteMes.reduce((s, f) => s + (f.ha || 0), 0);
  const usdEsteMes = esteMes.reduce((s, f) => s + (f.cobrado || (f.ha || 0) * USD_HA), 0);

  const haTotal = todas.reduce((s, f) => s + (f.ha || 0), 0);
  const usdTotal = todas.reduce((s, f) => s + (f.cobrado || (f.ha || 0) * USD_HA), 0);

  return { haEsteMes, usdEsteMes, haTotal, usdTotal, nEsteMes: esteMes.length, nTotal: todas.length };
}

app.post('/webhook', async (req, res) => {
  const mensaje = (req.body.Body || '').trim();
  let respuesta = '';

  try {
    const parsed = await interpretarMensaje(mensaje);

    if (parsed.accion === 'aplicacion') {
      // Validar mínimo
      if (!parsed.cliente || !parsed.ha) {
        respuesta = `❓ Faltaron datos. Necesito al menos el campo/cliente y las hectáreas.\n\nEjemplo:\n_"fumigué La Querencia lote 3, 75 ha, pastura, glifosato 3L"_`;
      } else {
        const usdHa = USD_HA;
        const cobrado = parseFloat(parsed.ha) * usdHa;

        const nueva = {
          fecha:      parsed.fecha || new Date().toISOString().split('T')[0],
          cliente:    parsed.cliente,
          lote:       parsed.lote || '',
          ha:         parseFloat(parsed.ha),
          cultivo:    parsed.cultivo || '',
          producto:   parsed.producto || '',
          remito:     parsed.remito || '',
          estado:     parsed.estado || 'FACTURADO',
          esTercero:  true,
          usdHa,
          cobrado,
          moneda:     'USD',
          origen:     'whatsapp',
        };

        await db.collection('fumigaciones').add(nueva);

        respuesta =
          `✅ *Aplicación registrada*\n` +
          `📍 ${nueva.cliente}${nueva.lote ? ' — ' + nueva.lote : ''}\n` +
          `📐 ${nueva.ha.toLocaleString('es-AR')} ha${nueva.cultivo ? ' · ' + nueva.cultivo : ''}\n` +
          `💵 USD ${cobrado.toLocaleString('es-AR', { maximumFractionDigits: 0 })} (${usdHa} USD/ha)\n` +
          `${nueva.producto ? '🧪 ' + nueva.producto.replace(/\|/g, ': ').replace(/;/g, ',') + '\n' : ''}` +
          `${nueva.remito ? '📋 Remito: ' + nueva.remito + '\n' : ''}` +
          `📅 ${fmtFecha(nueva.fecha)}`;
      }

    } else if (parsed.accion === 'ultimas') {
      const ultimas = await getUltimasAplicaciones(5);
      if (!ultimas.length) {
        respuesta = 'No hay aplicaciones registradas todavía.';
      } else {
        respuesta = '📋 *Últimas aplicaciones*\n\n' + ultimas.map(f =>
          `• ${fmtFecha(f.fecha)} — *${f.cliente}* ${f.lote ? '(' + f.lote + ')' : ''} — ${(f.ha || 0).toLocaleString('es-AR')} ha`
        ).join('\n');
      }

    } else if (parsed.accion === 'resumen') {
      const r = await getResumen();
      const mes = new Date().toLocaleString('es-AR', { month: 'long' });
      respuesta =
        `📊 *Resumen fumigador*\n\n` +
        `*Este mes (${mes}):*\n` +
        `📐 ${r.haEsteMes.toLocaleString('es-AR', { maximumFractionDigits: 0 })} ha en ${r.nEsteMes} aplicaciones\n` +
        `💵 USD ${r.usdEsteMes.toLocaleString('es-AR', { maximumFractionDigits: 0 })}\n\n` +
        `*Total histórico:*\n` +
        `📐 ${r.haTotal.toLocaleString('es-AR', { maximumFractionDigits: 0 })} ha en ${r.nTotal} aplicaciones\n` +
        `💵 USD ${r.usdTotal.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;

    } else {
      respuesta =
        `No entendí bien 😅\n\n` +
        `Podés decirme:\n` +
        `• _"fumigué La Querencia lote 3, 75 ha, pastura, glifosato 3L y 2,4D 500cc, remito 5503"_\n` +
        `• _"últimas aplicaciones"_\n` +
        `• _"resumen del mes"_`;
    }

  } catch (err) {
    console.error('Error:', err);
    respuesta = '⚠️ Ocurrió un error. Intentá de nuevo.';
  }

  const twiml = new twilio.twiml.MessagingResponse();
  twiml.message(respuesta);
  res.type('text/xml').send(twiml.toString());
});

app.get('/', (req, res) => res.send('Fumigador Bot funcionando ✅'));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Servidor en puerto ${PORT}`));
