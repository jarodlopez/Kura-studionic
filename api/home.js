// Home pre-renderizado: inyecta el HTML de los productos y los datos de la tienda
// directamente en home.html (la plantilla de la tienda; ya NO existe index.html,
// así "/" lo sirve esta función en lugar de un archivo estático) para que se vea al instante, sin esperar a que cargue
// React + Firebase + 4 consultas a Firestore en serie.
//
//   GET /  →  (vercel.json: rewrite "/" → "/api/home")
//
// 1. Lee los productos, la configuración (hero, categorías) y los pop-ups activos
//    de Firestore por REST (lectura pública, igual que hace el navegador).
// 2. Dibuja el mismo HTML que Home.js (cabecera, hero, categorías, secciones) dentro
//    de <div id="root">: el navegador lo pinta antes de ejecutar ningún JS.
// 3. Deja los datos en window.__KURA_DATA__: App.js arranca con ellos y se salta la
//    espera a Firestore. React reemplaza el HTML inyectado al montar (createRoot).
//
// La respuesta se cachea en el CDN de Vercel (s-maxage=60 + stale-while-revalidate):
// los cambios del admin se ven en ~1 minuto SIN redeploy. Si cualquier cosa falla,
// se sirve el home.html normal y la app funciona como siempre (carga desde Firestore).
//
// ⚠️ El marcado de renderHome() replica js/components/Home.js y la cabecera de
// js/App.js. Si cambias el diseño de esos componentes, actualiza este archivo también.
import fs from 'fs';
import path from 'path';

const PROJECT = 'kuranic-b1034';
const API_KEY = 'AIzaSyB6YA-gSckDvi-fdFlRsvwRttr3VnGQ82U';
const FIRESTORE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

// ---------- Firestore REST → objetos JS ----------
const fromValue = (v) => {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('nullValue' in v) return null;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
    if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
    return null;
};
const fromFields = (fields) => {
    const o = {};
    for (const k in fields) o[k] = fromValue(fields[k]);
    return o;
};
const docId = (d) => d.name.split('/').pop();

async function getJson(url, signal) {
    const r = await fetch(url, { signal });
    if (!r.ok) throw new Error(`firestore ${r.status}`);
    return r.json();
}
async function listCollection(name, signal) {
    const out = [];
    let token = '';
    for (let i = 0; i < 5; i++) {
        const j = await getJson(`${FIRESTORE}/${name}?pageSize=300&key=${API_KEY}${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`, signal);
        (j.documents || []).forEach(d => out.push({ id: docId(d), ...fromFields(d.fields || {}) }));
        if (!j.nextPageToken) break;
        token = j.nextPageToken;
    }
    return out;
}

