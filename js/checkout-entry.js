// Globals disponibles desde checkout.html: React, ReactDOM, db, firebase, IMGBB_API_KEY
// Utils: getPrice, optimizeImg, trackEvent, compressImage, uploadToImgBB, SmoothImage
// Componente: PaymentModule (js/components/PaymentModule.js)

const PENDING_KEY = 'kura_pending_order';

// Cuentas por defecto (las que se usaban antes). Se muestran mientras el admin
// no configure cuentas propias en la pestaña PAGOS.
const DEFAULT_BANKS = [
    { id: 'bac', name: 'BAC', accountNumber: '367298642', holder: 'KATHY VALESKA MEMBREÑO MEDINA', currency: 'C$', logoUrl: '' },
    { id: 'lafise', name: 'LAFISE', accountNumber: '117240166', holder: 'KATHY VALESKA MEMBREÑO MEDINA', currency: 'C$', logoUrl: '' },
];

// Iconos del formulario (trazo, 24x24)
const FIELD_ICONS = {
    user: <><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></>,
    phone: <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/>,
    mail: <><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 7l-10 6L2 7"/></>,
    pin: <><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></>,
    truck: <><rect x="1" y="3" width="15" height="13"/><path d="M16 8h4l3 3v5h-7V8z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></>,
};
const FieldIcon = ({ name, size = 20, className = '' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`text-kuraRed shrink-0 ${className}`}>{FIELD_ICONS[name]}</svg>
);
// Campo con icono a la izquierda
const Field = ({ icon, children }) => (
    <div className="relative">
        <FieldIcon name={icon} className="absolute left-4 top-[15px] pointer-events-none" />
        {children}
    </div>
);

