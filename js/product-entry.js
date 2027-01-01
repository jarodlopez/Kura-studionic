const PROD_CACHE_KEY = 'kura_store_cache';
const PROD_CACHE_TTL = 20 * 60 * 1000;

if (new URLSearchParams(window.location.search).get('refresh') === '1') {
    try { localStorage.removeItem(PROD_CACHE_KEY); } catch {}
}

function KuraProduct() {
    const { useState, useEffect } = React;

    const [product, setProduct] = useState(null);
    const [allProducts, setAllProducts] = useState([]);
    const [storeConfig, setStoreConfig] = useState({});
    const [isLoading, setIsLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);

    const [selectedSize, setSelectedSize] = useState('');
    const [mainImageIndex, setMainImageIndex] = useState(0);
    const [isSizeModalOpen, setIsSizeModalOpen] = useState(false);
    const [isCartOpen, setIsCartOpen] = useState(false);

    const [cart, setCart] = useState(() => { try { return JSON.parse(localStorage.getItem('kura_cart')) || []; } catch { return []; } });
    const [shippingZone, setShippingZone] = useState(''); // sin zona por defecto: la elige el cliente
    const [discountCodes, setDiscountCodes] = useState([]);
    const [discountInput, setDiscountInput] = useState('');
    const [appliedDiscount, setAppliedDiscount] = useState(null);
    const [discountError, setDiscountError] = useState('');

    useEffect(() => { localStorage.setItem('kura_cart', JSON.stringify(cart)); }, [cart]);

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

    useEffect(() => {
        const productId = window.location.pathname.replace(/^\/producto\//, '');
        if (!productId) { window.location.replace('/'); return; }

        const load = async () => {
            const t0 = performance.now();
            let gateUrls = [];
            setIsLoading(true);
            try {
                const snap = await db.collection("products").doc(productId).get();
                if (!snap.exists) { setNotFound(true); setIsLoading(false); return; }
                const prod = { id: snap.id, ...snap.data() };
                if (!prod.title) { setNotFound(true); setIsLoading(false); return; }
                setProduct(prod);
                gateUrls = [optimizeImg(prod.images?.[0], 900)].filter(Boolean);
                document.title = `${prod.title} – KURA STUDIO`;

                let conf = {}, codes = [], prods = [];
                try {
                    const raw = localStorage.getItem(PROD_CACHE_KEY);
                    if (raw) {
                        const parsed = JSON.parse(raw);
                        if (Date.now() - parsed.ts < PROD_CACHE_TTL) {
                            conf = parsed.config || {};
                            codes = parsed.codes || [];
                            prods = parsed.products || [];
                        }
                    }
                } catch {}

                if (!Object.keys(conf).length) {
                    const confSnap = await db.collection("settings").doc("store").get();
                    conf = confSnap.exists ? confSnap.data() : {};
                }
                if (!codes.length) {
                    const codesSnap = await db.collection("discountCodes").get();
                    codes = codesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
                }
                if (!prods.length) {
                    const relSnap = await db.collection("products").limit(20).get();
                    prods = relSnap.docs.map(d => ({ id: d.id, ...d.data() }));
                }

                setStoreConfig(conf);
                setDiscountCodes(codes);
                setAllProducts(prods);
                trackEvent('product_view', { productId: prod.id, productTitle: prod.title, category: prod.category || '' });
                gaEvent('view_item', { currency: GA_CURRENCY, value: getPrice(prod), items: gaItems([prod]) });
            } catch (e) { console.error(e); setNotFound(true); }
            // Muestra la página en cuanto carga la foto principal, sin espera mínima.
            await kuraGate(t0, gateUrls, 0);
            setIsLoading(false);
        };
        load();
    }, []);

    if (isLoading) return (
        <div className="flex items-center justify-center h-screen bg-black">
            <KuraLoader size={168} />
        </div>
    );

    if (notFound) return (
        <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
            <p className="font-bebas text-5xl text-zinc-600">PRODUCTO NO ENCONTRADO</p>
            <button onClick={() => window.location.href = '/'} className="brutalist-btn px-8 py-3 text-xl">VOLVER AL INICIO</button>
        </div>
    );

    const needsSize = (prod) => {
        if (selectedSize || !(prod.sizes?.length > 0)) return false;
        alert('SELECCIONA UNA TALLA PARA CONTINUAR');
        return true;
    };

    // Agrega la prenda y devuelve el carrito actualizado.
    const pushToCart = (prod) => {
        const sizeToSave = selectedSize || 'ÚNICA';
        const next = [...cart, { ...prod, selectedSize: sizeToSave, cartId: Date.now() }];
        setCart(next);
        trackEvent('add_to_cart', { productId: prod.id, productTitle: prod.title, price: getPrice(prod) });
        gaEvent('add_to_cart', { currency: GA_CURRENCY, value: getPrice(prod), items: gaItems([{ ...prod, selectedSize: sizeToSave }]) });
        return next;
    };

    const addToCart = (prod) => {
        if (needsSize(prod)) return;
        pushToCart(prod);
        setIsCartOpen(true);
    };

    // Va directo al checkout. Si esa prenda y talla ya están en el carrito, no la duplica.
    const buyNow = (prod) => {
        if (needsSize(prod)) return;
        const size = selectedSize || 'ÚNICA';
        const alreadyIn = cart.some(i => i.id === prod.id && i.selectedSize === size);
        const next = alreadyIn ? cart : pushToCart(prod);
        // Se guarda aquí porque la página navega antes de que corra el efecto que persiste el carrito.
        localStorage.setItem('kura_cart', JSON.stringify(next));
        localStorage.setItem('kura_checkout_meta', JSON.stringify({ shippingZone, appliedDiscount }));
        window.location.href = '/checkout';
    };

    const openProduct = (p) => { window.location.href = `/producto/${p.id}`; };
    const closeProduct = () => { window.history.length > 1 ? window.history.back() : window.location.href = '/'; };

    return (
        <div className="min-h-screen relative flex flex-col text-sm bg-black">
            <div className="marquee-container font-bebas text-lg tracking-[0.2em] z-50">
                <div className="marquee-content animate-marquee">REAL DROP FOR REAL FANS // ENTREGAS DE 24 a 72 HORAS // REAL DROP FOR REAL FANS // ENTREGAS DE 24 a 72 HORAS // REAL DROP FOR REAL FANS //</div>
            </div>

            <header className="px-4 md:px-8 py-4 flex justify-between items-center border-b border-zinc-900 bg-black/95 backdrop-blur-md sticky top-0 z-40">
                <div className="cursor-pointer" onClick={() => window.location.href = '/'}>
                    <h1 className="m-0 leading-none"><img src="/logo-kura.png" alt="KURA STUDIO" width="64" height="58" className="logo-aura h-9 md:h-11 w-auto select-none" decoding="async" draggable={false} /></h1>
                </div>
                <button onClick={() => setIsCartOpen(true)} className="relative p-2 hover:text-kuraRed transition-colors" aria-label="Abrir carrito">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/>
                        <line x1="3" y1="6" x2="21" y2="6"/>
                        <path d="M16 10a4 4 0 01-8 0"/>
                    </svg>
                    {cart.length > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 bg-kuraRed text-black text-[9px] font-bold rounded-full min-w-[16px] h-4 flex items-center justify-center px-0.5 leading-none">
                            {cart.length > 9 ? '9+' : cart.length}
                        </span>
                    )}
                </button>
            </header>

            <div className="flex-1 w-full max-w-[1440px] mx-auto">
                <ProductDetailView
                    selectedProduct={product}
                    closeProduct={closeProduct}
                    products={allProducts}
                    openProduct={openProduct}
                    addToCart={addToCart}
                    buyNow={buyNow}
                    selectedSize={selectedSize}
                    setSelectedSize={setSelectedSize}
                    mainImageIndex={mainImageIndex}
                    setMainImageIndex={setMainImageIndex}
                    setIsSizeModalOpen={setIsSizeModalOpen}
                    storeConfig={storeConfig}
                />
            </div>

            <footer className="py-4 text-center border-t border-zinc-900/50">
                <p style={{ fontFamily: "'DM Sans', sans-serif", fontWeight: 300, letterSpacing: '0.08em' }} className="text-[10px] text-zinc-700 flex justify-center items-center gap-2">
                    powered by <a href="https://kodialabs-chi.vercel.app" target="_blank" rel="noopener noreferrer" aria-label="Kodialabs" title="Kodialabs" className="inline-block"><img src="/kodialabs-logo.png" alt="Kodialabs" width="72" height="16" loading="lazy" className="kodia-logo h-4 w-auto select-none" style={{ position: "relative", top: "-3px" }} draggable={false} /></a>
                </p>
            </footer>

            <SizeModal isSizeModalOpen={isSizeModalOpen} setIsSizeModalOpen={setIsSizeModalOpen} storeConfig={storeConfig} />

            <MiniCart
                isCartOpen={isCartOpen}
                setIsCartOpen={setIsCartOpen}
                cart={cart}
                setCart={setCart}
                discountInput={discountInput}
                setDiscountInput={setDiscountInput}
                appliedDiscount={appliedDiscount}
                applyDiscount={applyDiscount}
                removeDiscount={removeDiscount}
                discountError={discountError}
                discountAmount={discountAmount}
                cartSubtotal={cartSubtotal}
                cartTotal={cartTotal}
                currentShippingCost={currentShippingCost}
                shippingZone={shippingZone}
                setShippingZone={setShippingZone}
            />

            <ChatBot />

            <button
                onClick={() => setIsCartOpen(true)}
                aria-label="Ver carrito"
                className={`fixed bottom-6 right-4 z-[100] flex items-center gap-2 bg-kuraRed text-black font-bebas text-lg rounded-full transition-all duration-300 ${cart.length > 0 ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-4 pointer-events-none'}`}
                style={{ padding: '0.7rem 1.4rem 0.7rem 1.1rem', boxShadow: '0 4px 28px rgba(255,0,60,0.55), 0 2px 8px rgba(0,0,0,0.5)' }}
            >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/>
                    <line x1="3" y1="6" x2="21" y2="6"/>
                    <path d="M16 10a4 4 0 01-8 0"/>
                </svg>
                {cart.length} {cart.length === 1 ? 'ARTÍCULO' : 'ARTÍCULOS'}
            </button>
        </div>
    );
}

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<KuraProduct />);
