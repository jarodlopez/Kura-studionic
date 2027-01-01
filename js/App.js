const SITE_URL = 'https://kura-studiostore.vercel.app';
const DEFAULT_META = {
    title: 'KURA STUDIO | Ropa Streetwear Nicaragua',
    description: 'KURA STUDIO – Ropa streetwear auténtica hecha para los fans reales. Entregas en 24 a 72 horas en Nicaragua.',
    image: 'https://i.ibb.co/Q7V0K9jg/BOXY-DROP-KURA-12.png',
    url: SITE_URL + '/',
};

function updateMetaTags(product, category, storeConfig, categoryFallbackImg) {
    let meta;
    if (product) {
        meta = {
            title: `${product.title} – KURA STUDIO`,
            description: (product.description || '').slice(0, 155) ||
                `${product.title} en KURA STUDIO. Streetwear auténtico con entregas en Nicaragua.`,
            image: product.images?.[0] || DEFAULT_META.image,
            url: `${SITE_URL}/producto/${product.id}`,
        };
    } else if (category && category !== 'ALL') {
        meta = {
            title: `Colección ${category} – KURA STUDIO`,
            description: `Descubrí la colección ${category} de KURA STUDIO. Streetwear auténtico con entregas en Nicaragua.`,
            image: storeConfig?.categoryCovers?.[category] || categoryFallbackImg || DEFAULT_META.image,
            url: `${SITE_URL}/?category=${encodeURIComponent(category)}`,
        };
    } else {
        meta = DEFAULT_META;
    }

    document.title = meta.title;
    const setMeta = (sel, attr, val) => { const el = document.querySelector(sel); if (el) el.setAttribute(attr, val); };
    setMeta('meta[name="description"]', 'content', meta.description);
    setMeta('link[rel="canonical"]', 'href', meta.url);
    setMeta('meta[property="og:title"]', 'content', meta.title);
    setMeta('meta[property="og:description"]', 'content', meta.description);
    setMeta('meta[property="og:image"]', 'content', meta.image);
    setMeta('meta[property="og:url"]', 'content', meta.url);
    setMeta('meta[name="twitter:title"]', 'content', meta.title);
    setMeta('meta[name="twitter:description"]', 'content', meta.description);
    setMeta('meta[name="twitter:image"]', 'content', meta.image);

    const existing = document.getElementById('product-jsonld');
    if (existing) existing.remove();
}

// Permite limpiar el caché añadiendo ?refresh=1 a la URL
if (new URLSearchParams(window.location.search).get('refresh') === '1') {
    try { localStorage.removeItem('kura_store_cache'); } catch {}
}

