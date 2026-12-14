// Envío de correos transaccionales con branding de KURA STUDIO.
//
// El navegador SOLO envía { event, orderNumber, token }. El contenido del correo
// se arma aquí con los datos reales de la orden (leídos de Firestore con la
// cuenta de servicio y validados con el paymentToken), así nadie puede usar este
// endpoint para mandar correos con texto arbitrario.
//
// Eventos:
//   order_created     → aviso al dueño + confirmación al cliente (si dejó email)
//   receipt_received  → aviso al dueño + acuse al cliente (si dejó email)
//
// El envío real lo hace un Google Apps Script (gratis), ver apps-script/EmailService.gs.
//
// Variables de entorno en Vercel: FIREBASE_SERVICE_ACCOUNT, EMAIL_SCRIPT_URL,
// EMAIL_SECRET, OWNER_EMAIL.
import crypto from 'crypto';

const PROJECT = 'kuranic-b1034';
const FIRESTORE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const SITE = 'https://kura-studionic.vercel.app';
const WA = 'https://wa.me/50587091008';
const RED = '#ff003c';
const EVENTS = ['order_created', 'receipt_received'];

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

async function getAccessToken() {
    const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    const now = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = b64url(JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now, exp: now + 3600,
    }));
    const unsigned = `${header}.${claim}`;
    const signature = b64url(crypto.sign('RSA-SHA256', Buffer.from(unsigned), sa.private_key));
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${unsigned}.${signature}`,
    });
    const data = await res.json();
    if (!data.access_token) throw new Error('No se pudo obtener access token');
    return data.access_token;
}

const fromValue = (v) => {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
    if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
    return null;
};
const fromFields = (fields) => {
    const obj = {};
    for (const k in fields) obj[k] = fromValue(fields[k]);
    return obj;
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const itemPrice = (i) => (i.discountPrice && i.discountPrice > 0 ? i.discountPrice : i.price) || 0;
const isEmail = (s) => typeof s === 'string' && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(s) && s.length <= 120;

// ---------- Plantilla HTML (tablas + estilos en línea: compatible con Gmail/Outlook) ----------
function layout({ preheader, title, intro, order, extraRows = '', cta }) {
    const items = (order.items || []).map((i) => `
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #222;color:#fff;font-size:14px;">${esc(i.title)}${i.selectedSize ? ` <span style="color:#888;">· Talla ${esc(i.selectedSize)}</span>` : ''}</td>
          <td align="right" style="padding:10px 0;border-bottom:1px solid #222;color:#fff;font-size:14px;white-space:nowrap;">NIO ${itemPrice(i)}</td>
        </tr>`).join('');
    const row = (label, value, color = '#aaa') =>
        `<tr><td style="padding:3px 0;color:#888;font-size:13px;">${label}</td><td align="right" style="padding:3px 0;color:${color};font-size:13px;">${value}</td></tr>`;
    return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#050505;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#050505;"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#0b0b0b;border:1px solid #222;font-family:Arial,Helvetica,sans-serif;">
    <tr><td align="center" style="padding:28px 24px 8px;">
      <div style="font-family:'Arial Black',Impact,sans-serif;font-size:30px;letter-spacing:6px;color:#fff;">KURA<span style="color:${RED};">STUDIO</span></div>
      <div style="height:3px;width:48px;background:${RED};margin:14px auto 0;"></div>
    </td></tr>
    <tr><td style="padding:20px 28px 4px;">
      <h1 style="margin:0 0 8px;color:#fff;font-size:22px;letter-spacing:1px;">${title}</h1>
      <p style="margin:0;color:#bbb;font-size:14px;line-height:1.6;">${intro}</p>
    </td></tr>
    <tr><td style="padding:18px 28px 4px;">
      <div style="color:${RED};font-size:12px;letter-spacing:3px;font-weight:bold;">ORDEN ${esc(order.orderNumber)}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${items}</table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;">
        ${row('Subtotal', `NIO ${order.subtotal ?? 0}`)}
        ${order.discountAmount > 0 ? row(`Descuento (${esc(order.discountCode)})`, `- NIO ${order.discountAmount}`, '#4ade80') : ''}
        ${row('Envío (' + esc(order.shippingZone || '') + ')', `NIO ${order.shippingCost ?? 0}`)}
        <tr><td style="padding:12px 0 0;color:#fff;font-size:16px;font-weight:bold;border-top:1px solid #222;">TOTAL</td>
            <td align="right" style="padding:12px 0 0;color:${RED};font-size:20px;font-weight:bold;border-top:1px solid #222;">NIO ${order.total ?? 0}</td></tr>
      </table>
    </td></tr>
    ${extraRows}
    ${cta ? `<tr><td align="center" style="padding:24px 28px 8px;"><a href="${cta.href}" style="display:inline-block;background:${RED};color:#000;text-decoration:none;font-weight:bold;letter-spacing:2px;font-size:14px;padding:14px 28px;">${cta.label}</a></td></tr>` : ''}
    <tr><td align="center" style="padding:24px 28px 28px;color:#666;font-size:11px;line-height:1.6;">
      KURA STUDIO · Nicaragua<br><a href="${WA}" style="color:#888;">Escríbenos por WhatsApp</a>
    </td></tr>
  </table>
</td></tr></table></body></html>`;
}