// ---------- Helpers de render (espejo de utils.js / Home.js) ----------
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const getPrice = (p) => (p.discountPrice && p.discountPrice > 0 ? p.discountPrice : p.price);
const optimizeImg = (url, width) => {
    if (!url || typeof url !== 'string') return url || '';
    if (!/^https?:\/\/i\.ibb\.co\//i.test(url)) return url;
    const clean = url.replace(/^https?:\/\//i, '');
    const bucket = width ? (width <= 600 ? 600 : width <= 1200 ? 1200 : 1600) : 0;
    const w = bucket ? `&w=${bucket}` : '';
    return `https://wsrv.nl/?url=${encodeURIComponent(clean)}${w}&output=webp&q=82&we&il`;
};
// Misma salida que SmoothImage (clase img-fade; img-loaded se añade al cargar).
const img = (src, className, alt, eager, width) =>
    `<img src="${h(optimizeImg(src, width))}" data-fallback="${h(src || '')}" class="img-fade ${className}" ` +
    `onload="this.classList.add('img-loaded')" onerror="var o=this.dataset.fallback;if(o&&this.src!==o)this.src=o" ` +
    `alt="${h(alt || 'KURA STUDIO')}" loading="${eager ? 'eager' : 'lazy'}"${eager ? ' fetchpriority="high"' : ''} decoding="async" draggable="false">`;

// ---------- Rotación de productos (idéntica a utils.js: kuraShuffle / kuraRotationSeed) ----------
const ROTATION_HOURS = 6;
const rotationSeed = () => Math.floor(Date.now() / (ROTATION_HOURS * 3600 * 1000));
const NOVELTY_DAYS = 5;
const NOVELTY_POOL = 12;
const noveltySeed = () => Math.floor(Date.now() / (NOVELTY_DAYS * 24 * 3600 * 1000)) + 7919;
const kuraShuffle = (list, seed) => {
    const a = [...list].sort((x, y) => (x.id > y.id ? 1 : x.id < y.id ? -1 : 0));
    let s = seed | 0;
    const rnd = () => {
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};

const isInStock = (p) => {
    const sb = p.stockBySizes;
    if (!sb || Object.keys(sb).length === 0) return true;
    return Object.values(sb).some((q) => Number(q) > 0);
};
const sortByRecent = (arr) => [...arr].sort((a, b) => {
    const da = a.createdAt || a.id, db = b.createdAt || b.id;
    return db > da ? 1 : db < da ? -1 : 0;
});

const productCard = (p) => `
<a href="/producto/${h(p.id)}" class="brutalist-card flex flex-col cursor-pointer" style="text-decoration:none;color:inherit">
  <div class="relative w-full aspect-[4/5] bg-zinc-950 border-b border-zinc-800">
    ${img(p.images?.[0], 'absolute inset-0 w-full h-full object-cover', `${p.title} – KURA STUDIO`, false, 600)}
    <div class="absolute top-2 left-2 bg-white text-black font-bebas px-2 py-0.5 text-sm z-10">${h(p.category)}</div>
    ${p.discountPrice && p.discountPrice > 0 ? '<div class="absolute top-2 right-2 bg-kuraRed text-black font-bebas px-2 py-0.5 text-sm z-10 animate-pulse">OFERTA</div>' : ''}
  </div>
  <div class="p-4 flex flex-col flex-1">
    <h2 class="text-xl md:text-2xl font-bebas tracking-wide leading-tight mb-1">${h(p.title)}</h2>
    ${p.discountPrice && p.discountPrice > 0
        ? `<div class="flex flex-col mt-auto pt-2"><p class="text-zinc-500 line-through text-xs font-mono">NIO ${h(p.price)}</p><p class="text-kuraRed font-bold font-mono text-sm">NIO ${h(p.discountPrice)}</p></div>`
        : `<p class="text-kuraRed font-bold font-mono text-sm mt-auto pt-2">NIO ${h(p.price)}</p>`}
  </div>
</a>`;

const sectionHeader = (title) => `
<div class="flex items-center justify-between mb-6 pt-2"><h3 class="font-bebas text-2xl md:text-3xl flex items-center gap-3"><span class="w-6 h-[2px] bg-kuraRed inline-block shrink-0"></span>${h(title)}</h3></div>`;

const MARQUEE = 'REAL DROP FOR REAL FANS // リアルドロップ・フォー・リアルファンズ // ENVÍOS A TODA NICARAGUA // ニカラグア全国配送 // NEW DROP AVAILABLE // ニュードロップ配信中 // REAL DROP FOR REAL FANS // リアルドロップ・フォー・リアルファンズ // ENVÍOS A TODA NICARAGUA // ニカラグア全国配送 // NEW DROP AVAILABLE // ニュードロップ配信中 //';

function renderHome(products, config) {
    const productCats = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    const managed = config.categories || [];
    const ordered = managed.length > 0 ? [...managed, ...productCats.filter((c) => !managed.includes(c))] : productCats;
    const categories = ['ALL', ...ordered];

    const visible = kuraShuffle(products.filter(isInStock), rotationSeed());
    const latest = kuraShuffle(sortByRecent(visible).slice(0, NOVELTY_POOL), noveltySeed()).slice(0, 4);
    // Misma rotación diaria que el cliente, usando la hora de Nicaragua (UTC-6).
    const day = new Date(Date.now() - 6 * 3600 * 1000).getUTCDay();
    const cats = categories.filter((c) => c !== 'ALL');
    const off = cats.length > 0 ? day % cats.length : 0;
    const rotated = [...cats.slice(off), ...cats.slice(0, off)];

    const slide = (config.heroSlides || [])[0];
    const hero = slide ? `
<div class="relative w-full h-[50vh] md:h-[70vh] bg-kuraDark overflow-hidden border-b-2 border-zinc-900">
  <div class="absolute inset-0 transition-opacity duration-1000 opacity-100 z-10">
    <div class="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-transparent z-10"></div>
    ${img(slide.image, 'w-full h-full object-cover scale-105', slide.title ? `KURA STUDIO – ${slide.title}` : 'KURA STUDIO colección', true, 1600)}
    <div class="absolute bottom-10 left-4 md:left-12 z-20">
      <p class="text-kuraRed font-mono text-xs md:text-sm tracking-[0.3em] mb-2">${h(slide.subtitle)}</p>
      <h2 class="text-5xl md:text-8xl font-bebas text-white leading-none mb-6">${h(slide.title)}</h2>
    </div>
  </div>
</div>` : '';

    const catBar = products.length > 0 ? `
<div class="px-4 md:px-8 py-4 border-b border-zinc-900 sticky top-[72px] bg-black/95 z-30 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
  <div class="flex overflow-x-auto no-scrollbar gap-2 items-center w-full md:w-auto">
    <span class="text-zinc-500 font-bold text-xs tracking-widest mr-2 whitespace-nowrap">CATEGORÍAS:</span>
    ${categories.map((c) => `<button class="brutalist-btn-outline px-4 py-1 text-xs whitespace-nowrap ${c === 'ALL' ? 'active' : ''}">${h(c)}</button>`).join('')}
  </div>
  <div class="w-full md:w-auto"><div class="relative w-full md:w-64"><input type="text" placeholder="BUSCAR PRENDA..." class="w-full bg-zinc-950 border border-zinc-800 text-white px-4 py-2 text-xs outline-none focus:border-kuraRed transition-colors pr-8 rounded-xl"></div></div>
</div>` : '';

    let body;
    if (visible.length === 0) {
        body = '<div class="py-20 text-center flex flex-col items-center"><span class="text-4xl mb-4">🛸</span><h3 class="font-bebas text-3xl text-zinc-600">SIN PRODUCTOS AÚN</h3></div>';
    } else {
        const grid = (list) => `<div class="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-8">${list.map(productCard).join('')}</div>`;
        body = '<div class="space-y-2">' +
            (latest.length ? `<section class="pb-10">${sectionHeader('ÚLTIMAS NOVEDADES')}${grid(latest)}</section>` : '') +
            rotated.map((cat) => {
                const list = visible.filter((p) => p.category === cat).slice(0, 4);
                return list.length ? `<section class="border-t border-zinc-900 pt-10 pb-10">${sectionHeader(cat)}${grid(list)}</section>` : '';
            }).join('') +
            '</div>';
    }

    return `
<div class="min-h-screen relative flex flex-col text-sm bg-black">
  <div class="marquee-container font-bebas text-lg tracking-[0.2em] z-50"><div class="marquee-content animate-marquee">${MARQUEE}</div></div>
  <header class="px-4 md:px-8 py-4 grid grid-cols-3 items-center border-b border-zinc-900 bg-black/95 backdrop-blur-md sticky top-0 z-40">
    <span class="justify-self-start p-2"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg></span>
    <div class="justify-self-center"><h1 class="m-0 leading-none flex justify-center"><img src="/logo-kura.png" alt="KURA STUDIO" width="64" height="58" class="logo-aura h-9 md:h-11 w-auto select-none" decoding="async" draggable="false"></h1></div>
    <span class="justify-self-end p-2"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg></span>
  </header>
  <div class="flex-1 w-full max-w-[1440px] mx-auto">
    <div class="pb-20">${hero}${catBar}<main class="p-4 md:p-8">${body}</main></div>
  </div>
</div>`;
}

const LS = new RegExp(String.fromCharCode(0x2028), 'g');
const PS = new RegExp(String.fromCharCode(0x2029), 'g');
const safeJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(LS, '\\u2028').replace(PS, '\\u2029');

function loadIndexHtml() {
    for (const p of [path.join(process.cwd(), 'home.html'), path.join(process.cwd(), '..', 'home.html')]) {
        try { return fs.readFileSync(p, 'utf8'); } catch {}
    }
    return null;
}

export default async function handler(req, res) {
    const send = (html, cache) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', cache);
        res.status(200).send(html);
    };

    let html = loadIndexHtml();
    if (!html) {
        // Sin acceso al archivo: pedir el home.html estático al propio dominio.
        try {
            const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
            const r = await fetch(`https://${host}/home.html`);
            if (r.ok) html = await r.text();
        } catch {}
    }
    if (!html) { res.status(500).send('home.html no disponible'); return; }

    try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 4000);
        const [products, confDoc, banners] = await Promise.all([
            listCollection('products', ctl.signal),
            getJson(`${FIRESTORE}/settings/store?key=${API_KEY}`, ctl.signal).catch(() => null),
            listCollection('popupBanners', ctl.signal).catch(() => []),
        ]);
        clearTimeout(timer);
        const config = confDoc?.fields ? fromFields(confDoc.fields) : {};
        const activeBanners = banners.filter((b) => b.active);

        const hasQuery = Object.keys(req.query || {}).length > 0;
        const rendered = hasQuery ? '' : renderHome(products, config); // con ?category= React filtra al montar
        const hero = (config.heroSlides || [])[0]?.image;

        let out = html.replace('<div id="root"></div>', `<div id="root">${rendered}</div>`);
        out = out.replace('<script src="/dist/app.js" defer></script>',
            `<script>window.__KURA_DATA__=${safeJson({ products, config, banners: activeBanners, ts: Date.now() })};</script>\n    <script src="/dist/app.js" defer></script>`);
        if (hero && !hasQuery) {
            out = out.replace('</head>', `    <link rel="preload" as="image" href="${h(optimizeImg(hero, 1600))}" fetchpriority="high">\n</head>`);
        }
        // Cambios del admin visibles en ~1 min; si el CDN está "viejo" sirve rápido y refresca detrás.
        send(out, 'public, s-maxage=60, stale-while-revalidate=86400');
    } catch (e) {
        console.error('api/home: usando home.html sin inyección:', e?.message || e);
        send(html, 'public, s-maxage=10, stale-while-revalidate=60');
    }
}
