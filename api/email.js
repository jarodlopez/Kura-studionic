// Envío de correos transaccionales con branding de KURA STUDIO.
//
// El navegador SOLO envía { event, orderNumber, token }. El contenido del correo
// se arma aquí con los datos reales de la orden (leídos de Firestore con la
// cuenta de servicio y validados con el paymentToken), así nadie puede usar este
// endpoint para mandar correos con texto arbitrario.
//
// Eventos:
//   order_created → UN solo correo por orden: aviso al dueño + confirmación al
//                   cliente (si dejó email), con estado "pendiente de validar pago".
//
// El envío real lo hace un Google Apps Script (gratis), ver apps-script/EmailService.gs.
//
// Variables de entorno en Vercel: FIREBASE_SERVICE_ACCOUNT, EMAIL_SCRIPT_URL,
// EMAIL_SECRET, OWNER_EMAIL (+ EMAIL_REPLY_TO opcional). El remitente es la cuenta que publica el script.
import crypto from 'crypto';

const PROJECT = 'kuranic-b1034';
const FIRESTORE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
// Se recalcula en cada petición con el dominio REAL desde el que se llama (así el logo
// y los enlaces funcionan aunque el sitio se sirva desde otro dominio o proyecto).
let SITE = 'https://kura-studiostore.vercel.app';
const WA = 'https://wa.me/50587091008';
const RED = '#ff003c';
let LOGO = `${SITE}/logo-email.png`;
const STATUS_PENDING = 'PENDIENTE DE VALIDAR PAGO';
const EVENTS = ['order_created'];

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
// Miniatura 160px en JPG (los clientes de correo no soportan WebP de forma fiable).
const thumb = (url) => {
    if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return '';
    return `https://wsrv.nl/?url=${encodeURIComponent(url.replace(/^https?:\/\//i, ''))}&w=112&h=140&fit=cover&output=jpg&q=80`;
};
const isEmail = (s) => typeof s === 'string' && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(s) && s.length <= 120;