function buildEmails(event, order) {
    const c = order.customer || {};
    const a = order.attribution?.last || order.attribution?.first || {};
    const origen = [a.utm_source, a.utm_medium, a.utm_campaign].filter(Boolean).join(' / ')
        || (a.fbclid ? 'Meta Ads' : a.gclid ? 'Google Ads' : a.ttclid ? 'TikTok Ads' : 'Directo / orgánico');
    const info = (label, value) => `<div style="margin:4px 0;font-size:13px;color:#bbb;"><span style="color:#888;">${label}:</span> ${esc(value)}</div>`;

    const clientBlock = `<tr><td style="padding:14px 28px 0;">
        <div style="border:1px solid #222;padding:12px 14px;">
        ${info('Cliente', c.name)}${info('Teléfono', c.phone)}${c.email ? info('Email', c.email) : ''}${info('Dirección', c.address)}${info('Origen', origen)}
        </div></td></tr>`;

    const emails = [];
    if (event === 'order_created') {
        emails.push({
            audience: 'owner',
            subject: `🛒 Nueva orden ${order.orderNumber} — NIO ${order.total}`,
            html: layout({
                preheader: `${c.name} · NIO ${order.total}`,
                title: 'NUEVA ORDEN',
                intro: 'Se creó una orden en la tienda. Aún está pendiente de pago.',
                order, extraRows: clientBlock,
                cta: { href: `${SITE}/admin`, label: 'ABRIR ADMIN' },
            }),
        });
        if (isEmail(c.email)) {
            emails.push({
                audience: 'customer', to: c.email,
                subject: `Recibimos tu orden ${order.orderNumber} — KURA STUDIO`,
                html: layout({
                    preheader: 'Tu orden fue registrada. Falta completar el pago.',
                    title: `GRACIAS, ${esc((c.name || '').split(' ')[0])}`,
                    intro: 'Registramos tu orden. Para confirmarla, completa el pago por transferencia subiendo tu comprobante, o coordina con nosotros por WhatsApp.',
                    order,
                    cta: { href: WA, label: 'ESCRIBIR POR WHATSAPP' },
                }),
            });
        }
    }
    if (event === 'receipt_received') {
        emails.push({
            audience: 'owner',
            subject: `💸 Comprobante recibido — ${order.orderNumber} (NIO ${order.total})`,
            html: layout({
                preheader: `${c.name} subió su comprobante`,
                title: 'COMPROBANTE RECIBIDO',
                intro: `Verifica el pago${order.paymentReference ? ` (ref. ${esc(order.paymentReference)})` : ''} y confirma la orden desde el admin.`,
                order, extraRows: clientBlock,
                cta: { href: `${SITE}/admin`, label: 'VERIFICAR EN ADMIN' },
            }),
        });
        if (isEmail(c.email)) {
            emails.push({
                audience: 'customer', to: c.email,
                subject: `Recibimos tu comprobante — ${order.orderNumber}`,
                html: layout({
                    preheader: 'Estamos verificando tu pago.',
                    title: 'COMPROBANTE RECIBIDO',
                    intro: 'Estamos verificando tu pago. Te contactaremos por WhatsApp para coordinar la entrega.',
                    order,
                    cta: { href: WA, label: 'ESCRIBIR POR WHATSAPP' },
                }),
            });
        }
    }
    return emails;
}

async function sendViaScript({ to, subject, html }) {
    const r = await fetch(process.env.EMAIL_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ secret: process.env.EMAIL_SECRET, to, subject, html }),
        redirect: 'follow',
    });
    const j = await r.json().catch(() => ({}));
    return !!j.ok;
}

export default async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
    const { FIREBASE_SERVICE_ACCOUNT, EMAIL_SCRIPT_URL, EMAIL_SECRET, OWNER_EMAIL } = process.env;
    if (!FIREBASE_SERVICE_ACCOUNT || !EMAIL_SCRIPT_URL || !EMAIL_SECRET || !OWNER_EMAIL) {
        return res.status(500).json({ error: 'config_missing' });
    }
    try {
        const { event, orderNumber, token } = req.body || {};
        if (!EVENTS.includes(event) || !orderNumber || !token) return res.status(400).json({ error: 'missing_params' });

        const accessToken = await getAccessToken();
        const auth = { Authorization: `Bearer ${accessToken}` };
        const url = `${FIRESTORE}/orders/${encodeURIComponent(orderNumber)}`;
        const r = await fetch(url, { headers: auth });
        if (r.status === 404) return res.status(404).json({ error: 'not_found' });
        if (!r.ok) return res.status(500).json({ error: 'firestore_error' });
        const order = fromFields((await r.json()).fields || {});

        if (!order.paymentToken || order.paymentToken !== token) return res.status(403).json({ error: 'invalid_token' });
        // El comprobante solo se avisa si la orden realmente lo tiene.
        if (event === 'receipt_received' && !order.receiptUrl) return res.status(409).json({ error: 'no_receipt' });
        // Anti-duplicados: cada evento se envía una sola vez por orden.
        const flag = `emailSent_${event}`;
        if (order[flag]) return res.status(200).json({ success: true, already: true });

        const results = [];
        for (const m of buildEmails(event, order)) {
            results.push(await sendViaScript({ to: m.audience === 'owner' ? OWNER_EMAIL : m.to, subject: m.subject, html: m.html }));
        }
        // Solo se marca como enviado si el aviso al dueño salió bien (permite reintento si falla).
        if (results[0]) {
            await fetch(`${url}?updateMask.fieldPaths=${flag}`, {
                method: 'PATCH',
                headers: { ...auth, 'Content-Type': 'application/json' },
                body: JSON.stringify({ fields: { [flag]: { booleanValue: true } } }),
            });
        }
        return res.status(200).json({ success: !!results[0], sent: results.filter(Boolean).length });
    } catch (e) {
        console.error('Error en /api/email:', e);
        return res.status(500).json({ error: 'internal' });
    }
}