function CheckoutApp() {
    const { useState, useEffect } = React;

    const [cart] = useState(() => {
        try { return JSON.parse(localStorage.getItem('kura_cart')) || []; } catch { return []; }
    });
    const [meta] = useState(() => {
        try { return JSON.parse(localStorage.getItem('kura_checkout_meta')) || {}; } catch { return {}; }
    });

    const [shippingZone, setShippingZone] = useState(meta.shippingZone || '');
    const [zoneError, setZoneError] = useState(false);
    const zoneRef = React.useRef(null);
    const [appliedDiscount, setAppliedDiscount] = useState(meta.appliedDiscount || null);
    const [discountCodes, setDiscountCodes] = useState([]);
    const [discountInput, setDiscountInput] = useState('');
    const [discountError, setDiscountError] = useState('');

    const [bankAccounts, setBankAccounts] = useState(DEFAULT_BANKS);
    const [formData, setFormData] = useState({ name: '', phone: '', address: '', email: '' });
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [showSummary, setShowSummary] = useState(false); // solo móvil

    // Orden activa (recién creada o reanudada desde caché) y estado de pago
    const [activeOrder, setActiveOrder] = useState(() => {
        try { return JSON.parse(localStorage.getItem(PENDING_KEY)) || null; } catch { return null; }
    });
    const [paid, setPaid] = useState(false);
    const [paidInfo, setPaidInfo] = useState(null); // { receiptUrl, reference } del comprobante recién enviado

    // Con una orden sin pagar Y un carrito nuevo, el cliente elige con cuál seguir
    // (salvo que venga del aviso "continuar pago" del carrito: ?orden=pendiente).
    const [mustChoose, setMustChoose] = useState(() =>
        !!activeOrder && cart.length > 0 && new URLSearchParams(window.location.search).get('orden') !== 'pendiente');
    // La orden anterior sigue en caché hasta que se confirme la nueva, por si se arrepiente.
    const startNewOrder = () => { setActiveOrder(null); setMustChoose(false); window.scrollTo(0, 0); };
    const resumeOrder = () => { setMustChoose(false); window.scrollTo(0, 0); };

    // GA4: begin_checkout una sola vez, cuando el cliente llega al formulario con su carrito
    const checkoutTracked = React.useRef(false);
    useEffect(() => {
        if (cart.length > 0 && !activeOrder && !checkoutTracked.current) {
            checkoutTracked.current = true;
            gaEvent('begin_checkout', { currency: GA_CURRENCY, value: gaValue(cart), coupon: meta.appliedDiscount?.code || undefined, items: gaItems(cart) });
        }
    }, [activeOrder]);

    useEffect(() => {
        db.collection("discountCodes").get().then(snap => {
            setDiscountCodes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        }).catch(() => {});
        db.collection("settings").doc("store").get().then(doc => {
            const configured = doc.exists ? doc.data().bankAccounts : null;
            if (configured && configured.length) setBankAccounts(configured);
        }).catch(() => {});
    }, []);

    const shippingRates = { managua: 100, departamentos: 165 };
    const currentShippingCost = shippingRates[shippingZone] || 0;
    const cartSubtotal = cart.reduce((a, b) => a + getPrice(b), 0);
    const discountAmount = appliedDiscount
        ? (appliedDiscount.type === 'percent'
            ? Math.round(cartSubtotal * appliedDiscount.value / 100)
            : Math.min(appliedDiscount.value, cartSubtotal))
        : 0;
    const cartTotal = cartSubtotal - discountAmount + (cart.length > 0 ? currentShippingCost : 0);

    const applyDiscount = () => {
        setDiscountError('');
        const code = discountInput.toUpperCase().trim();
        const found = discountCodes.find(c => c.code === code && c.active);
        if (!found) { setDiscountError('CÓDIGO INVÁLIDO O INACTIVO'); return; }
        if (found.expiryDate && new Date(found.expiryDate) < new Date()) { setDiscountError('CÓDIGO EXPIRADO'); return; }
        if (found.usageLimit > 0 && found.usageCount >= found.usageLimit) { setDiscountError('CÓDIGO SIN USOS DISPONIBLES'); return; }
        setAppliedDiscount(found);
    };
    const removeDiscount = () => { setAppliedDiscount(null); setDiscountInput(''); setDiscountError(''); };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (cart.length === 0 || isSubmitting) return;
        // Obligatoria: define el costo de envío que el cliente va a transferir.
        if (!shippingZone) {
            setZoneError(true);
            zoneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }
        setIsSubmitting(true);
        try {
            const orderNum = `KURA-${Math.floor(100000 + Math.random() * 900000)}`;
            // Token auto-generado al crear la orden (evita escrituras posteriores a Firestore).
            const paymentToken = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
            const shippingZoneLabel = shippingZone === 'managua' ? 'Managua' : 'Departamentos';
            const order = {
                orderNumber: orderNum,
                customer: formData,
                items: cart,
                subtotal: cartSubtotal,
                discountCode: appliedDiscount?.code || null,
                discountAmount,
                shippingZone: shippingZoneLabel,
                shippingCost: currentShippingCost,
                total: cartTotal,
                date: new Date().toISOString(),
                status: 'awaiting_payment',
                seenByAdmin: false,
                paymentToken,
                paymentReference: null,
                attribution: getAttribution(),
            };
            await db.collection("orders").doc(orderNum).set(order);
            fetch('/api/email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'order_created', orderNumber: orderNum, token: paymentToken }), keepalive: true }).catch(() => {});
            trackEvent('checkout_started', { itemCount: cart.length, subtotal: cartSubtotal });
            gaEvent('add_shipping_info', { currency: GA_CURRENCY, value: gaValue(cart), coupon: appliedDiscount?.code || undefined, shipping_tier: shippingZoneLabel, items: gaItems(cart) });

            if (appliedDiscount) {
                db.collection("discountCodes").doc(appliedDiscount.id).update({
                    usageCount: firebase.firestore.FieldValue.increment(1)
                });
            }

            // La orden queda cacheada hasta que suba el comprobante o cancele.
            localStorage.setItem(PENDING_KEY, JSON.stringify(order));
            localStorage.removeItem('kura_cart');
            localStorage.removeItem('kura_checkout_meta');

            setActiveOrder(order);
        } catch {
            alert("Ocurrió un error. Verifica tu conexión e intenta de nuevo.");
        }
        setIsSubmitting(false);
    };

    const handlePaid = (info) => {
        if (info) setPaidInfo(info);
        // GA4 purchase: se dispara cuando el cliente sube el comprobante (pago por transferencia).
        try {
            const o = activeOrder;
            if (o) {
                const flag = 'kura_ga_purchase_' + o.orderNumber;
                if (!localStorage.getItem(flag)) {
                    localStorage.setItem(flag, '1');
                    gaEvent('purchase', {
                        transaction_id: o.orderNumber,
                        currency: GA_CURRENCY,
                        value: (o.total || 0) - (o.shippingCost || 0),
                        shipping: o.shippingCost || 0,
                        coupon: o.discountCode || undefined,
                        items: gaItems(o.items),
                    });
                }
            }
        } catch (e) {}
        localStorage.removeItem(PENDING_KEY); setPaid(true);
    };
    const handleCancelOrder = async () => {
        if (!window.confirm('¿Seguro que quieres cancelar esta orden? Perderás el progreso del pago.')) return;
        // Marca la orden como cancelada en Firestore para que no quede "viva" en el admin.
        // Intenta el endpoint seguro y, si falla, escribe directo a Firestore (las reglas
        // permiten pasar de 'awaiting_payment' a 'cancelled').
        if (activeOrder?.orderNumber) {
            let done = false;
            try {
                const res = await fetch('/api/payment', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'cancel', orderNumber: activeOrder.orderNumber, token: activeOrder.paymentToken }),
                });
                done = res.ok;
            } catch {}
            if (!done) {
                try { await db.collection('orders').doc(activeOrder.orderNumber).update({ status: 'cancelled' }); } catch {}
            }
        }
        localStorage.removeItem(PENDING_KEY);
        window.location.href = '/';
    };

    // --- Pago completado ---
    if (paid) {
        const o = activeOrder || {};
        // Mensaje de WhatsApp con los datos de la compra. El link del PRIMER producto va
        // antes que el del comprobante para que WhatsApp lo use como vista previa
        // (imagen + título, vía las etiquetas OG que sirve middleware.js).
        const buildPaidWaUrl = () => {
            const origin = window.location.origin;
            const items = Array.isArray(o.items) ? o.items : [];
            const L = [];
            L.push('✅ *COMPROBANTE DE PAGO ENVIADO*');
            L.push(`Orden: *${o.orderNumber || ''}*`);
            if (o.customer?.name) L.push(`Cliente: ${o.customer.name}`);
            L.push(`Total: C$ ${o.total ?? ''}`);
            if (paidInfo?.reference) L.push(`Referencia: ${paidInfo.reference}`);
            L.push('Estado: pendiente de validar el pago');
            if (items.length) {
                L.push('', '🛍️ *Prendas:*');
                items.forEach(i => {
                    L.push(`▪️ ${i.title}${i.selectedSize ? ` (${i.selectedSize})` : ''} — C$ ${getPrice(i)}`);
                    if (i.id) L.push(`${origin}/producto/${i.id}`);
                });
            }
            const receipt = paidInfo?.receiptUrl || o.receiptUrl;
            if (receipt) L.push('', `🧾 Comprobante: ${receipt}`);
            L.push('', 'Hola KURA STUDIO, ¿me ayudan a validar mi pago? 🖤');
            return `https://wa.me/50587091008?text=${encodeURIComponent(L.join('\n'))}`;
        };
        return (
            <div className="min-h-screen bg-black flex flex-col items-center justify-center p-4">
                <style>{`
                    @keyframes kuraCheckPulse {
                        0%   { transform: scale(1);    box-shadow: 0 0 0 0 rgba(34,197,94,0.55); }
                        70%  { transform: scale(1.06); box-shadow: 0 0 0 26px rgba(34,197,94,0); }
                        100% { transform: scale(1);    box-shadow: 0 0 0 0 rgba(34,197,94,0); }
                    }
                    @keyframes kuraCheckDraw { from { stroke-dashoffset: 40; } to { stroke-dashoffset: 0; } }
                `}</style>
                <div className="w-full max-w-md border border-zinc-700 bg-black rounded-2xl overflow-hidden">
                    <div className="p-8 space-y-6 text-center">
                        <img src="/logo-kura.png" alt="KURA STUDIO" width="64" height="58" className="h-14 w-auto mx-auto select-none" draggable={false} />
                        <div className="mx-auto flex items-center justify-center rounded-full"
                            style={{ width: 112, height: 112, background: '#ffffff', border: '6px solid #22c55e', animation: 'kuraCheckPulse 1.8s ease-out infinite' }}>
                            <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" strokeDasharray="40" style={{ animation: 'kuraCheckDraw 0.7s ease-out 0.2s both' }} />
                            </svg>
                        </div>
                        <div>
                            <h2 className="font-bebas text-3xl text-white tracking-widest leading-tight">PAGO EN VALIDACIÓN</h2>
                            <p className="font-bebas text-2xl text-kuraRed mt-1">{o.orderNumber}</p>
                        </div>
                        <p className="text-zinc-300 text-sm leading-relaxed">
                            Recibimos tu comprobante. Estamos validando tu pago; en las próximas 24 horas te contactaremos por WhatsApp para coordinar la entrega. 🖤
                        </p>
                        <a href={buildPaidWaUrl()} target="_blank" rel="noopener noreferrer"
                            onClick={() => trackEvent('whatsapp_click', { source: 'paid_receipt', orderNumber: o.orderNumber })}
                            className="flex items-center justify-center gap-3 w-full px-5 py-4 rounded-xl font-bold tracking-wide leading-snug text-sm text-black transition-transform hover:scale-[1.02]"
                            style={{ background: '#25D366' }}>
                            <svg width="28" height="28" viewBox="0 0 24 24" fill="#000" className="shrink-0"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                            ENVIAR COMPROBANTE POR WHATSAPP
                        </a>
                        <a href="/" className="block w-full py-3 text-xs font-bold tracking-widest text-zinc-300 hover:text-white transition-colors border border-zinc-700 hover:border-zinc-600 rounded-xl text-center">
                            VOLVER A LA TIENDA
                        </a>
                    </div>
                </div>
            </div>
        );
    }

    // --- Orden sin pagar + carrito nuevo: elegir ---
    if (mustChoose) {
        const pendingTitles = (activeOrder.items || []).map(i => i.title).join(', ');
        const cartTitles = cart.map(i => i.title).join(', ');
        return (
            <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center p-4">
                <div className="w-full max-w-md space-y-4">
                    <div className="text-center mb-6">
                        <h1 className="font-bebas text-3xl tracking-widest leading-tight">¿QUÉ QUIERES PAGAR?</h1>
                        <p className="text-zinc-300 text-sm mt-2">Tienes una orden anterior sin pagar. Si la pagas primero, tu carrito nuevo se queda guardado.</p>
                    </div>
                    <div className="border border-kuraRed bg-zinc-950 rounded-2xl p-5 space-y-4">
                        <div>
                            <p className="font-bold text-sm">Tu carrito nuevo</p>
                            <p className="text-zinc-300 text-xs mt-1 line-clamp-2">{cartTitles}</p>
                            <p className="text-kuraRed font-mono font-bold mt-2">C$ {cartTotal} <span className="text-zinc-300 text-xs font-normal">{shippingZone ? 'con envío' : 'sin envío'}</span></p>
                        </div>
                        <button type="button" onClick={startNewOrder} className="brutalist-btn w-full py-4 text-xl">COMPRAR LO NUEVO</button>
                    </div>
                    <div className="border border-zinc-700 bg-zinc-950 rounded-2xl p-5 space-y-4">
                        <div>
                            <p className="font-bold text-sm">Orden {activeOrder.orderNumber}</p>
                            <p className="text-zinc-300 text-xs mt-1 line-clamp-2">{pendingTitles}</p>
                            <p className="font-mono font-bold mt-2">C$ {activeOrder.total} <span className="text-zinc-300 text-xs font-normal">con envío</span></p>
                        </div>
                        <button type="button" onClick={resumeOrder} className="brutalist-btn-outline w-full py-4 text-xl">PAGAR ESTA ORDEN</button>
                    </div>
                </div>
            </div>
        );
    }

    // --- Orden activa: módulo de pago (recién creada o reanudada) ---
    if (activeOrder) {
        return (
            <div className="min-h-screen bg-black text-white">
                <header className="px-4 py-4 flex items-center justify-center border-b border-zinc-900 bg-black/95 backdrop-blur-md sticky top-0 z-40">
                    <span className="text-zinc-400 text-xs font-mono mr-2">🔒</span>
                    <h1 className="font-bebas text-2xl tracking-widest leading-none whitespace-nowrap">PAGO SEGURO</h1>
                </header>
                <div className="p-4 pb-12">
                    <PaymentModule
                        order={activeOrder}
                        bankAccounts={bankAccounts}
                        waNumber="50587091008"
                        onPaid={handlePaid}
                        onCancel={handleCancelOrder}
                    />
                </div>
            </div>
        );
    }

    // --- Carrito vacío ---
    if (cart.length === 0) {
        return (
            <div className="min-h-screen bg-black flex flex-col items-center justify-center gap-6 p-8">
                <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-700"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg>
                <h1 className="font-bebas text-4xl text-zinc-400">CARRITO VACÍO</h1>
                <p className="text-zinc-300 text-sm">No hay artículos para pagar.</p>
                <a href="/" className="brutalist-btn px-10 py-4 text-xl">← VOLVER A LA TIENDA</a>
            </div>
        );
    }

    // --- Formulario principal ---
    return (
        <div className="min-h-screen bg-black text-white">
            <header className="px-4 md:px-8 py-4 grid grid-cols-[1fr_auto_1fr] items-center border-b border-zinc-900 bg-black/95 backdrop-blur-md sticky top-0 z-40">
                <a href="/" aria-label="Volver a la tienda" className="justify-self-start py-2 pr-3 flex items-center gap-2 text-zinc-300 hover:text-white transition-colors text-sm font-bold tracking-widest">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                    <span className="hidden sm:inline">TIENDA</span>
                </a>
                <h1 className="font-bebas text-2xl tracking-widest leading-none whitespace-nowrap">FINALIZAR COMPRA</h1>
                <span></span>
            </header>

            <div className="max-w-5xl mx-auto p-4 md:p-8">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">

                    {/* Resumen del pedido */}
                    <div className="md:sticky md:top-24">
                        {/* En móvil el resumen va en una línea desplegable para que el formulario quede a la vista */}
                        <button type="button" onClick={() => setShowSummary(!showSummary)} aria-expanded={showSummary}
                            className="md:hidden w-full flex items-center justify-between gap-3 border border-zinc-700 bg-zinc-950 rounded-xl px-4 py-3 text-left">
                            <span className="text-sm text-zinc-300">{showSummary ? 'Ocultar' : 'Ver'} resumen ({cart.length} {cart.length === 1 ? 'prenda' : 'prendas'}) {showSummary ? '▴' : '▾'}</span>
                            <span className="font-mono font-bold text-kuraRed whitespace-nowrap">C$ {cartTotal}</span>
                        </button>
                        <div className={`${showSummary ? 'block mt-4' : 'hidden'} md:block md:mt-0 space-y-4`}>
                        <h2 className="hidden md:block font-bebas text-xl text-zinc-300 tracking-widest border-b border-zinc-700 pb-3">RESUMEN DEL PEDIDO</h2>
                        <div className="space-y-3">
                            {cart.map(item => (
                                <div key={item.cartId} className="flex gap-3 border border-zinc-700 p-3 bg-zinc-950 rounded-xl">
                                    <img src={optimizeImg(item.images?.[0], 120)} onError={(e) => { if (item.images?.[0] && e.target.src !== item.images[0]) e.target.src = item.images[0]; }} className="w-14 h-16 object-cover border border-zinc-900 shrink-0 rounded-lg" decoding="async" draggable={false} alt={item.title} />
                                    <div className="flex-1 overflow-hidden">
                                        <p className="font-bebas text-lg leading-none text-zinc-100 line-clamp-2">{item.title}</p>
                                        <p className="text-xs text-zinc-300 mt-1 font-bold">TALLA: {item.selectedSize}</p>
                                        {item.discountPrice && item.discountPrice > 0 ? (
                                            <div className="mt-1 flex items-center gap-2">
                                                <span className="text-kuraRed text-sm font-mono font-bold">C$ {item.discountPrice}</span>
                                                <span className="text-zinc-400 text-xs font-mono line-through">C$ {item.price}</span>
                                            </div>
                                        ) : (
                                            <p className="text-kuraRed text-sm mt-1 font-mono font-bold">C$ {item.price}</p>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Descuento */}
                        <div className="border border-zinc-700 p-4 bg-zinc-950 rounded-xl">
                            <p className="text-xs text-zinc-300 mb-3 font-bold uppercase tracking-widest">CÓDIGO DE DESCUENTO</p>
                            {appliedDiscount ? (
                                <div className="flex items-center justify-between bg-kuraRed/10 border border-kuraRed p-3 rounded-lg">
                                    <div>
                                        <span className="text-kuraRed font-bebas text-xl">{appliedDiscount.code}</span>
                                        <span className="text-green-400 text-xs ml-3">
                                            {appliedDiscount.type === 'percent' ? `${appliedDiscount.value}% OFF` : `C$ ${appliedDiscount.value} OFF`}
                                        </span>
                                    </div>
                                    <button type="button" onClick={removeDiscount} className="text-zinc-300 hover:text-white text-xs font-bold">✕ QUITAR</button>
                                </div>
                            ) : (
                                <div className="flex gap-2">
                                    <input type="text" placeholder="INGRESA TU CÓDIGO" value={discountInput} onChange={e => setDiscountInput(e.target.value.toUpperCase())} className="flex-1 bg-black border border-zinc-500 p-3 text-white text-base placeholder:text-zinc-400 outline-none focus:border-kuraRed transition-colors font-mono tracking-widest rounded-lg" />
                                    <button type="button" onClick={applyDiscount} className="px-4 bg-zinc-800 hover:bg-kuraRed hover:text-black text-white text-xs font-bold transition-colors border border-zinc-700 whitespace-nowrap rounded-lg">APLICAR</button>
                                </div>
                            )}
                            {discountError && <p className="text-red-400 text-sm mt-2 font-mono">{discountError}</p>}
                        </div>

                        {/* Aviso de tiempo de entrega */}
                        <div className="flex items-center gap-3 border border-kuraRed/40 bg-kuraRed/5 rounded-xl p-3">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="text-kuraRed shrink-0">
                                <rect x="1" y="3" width="15" height="13"/>
                                <polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/>
                                <circle cx="5.5" cy="18.5" r="2.5"/>
                                <circle cx="18.5" cy="18.5" r="2.5"/>
                            </svg>
                            <div className="flex-1 min-w-0">
                                <p className="font-bebas text-base tracking-widest text-white leading-none">ENTREGAS EN 24–72 HORAS</p>
                                <p className="text-xs text-zinc-300 mt-1 font-mono uppercase tracking-tight">A TODA NICARAGUA · TRAS VERIFICAR PAGO</p>
                            </div>
                        </div>

                        {/* Total */}
                        <div className="bg-zinc-950 border border-zinc-700 p-4 font-mono text-sm rounded-xl">
                            <div className="flex justify-between mb-2 text-zinc-300"><span>SUBTOTAL</span><span className="font-mono">C$ {cartSubtotal}</span></div>
                            {discountAmount > 0 && (
                                <div className="flex justify-between mb-2 text-green-400 font-bold">
                                    <span>DESCUENTO ({appliedDiscount.code})</span><span className="font-mono">- C$ {discountAmount}</span>
                                </div>
                            )}
                            <div className="flex justify-between mb-2 text-zinc-300"><span>ENVÍO{shippingZone ? ` (${shippingZone === 'managua' ? 'Managua' : 'Departamentos'})` : ''}</span><span className="font-mono">{shippingZone ? `C$ ${currentShippingCost}` : 'Elige tu zona'}</span></div>
                            <div className="flex justify-between pt-3 border-t border-zinc-700 items-end mt-2">
                                <span className="font-bebas text-lg text-white">TOTAL</span>
                                <span className="font-mono font-bold text-2xl text-kuraRed leading-none">C$ {cartTotal}</span>
                            </div>
                        </div>
                        </div>
                    </div>

                    {/* Datos de entrega */}
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <h2 className="font-bebas text-xl text-zinc-300 tracking-widest border-b border-zinc-700 pb-3">DATOS DE ENTREGA</h2>
                        <Field icon="user">
                            <input aria-label="Nombre completo" required type="text" placeholder="NOMBRE COMPLETO"
                                value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value.toUpperCase() })}
                                className="w-full bg-black border border-zinc-500 p-3 pl-12 text-white placeholder:text-zinc-400 outline-none focus:border-kuraRed transition-colors rounded-xl" />
                        </Field>
                        <Field icon="phone">
                            <input aria-label="Teléfono" required type="tel" placeholder="TELÉFONO (Ej: 8888 8888)"
                                value={formData.phone} onChange={e => setFormData({ ...formData, phone: e.target.value })}
                                className="w-full bg-black border border-zinc-500 p-3 pl-12 text-white placeholder:text-zinc-400 outline-none focus:border-kuraRed transition-colors rounded-xl" />
                        </Field>
                        <Field icon="mail">
                            <input aria-label="Email (opcional)" type="email" placeholder="EMAIL (OPCIONAL)" autoComplete="email"
                                value={formData.email} onChange={e => setFormData({ ...formData, email: e.target.value.trim().toLowerCase() })}
                                className="w-full bg-black border border-zinc-500 p-3 pl-12 text-white placeholder:text-zinc-400 outline-none focus:border-kuraRed transition-colors rounded-xl" />
                        </Field>
                        <p className="text-zinc-400 text-xs !mt-1.5 pl-1">Te enviamos ahí la confirmación de tu pedido.</p>
                        <Field icon="pin">
                            <textarea aria-label="Dirección exacta" required placeholder="DIRECCIÓN EXACTA"
                                value={formData.address} onChange={e => setFormData({ ...formData, address: e.target.value.toUpperCase() })}
                                className="w-full bg-black border border-zinc-500 p-3 pl-12 text-white placeholder:text-zinc-400 outline-none focus:border-kuraRed h-24 resize-none transition-colors rounded-xl"></textarea>
                        </Field>

                        {/* Zona de envío */}
                        <div ref={zoneRef}>
                            <p className="text-xs text-zinc-300 mb-2 font-bold uppercase tracking-widest flex items-center gap-2"><FieldIcon name="truck" size={18} />ZONA DE ENVÍO *</p>
                            <div className="flex gap-2">
                                <button type="button" aria-pressed={shippingZone === 'managua'} onClick={() => { setShippingZone('managua'); setZoneError(false); }} className={`flex-1 py-3 text-xs font-bold transition-all rounded-xl border-2 ${shippingZone === 'managua' ? 'bg-kuraRed text-black border-kuraRed' : zoneError ? 'bg-transparent text-zinc-300 border-kuraRed' : 'bg-transparent text-zinc-300 border-zinc-500'}`}>
                                    MANAGUA<br /><span className="font-mono font-normal">C$ 100</span>
                                </button>
                                <button type="button" aria-pressed={shippingZone === 'departamentos'} onClick={() => { setShippingZone('departamentos'); setZoneError(false); }} className={`flex-1 py-3 text-xs font-bold transition-all rounded-xl border-2 ${shippingZone === 'departamentos' ? 'bg-kuraRed text-black border-kuraRed' : zoneError ? 'bg-transparent text-zinc-300 border-kuraRed' : 'bg-transparent text-zinc-300 border-zinc-500'}`}>
                                    DEPTO.<br /><span className="font-mono font-normal">C$ 165</span>
                                </button>
                            </div>
                            {zoneError && <p role="alert" className="text-red-400 text-sm mt-2">Elige tu zona de envío para calcular el total.</p>}
                        </div>

                        <div className="md:hidden flex justify-between items-end pt-2">
                            <span className="font-bebas text-lg leading-none">{shippingZone ? 'TOTAL CON ENVÍO' : 'TOTAL SIN ENVÍO'}</span>
                            <span className="font-mono font-bold text-2xl text-kuraRed leading-none">C$ {cartTotal}</span>
                        </div>

                        <p className="text-zinc-300 text-xs leading-relaxed text-center">
                            En el siguiente paso pagas por transferencia (subiendo tu comprobante) o coordinas por WhatsApp.
                        </p>

                        <button type="submit" disabled={isSubmitting}
                            className="brutalist-btn w-full py-4 text-xl flex justify-center items-center gap-3">
                            {isSubmitting ? (
                                <span className="animate-pulse">REGISTRANDO PEDIDO...</span>
                            ) : (
                                <>CONFIRMAR PEDIDO →</>
                            )}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
}

const KodiaFooter = () => (
    <footer className="py-5 text-center border-t border-zinc-900/50 bg-black">
        <p style={{ fontFamily: "'DM Sans', sans-serif", fontWeight: 300, letterSpacing: '0.08em' }} className="text-[10px] text-zinc-700 flex justify-center items-center gap-2">
            powered by <a href="https://kodialabs-chi.vercel.app" target="_blank" rel="noopener noreferrer" aria-label="Kodialabs" title="Kodialabs" className="inline-block"><img src="/kodialabs-logo.png" alt="Kodialabs" width="72" height="16" loading="lazy" className="kodia-logo h-4 w-auto select-none" style={{ position: "relative", top: "-3px" }} draggable={false} /></a>
        </p>
    </footer>
);

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<><CheckoutApp /><KodiaFooter /><ChatBot /></>);