// ---------- Plantilla HTML (tablas + estilos en línea: compatible con Gmail/Outlook) ----------
function layout({ preheader, title, intro, order, extraRows = '', cta }) {
    const badge = `<div style="display:inline-block;margin-top:12px;padding:5px 10px;border:1px solid ${RED};color:${RED};font-size:11px;font-weight:bold;letter-spacing:2px;">${STATUS_PENDING}</div>`;
    const items = (order.items || []).map((i) => {
        const img = thumb(i.images?.[0]);
        return `
        <tr>
          <td width="64" style="padding:10px 12px 10px 0;border-bottom:1px solid #222;">${img ? `<img src="${img}" width="56" height="70" alt="" style="display:block;width:56px;height:70px;object-fit:cover;border:1px solid #222;">` : ''}</td>
          <td style="padding:10px 0;border-bottom:1px solid #222;color:#fff;font-size:14px;">${esc(i.title)}${i.selectedSize ? `<br><span style="color:#888;font-size:12px;">Talla ${esc(i.selectedSize)}</span>` : ''}</td>
          <td align="right" style="padding:10px 0;border-bottom:1px solid #222;color:#fff;font-size:14px;white-space:nowrap;">NIO ${itemPrice(i)}</td>
        </tr>`;
    }).join('');
    const row = (label, value, color = '#aaa') =>
        `<tr><td style="padding:3px 0;color:#888;font-size:13px;">${label}</td><td align="right" style="padding:3px 0;color:${color};font-size:13px;">${value}</td></tr>`;
    return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#050505;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#050505;"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#000000;border:1px solid #222;font-family:Arial,Helvetica,sans-serif;">
    <tr><td align="center" style="padding:28px 24px 8px;background:#000000;">
      <img src="${LOGO}" width="150" height="150" alt="KURA STUDIO" style="display:block;border:0;outline:none;width:150px;height:auto;background:#000000;">
      <div style="height:3px;width:48px;background:${RED};margin:14px auto 0;"></div>
    </td></tr>
    <tr><td style="padding:20px 28px 4px;">
      <h1 style="margin:0 0 8px;color:#fff;font-size:22px;letter-spacing:1px;">${title}</h1>
      <p style="margin:0;color:#bbb;font-size:14px;line-height:1.6;">${intro}</p>
      ${badge}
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


// ---------- Correo del CLIENTE: estilo editorial (hero + imagen grande + tagline) ----------
const FONT_HEAD = "Impact,'Arial Black','Helvetica Neue',Arial,sans-serif";
function heroImg(url, w = 504) {
    if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return '';
    return `https://wsrv.nl/?url=${encodeURIComponent(url.replace(/^https?:\/\//i, ''))}&w=${w * 2}&h=${Math.round(w * 2 * 1.25)}&fit=cover&output=jpg&q=82`;
}
function customerLayout(order) {
    const c = order.customer || {};
    const first = esc((c.name || '').split(' ')[0] || 'CLIENTE');
    const items = order.items || [];
    const hero = heroImg(items[0]?.images?.[0]);
    const rest = (hero ? items.slice(1) : items).slice(0, 6);
    const cell = (i) => {
        const img = heroImg(i.images?.[0], 156);
        return `<td width="33%" valign="top" style="padding:0 4px 12px;">
            ${img ? `<img src="${img}" width="156" alt="${esc(i.title)}" style="display:block;width:100%;height:auto;border:0;background:#111;">` : ''}
            <div style="color:#fff;font-size:12px;font-weight:bold;margin-top:6px;line-height:1.3;">${esc(i.title)}</div>
            <div style="color:#888;font-size:11px;">${i.selectedSize ? `Talla ${esc(i.selectedSize)} · ` : ''}NIO ${itemPrice(i)}</div></td>`;
    };
    const rows = [];
    for (let k = 0; k < rest.length; k += 3) rows.push(`<tr>${rest.slice(k, k + 3).map(cell).join('')}${'<td width="33%"></td>'.repeat(Math.max(0, k + 3 - rest.length))}</tr>`);
    const line = (label, value, color = '#aaa') =>
        `<tr><td style="padding:3px 0;color:#888;font-size:13px;">${label}</td><td align="right" style="padding:3px 0;color:${color};font-size:13px;">${value}</td></tr>`;

    return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#050505;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Tu orden ${esc(order.orderNumber)} está pendiente de validar el pago.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#050505;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#000000;font-family:Arial,Helvetica,sans-serif;">
  <tr><td align="center" style="padding:36px 24px 8px;">
    <img src="${LOGO}" width="132" height="132" alt="KURA STUDIO" style="display:block;border:0;width:132px;height:auto;background:#000000;">
  </td></tr>

  <tr><td align="center" style="padding:26px 24px 0;">
    <div style="font-family:${FONT_HEAD};font-size:54px;line-height:0.95;color:#ffffff;letter-spacing:1px;">GRACIAS,</div>
    <div style="font-family:${FONT_HEAD};font-size:54px;line-height:0.95;color:#ffffff;letter-spacing:1px;">${first}</div>
    <div style="margin:14px 0 0;"><span style="display:inline-block;background:${RED};color:#000;font-family:${FONT_HEAD};font-size:20px;letter-spacing:3px;padding:6px 14px;">ORDEN ${esc(order.orderNumber)}</span></div>
  </td></tr>

  <tr><td align="center" style="padding:22px 28px 0;">
    <div style="font-family:${FONT_HEAD};font-size:22px;letter-spacing:2px;color:#ffffff;">PAGO PENDIENTE DE VALIDAR</div>
    <div style="font-family:${FONT_HEAD};font-size:34px;letter-spacing:2px;color:${RED};margin-top:4px;">NIO ${order.total ?? 0}</div>
    <p style="margin:14px 0 0;color:#cfcfcf;font-size:14px;line-height:1.7;">Registramos tu orden. Si ya subiste tu comprobante, lo estamos validando y te contactaremos por WhatsApp para coordinar la entrega. Si aún no lo envías, hazlo cuanto antes para apartar tus prendas.</p>
  </td></tr>

  <tr><td align="center" style="padding:22px 28px 0;">
    <a href="${WA}" style="display:inline-block;background:${RED};color:#000000;text-decoration:none;font-weight:bold;letter-spacing:2px;font-size:13px;padding:14px 26px;">ENVIAR COMPROBANTE POR WHATSAPP</a>
  </td></tr>

  <tr><td align="center" style="padding:34px 28px 0;">
    <div style="font-family:${FONT_HEAD};font-size:34px;line-height:1.05;letter-spacing:2px;color:#ffffff;">TU PEDIDO</div>
    <div style="font-family:${FONT_HEAD};font-size:16px;letter-spacing:3px;color:${RED};margin-top:6px;">LO QUE ELEGISTE.</div>
  </td></tr>

  ${hero ? `<tr><td style="padding:18px 28px 0;"><img src="${hero}" width="504" alt="${esc(items[0].title)}" style="display:block;width:100%;height:auto;border:0;background:#111;">
    <div style="color:#fff;font-size:14px;font-weight:bold;margin-top:8px;">${esc(items[0].title)}</div>
    <div style="color:#888;font-size:12px;">${items[0].selectedSize ? `Talla ${esc(items[0].selectedSize)} · ` : ''}NIO ${itemPrice(items[0])}</div></td></tr>` : ''}

  ${rest.length ? `<tr><td style="padding:20px 24px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table></td></tr>` : ''}

  <tr><td style="padding:6px 28px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #222;padding-top:10px;">
      ${line('Subtotal', `NIO ${order.subtotal ?? 0}`)}
      ${order.discountAmount > 0 ? line(`Descuento (${esc(order.discountCode)})`, `- NIO ${order.discountAmount}`, '#4ade80') : ''}
      ${line('Envío (' + esc(order.shippingZone || '') + ')', `NIO ${order.shippingCost ?? 0}`)}
      <tr><td style="padding:10px 0 0;color:#fff;font-size:15px;font-weight:bold;">TOTAL</td>
          <td align="right" style="padding:10px 0 0;color:${RED};font-size:18px;font-weight:bold;">NIO ${order.total ?? 0}</td></tr>
    </table>
  </td></tr>

  <tr><td align="center" style="padding:44px 28px 0;">
    <div style="font-family:${FONT_HEAD};font-size:40px;line-height:1.0;letter-spacing:3px;color:#ffffff;">REAL DROP<br>FOR REAL FANS</div>
    <div style="font-family:${FONT_HEAD};font-size:15px;letter-spacing:4px;color:${RED};margin-top:10px;">リアルドロップ</div>
  </td></tr>

  <tr><td align="center" style="padding:40px 28px 36px;color:#777;font-size:12px;line-height:1.7;">
    KURA STUDIO es para quienes visten con intención.<br>
    <a href="${SITE}" style="color:#aaa;">${esc(SITE.replace(/^https?:\/\//, ''))}</a> · <a href="${WA}" style="color:#aaa;">WhatsApp</a><br>
    <span style="color:#555;">KURA STUDIO · Nicaragua</span>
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
                intro: 'Se creó una orden en la tienda. Valida el pago en el admin cuando llegue el comprobante.',
                order, extraRows: clientBlock,
                cta: { href: `${SITE}/admin`, label: 'ABRIR ADMIN' },
            }),
        });
        if (isEmail(c.email)) {
            emails.push({
                audience: 'customer', to: c.email,
                subject: `Recibimos tu orden ${order.orderNumber} — KURA STUDIO`,
                html: customerLayout(order),
            });
        }
    }
    return emails;
}

async function sendViaScript({ to, subject, html }) {
    const r = await fetch(process.env.EMAIL_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ secret: process.env.EMAIL_SECRET, to, subject, html, replyTo: process.env.EMAIL_REPLY_TO || undefined }),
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
    // Dominio real de la petición (validado: solo letras, números, puntos y guiones).
    const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '').split(',')[0].trim();
    if (/^[a-z0-9.-]+(:\d+)?$/i.test(host) && !/^(localhost|127\.)/i.test(host)) {
        SITE = `https://${host}`;
        LOGO = `${SITE}/logo-email.png`;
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