function KuraStudio() {
    const { useState, useEffect } = React;

    // Datos inyectados por api/home.js en el HTML (si existen): la tienda pinta al instante
    // sin esperar a Firestore. Si no existen, se cargan como siempre.
    const SEED = window.__KURA_DATA__ || null;
    const [products, setProducts] = useState(SEED?.products || []);
    const [filteredProducts, setFilteredProducts] = useState(SEED?.products || []);
    const [storeConfig, setStoreConfig] = useState(SEED?.config || { heroSlides: [] });
    const [isLoading, setIsLoading] = useState(!SEED);

    const [activeCategory, setActiveCategory] = useState('ALL');
    const [searchQuery, setSearchQuery] = useState('');

    const [isCartOpen, setIsCartOpen] = useState(false);
    const [isMenuOpen, setIsMenuOpen] = useState(false);

    const [shippingZone, setShippingZone] = useState(''); // sin zona por defecto: la elige el cliente
    const [discountCodes, setDiscountCodes] = useState([]);
    const [discountInput, setDiscountInput] = useState('');
    const [appliedDiscount, setAppliedDiscount] = useState(null);
    const [discountError, setDiscountError] = useState('');

    const [popupBanners, setPopupBanners] = useState([]);
    const [isPopupVisible, setIsPopupVisible] = useState(false);

    // El pop-up sale una sola vez por visita, no en cada carga del inicio.
    const schedulePopup = () => {
        try { if (sessionStorage.getItem('kura_popup_seen')) return; } catch {}
        setTimeout(() => {
            setIsPopupVisible(true);
            try { sessionStorage.setItem('kura_popup_seen', '1'); } catch {}
        }, 2000);
    };

    const [cart, setCart] = useState(() => { try { return JSON.parse(localStorage.getItem('kura_cart')) || []; } catch { return []; } });
    useEffect(() => { localStorage.setItem('kura_cart', JSON.stringify(cart)); }, [cart]);

    const [hasPendingOrder] = useState(() => !!localStorage.getItem('kura_pending_order'));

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
        const CACHE_KEY = 'kura_store_cache';
        const CACHE_TTL = 20 * 60 * 1000;

        const loadFromCache = () => {
            try {
                const raw = localStorage.getItem(CACHE_KEY);
                if (!raw) return null;
                const { ts, products, config, codes, banners } = JSON.parse(raw);
                if (Date.now() - ts > CACHE_TTL) return null;
                return { products, config, codes, banners };
            } catch { return null; }
        };

        const saveToCache = (products, config, codes, banners) => {
            try {
                localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), products, config, codes, banners }));
            } catch {}
        };

        const fetchData = async () => {
            if (!SEED) setIsLoading(true);
            if (!sessionStorage.getItem('kura_session')) {
                sessionStorage.setItem('kura_session', '1');
                trackEvent('page_view');
            }
            try {
                if (SEED && Array.isArray(SEED.products)) {
                    // Productos, hero y pop-ups ya vienen en el HTML. Solo falta lo que no es público
                    // para el render inicial: los códigos de descuento (en segundo plano).
                    gaEvent('view_item_list', { item_list_name: 'Catálogo', items: gaItems(SEED.products.slice(0, 30)) });
                    const banners = SEED.banners || [];
                    if (banners.length > 0) { setPopupBanners(banners); schedulePopup(); }
                    let codes = [];
                    try {
                        const codesSnap = await db.collection("discountCodes").get();
                        codes = codesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                        setDiscountCodes(codes);
                    } catch (e) { console.error("Error cargando códigos", e); }
                    saveToCache(SEED.products, SEED.config || {}, codes, banners);
                    checkDynamicLink(SEED.products, SEED.config || {});
                    setIsLoading(false);
                    return;
                }
                const cached = loadFromCache();
                if (cached) {
                    setProducts(cached.products); setFilteredProducts(cached.products);
                    gaEvent('view_item_list', { item_list_name: 'Catálogo', items: gaItems(cached.products.slice(0, 30)) });
                    setStoreConfig(cached.config);
                    setDiscountCodes(cached.codes);
                    if (cached.banners.length > 0) {
                        setPopupBanners(cached.banners);
                        schedulePopup();
                    }
                    checkDynamicLink(cached.products, cached.config);
                } else {
                    const prodSnap = await db.collection("products").get();
                    const items = prodSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                    setProducts(items); setFilteredProducts(items);
                    gaEvent('view_item_list', { item_list_name: 'Catálogo', items: gaItems(items.slice(0, 30)) });

                    const confSnap = await db.collection("settings").doc("store").get();
                    const confData = confSnap.exists ? confSnap.data() : {};
                    setStoreConfig(confData);

                    const codesSnap = await db.collection("discountCodes").get();
                    const codes = codesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                    setDiscountCodes(codes);

                    const bannersSnap = await db.collection("popupBanners").get();
                    const activeBanners = bannersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })).filter(b => b.active);
                    if (activeBanners.length > 0) {
                        setPopupBanners(activeBanners);
                        schedulePopup();
                    }

                    saveToCache(items, confData, codes, activeBanners);
                    checkDynamicLink(items, confData);
                }
            } catch (error) { console.error("Error conectando al sistema", error); }
            setIsLoading(false);
        };
        fetchData();
    }, []);

    // Retira la pantalla de carga (#kura-splash, definida en home.html) cuando el anillo ya se
    // llenó (mín. 1.7 s) y el hero + las primeras fotos terminaron de cargar (tope 4.5 s).
    const splashDone = React.useRef(false);
    useEffect(() => {
        const el = document.getElementById('kura-splash');
        if (!el || splashDone.current || isLoading) return;
        splashDone.current = true;
        const urls = [];
        const hero = storeConfig.heroSlides?.[0]?.image;
        if (hero) urls.push(optimizeImg(hero, 1600));
        products.slice(0, 8).forEach(p => { if (p.images?.[0]) urls.push(optimizeImg(p.images[0], 600)); });
        kuraGate(window.__kuraT0 || 0, urls).then(() => {
            el.classList.add('kura-splash-out');
            try { sessionStorage.setItem('kura_splash', '1'); } catch {}
            setTimeout(() => el.remove(), 450);
        });
    }, [isLoading]);

    useEffect(() => {
        let result = [...products];
        if (activeCategory !== 'ALL') result = result.filter(p => p.category === activeCategory);
        if (searchQuery.trim() !== '') {
            const query = searchQuery.toUpperCase();
            result = result.filter(p =>
                p.title.toUpperCase().includes(query) ||
                (p.sku && p.sku.toUpperCase().includes(query)) ||
                (p.category && p.category.toUpperCase().includes(query))
            );
        }
        setFilteredProducts(result);
    }, [activeCategory, searchQuery, products]);

    const checkDynamicLink = (items, conf = {}) => {
        const params = new URLSearchParams(window.location.search);
        const productId = params.get('product');
        const categoryParam = params.get('category');
        if (productId) {
            // Redirect legacy ?product=ID links to the new product page
            window.location.replace(`/producto/${productId}`);
        } else if (categoryParam) {
            setActiveCategory(categoryParam);
            const fallbackImg = items.find(p => p.category === categoryParam)?.images?.[0];
            updateMetaTags(null, categoryParam, conf, fallbackImg);
        }
    };

    const openProduct = (product) => {
        gaEvent('select_item', { item_list_name: 'Catálogo', items: gaItems([product]) });
        window.location.href = `/producto/${product.id}`;
    };

    const openCategory = (cat) => {
        setActiveCategory(cat);
        if (cat === 'ALL') {
            window.history.pushState(null, '', window.location.pathname);
            updateMetaTags(null);
        } else {
            window.history.pushState(null, '', `?category=${encodeURIComponent(cat)}`);
            const fallbackImg = products.find(p => p.category === cat)?.images?.[0];
            updateMetaTags(null, cat, storeConfig, fallbackImg);
        }
    };

    const productCats = Array.from(new Set(products.map(p => p.category).filter(Boolean)));
    const managedCats = storeConfig.categories || [];
    const orderedCats = managedCats.length > 0
        ? [...managedCats, ...productCats.filter(c => !managedCats.includes(c))]
        : productCats;
    const categories = ['ALL', ...orderedCats];

    return (
        <div className="min-h-screen relative flex flex-col text-sm bg-black">
            <PopupBanner isPopupVisible={isPopupVisible} setIsPopupVisible={setIsPopupVisible} popupBanners={popupBanners} />

            <div className="marquee-container font-bebas text-lg tracking-[0.2em] z-50">
                <div className="marquee-content animate-marquee">REAL DROP FOR REAL FANS // リアルドロップ・フォー・リアルファンズ // ENVÍOS A TODA NICARAGUA // ニカラグア全国配送 // NEW DROP AVAILABLE // ニュードロップ配信中 // REAL DROP FOR REAL FANS // リアルドロップ・フォー・リアルファンズ // ENVÍOS A TODA NICARAGUA // ニカラグア全国配送 // NEW DROP AVAILABLE // ニュードロップ配信中 //</div>
            </div>

            <header className="px-4 md:px-8 py-4 grid grid-cols-3 items-center border-b border-zinc-900 bg-black/95 backdrop-blur-md sticky top-0 z-40">
                <button onClick={() => setIsMenuOpen(true)} className="justify-self-start p-2 hover:text-kuraRed transition-colors" aria-label="Abrir menú">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="3" y1="6" x2="21" y2="6"/>
                        <line x1="3" y1="12" x2="21" y2="12"/>
                        <line x1="3" y1="18" x2="21" y2="18"/>
                    </svg>
                </button>
                <div className="justify-self-center cursor-pointer" onClick={() => { setActiveCategory('ALL'); window.history.pushState(null, '', '/'); updateMetaTags(null); }}>
                    <h1 className="m-0 leading-none flex justify-center">
                        <img src="/logo-kura.png" alt="KURA STUDIO" width="64" height="58" className="logo-aura h-9 md:h-11 w-auto select-none" decoding="async" draggable={false} />
                    </h1>
                </div>
                <button onClick={() => setIsCartOpen(true)} className="justify-self-end relative p-2 hover:text-kuraRed transition-colors" aria-label="Abrir carrito">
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
                    {hasPendingOrder && (
                        <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-kuraRed opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-kuraRed"></span>
                        </span>
                    )}
                </button>
            </header>

            <SideMenu
                isMenuOpen={isMenuOpen}
                setIsMenuOpen={setIsMenuOpen}
                categories={categories}
                activeCategory={activeCategory}
                setActiveCategory={openCategory}
            />

            <div className="flex-1 w-full max-w-[1440px] mx-auto">
                {isLoading ? (
                    <div className="flex flex-col items-center justify-center h-[70vh] bg-black">
                        <KuraLoader size={168} />
                    </div>
                ) : (
                    <HomeView
                        storeConfig={storeConfig}
                        filteredProducts={filteredProducts}
                        products={products}
                        activeCategory={activeCategory}
                        setActiveCategory={openCategory}
                        categories={categories}
                        searchQuery={searchQuery}
                        setSearchQuery={setSearchQuery}
                        openProduct={openProduct}
                    />
                )}
            </div>

            <footer className="py-6 text-center border-t border-zinc-900/50 space-y-3">
                <div className="flex items-center justify-center gap-5 flex-wrap px-4">
                    <a href="/como-comprar" className="inline-flex items-center gap-2 text-xs font-bold tracking-widest text-zinc-500 hover:text-kuraRed transition-colors">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                        ¿CÓMO COMPRAR?
                    </a>
                    <a href="/privacidad" className="inline-flex items-center gap-2 text-xs font-bold tracking-widest text-zinc-500 hover:text-kuraRed transition-colors">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                        PRIVACIDAD
                    </a>
                </div>
                <p style={{ fontFamily: "'DM Sans', sans-serif", fontWeight: 300, letterSpacing: '0.08em' }} className="text-[10px] text-zinc-700 flex justify-center items-center gap-2">
                    powered by <a href="https://kodialabs-chi.vercel.app" target="_blank" rel="noopener noreferrer" aria-label="Kodialabs" title="Kodialabs" className="inline-block"><img src="/kodialabs-logo.png" alt="Kodialabs" width="72" height="16" loading="lazy" className="kodia-logo h-4 w-auto select-none" style={{ position: "relative", top: "-3px" }} draggable={false} /></a>
                </p>
            </footer>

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

            <ChatBot cartOpen={isCartOpen} />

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
root.render(<KuraStudio />);
