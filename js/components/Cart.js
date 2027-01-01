window.MiniCart = ({
    isCartOpen, setIsCartOpen,
    cart, setCart,
    discountInput, setDiscountInput,
    appliedDiscount, applyDiscount, removeDiscount,
    discountError,
    discountAmount, cartSubtotal, cartTotal, currentShippingCost,
    shippingZone, setShippingZone,
}) => {
    React.useEffect(() => {
        if (isCartOpen && cart.length > 0) gaEvent('view_cart', { currency: GA_CURRENCY, value: gaValue(cart), items: gaItems(cart) });
    }, [isCartOpen]);

    const [showCoupon, setShowCoupon] = React.useState(false);

    if (!isCartOpen) return null;

    const handleGoToCheckout = () => {
        localStorage.setItem('kura_checkout_meta', JSON.stringify({ shippingZone, appliedDiscount }));
        window.location.href = '/checkout';
    };

    let pendingOrder = null;
    try { pendingOrder = JSON.parse(localStorage.getItem('kura_pending_order')); } catch {}

    return (
        <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-sm flex justify-end">
            <div className="bg-[#050505] w-full md:w-[420px] h-full border-l border-zinc-700 shadow-2xl flex flex-col animate-slideUp md:rounded-l-2xl overflow-hidden">

                <div className="p-5 border-b border-zinc-700 flex justify-between items-center bg-black shrink-0">
                    <h2 className="font-bebas text-3xl tracking-widest flex items-center gap-3">
                        <span className="w-2.5 h-2.5 bg-kuraRed inline-block rounded-full"></span>
                        TU CARRITO
                    </h2>
                    <button onClick={() => setIsCartOpen(false)} className="text-zinc-300 hover:text-kuraRed text-xl leading-none p-1">✕</button>
                </div>

                {pendingOrder && (
                    <a href="/checkout?orden=pendiente" className="block shrink-0 bg-kuraRed/10 border-b border-kuraRed/40 px-5 py-3 hover:bg-kuraRed/20 transition-colors">
                        <div className="flex items-center gap-3">
                            <span className="w-2 h-2 bg-kuraRed rounded-full shrink-0 animate-pulse"></span>
                            <div className="flex-1 overflow-hidden">
                                <p className="text-white text-xs font-bold leading-none">TIENES UNA ORDEN PENDIENTE DE PAGO</p>
                                <p className="text-zinc-300 text-xs mt-1 font-mono truncate">{pendingOrder.orderNumber} · C$ {pendingOrder.total} · Continuar pago →</p>
                            </div>
                        </div>
                    </a>
                )}

                <div className="flex-1 overflow-y-auto p-5 scroll-smooth">
                    {cart.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-zinc-400 space-y-4">
                            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg>
                            <p className="font-bebas text-2xl tracking-widest">CARRITO VACÍO</p>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-5">

                            {/* Items */}
                            <div className="space-y-3">
                                {cart.map(item => (
                                    <div key={item.cartId} className="flex gap-3 border border-zinc-700 p-3 bg-black relative rounded-xl">
                                        <img src={optimizeImg(item.images?.[0], 160)} onError={(e) => { if (item.images?.[0] && e.target.src !== item.images[0]) e.target.src = item.images[0]; }} className="w-16 h-20 object-cover border border-zinc-900 shrink-0 rounded-lg" decoding="async" draggable={false} alt={item.title} />
                                        <div className="flex-1 pt-1 overflow-hidden">
                                            <p className="font-bebas text-lg pr-6 leading-none text-zinc-100 line-clamp-2">{item.title}</p>
                                            <p className="text-xs text-zinc-300 mt-1 font-bold tracking-wider">TALLA: {item.selectedSize}</p>
                                            {item.discountPrice && item.discountPrice > 0 ? (
                                                <div className="mt-1 flex items-center gap-2">
                                                    <span className="text-kuraRed text-sm font-mono font-bold">C$ {item.discountPrice}</span>
                                                    <span className="text-zinc-400 text-xs font-mono line-through">C$ {item.price}</span>
                                                </div>
                                            ) : (
                                                <p className="text-kuraRed text-sm mt-1 font-mono font-bold">C$ {item.price}</p>
                                            )}
                                        </div>
                                        <button onClick={() => { gaEvent('remove_from_cart', { currency: GA_CURRENCY, value: getPrice(item), items: gaItems([item]) }); setCart(cart.filter(i => i.cartId !== item.cartId)); }} className="absolute top-2 right-2 text-zinc-400 hover:text-red-500 p-1.5 leading-none">✕</button>
                                    </div>
                                ))}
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

                            {/* Shipping zone */}
                            <div>
                                <p className="text-xs text-zinc-300 mb-2 font-bold uppercase tracking-widest">ZONA DE ENVÍO</p>
                                <div className="flex gap-2">
                                    <button type="button" onClick={() => setShippingZone('managua')} className={`flex-1 py-3 text-xs font-bold transition-all rounded-xl border-2 ${shippingZone === 'managua' ? 'bg-kuraRed text-black border-kuraRed' : 'bg-transparent text-zinc-300 border-zinc-500'}`}>
                                        MANAGUA<br /><span className="font-mono font-normal">C$ 100</span>
                                    </button>
                                    <button type="button" onClick={() => setShippingZone('departamentos')} className={`flex-1 py-3 text-xs font-bold transition-all rounded-xl border-2 ${shippingZone === 'departamentos' ? 'bg-kuraRed text-black border-kuraRed' : 'bg-transparent text-zinc-300 border-zinc-500'}`}>
                                        DEPTO.<br /><span className="font-mono font-normal">C$ 165</span>
                                    </button>
                                </div>
                            </div>

                            {/* Summary */}
                            <div className="bg-zinc-950 border border-zinc-700 p-4 font-mono text-sm rounded-xl">
                                <div className="flex justify-between mb-2 text-zinc-300"><span>SUBTOTAL</span><span className="font-mono">C$ {cartSubtotal}</span></div>
                                {discountAmount > 0 && (
                                    <div className="flex justify-between mb-2 text-green-400 font-bold">
                                        <span>DESCUENTO ({appliedDiscount.code})</span>
                                        <span className="font-mono">- C$ {discountAmount}</span>
                                    </div>
                                )}
                                <div className="flex justify-between text-zinc-300"><span>ENVÍO</span><span className="font-mono">{shippingZone ? `C$ ${currentShippingCost}` : 'Elige tu zona'}</span></div>
                            </div>

                            {/* Código de descuento: colapsado para no frenar a quien no tiene uno */}
                            {!showCoupon && !appliedDiscount ? (
                                <button type="button" onClick={() => setShowCoupon(true)} className="self-start py-2 text-xs text-zinc-300 hover:text-white underline underline-offset-4 transition-colors">
                                    ¿Tienes un código de descuento?
                                </button>
                            ) : (
                            <div className="border border-zinc-700 p-4 bg-zinc-950 rounded-xl">
                                {appliedDiscount ? (
                                    <div className="flex items-center justify-between bg-kuraRed/10 border border-kuraRed p-3 rounded-lg">
                                        <div>
                                            <span className="text-kuraRed font-bebas text-xl">{appliedDiscount.code}</span>
                                            <span className="text-green-400 text-xs font-mono ml-3">
                                                {appliedDiscount.type === 'percent' ? `${appliedDiscount.value}% OFF` : `C$ ${appliedDiscount.value} OFF`}
                                            </span>
                                        </div>
                                        <button type="button" onClick={removeDiscount} className="text-zinc-300 hover:text-white text-xs font-bold">✕ QUITAR</button>
                                    </div>
                                ) : (
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            placeholder="INGRESA TU CÓDIGO"
                                            value={discountInput}
                                            onChange={e => setDiscountInput(e.target.value.toUpperCase())}
                                            className="flex-1 bg-black border border-zinc-500 p-3 text-white text-base placeholder:text-zinc-400 outline-none focus:border-kuraRed transition-colors font-mono tracking-widest rounded-lg"
                                        />
                                        <button type="button" onClick={applyDiscount} className="px-4 bg-zinc-800 hover:bg-kuraRed hover:text-black text-white text-xs font-bold transition-colors border border-zinc-700 whitespace-nowrap rounded-lg">APLICAR</button>
                                    </div>
                                )}
                                {discountError && <p className="text-red-400 text-sm mt-2 font-mono">{discountError}</p>}
                            </div>
                            )}

                            {/* Guía del proceso de pago */}
                            <PaymentGuide variant="inline" />
                        </div>
                    )}
                </div>

                {/* Total y checkout siempre visibles, sin importar cuántas prendas haya */}
                {cart.length > 0 && (
                    <div className="shrink-0 border-t border-zinc-700 bg-black px-5 pt-4 space-y-3" style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
                        <div className="flex justify-between items-end">
                            <span className="font-bebas text-lg text-white leading-none">{shippingZone ? 'TOTAL CON ENVÍO' : 'TOTAL SIN ENVÍO'}</span>
                            <span className="font-mono font-bold text-2xl text-kuraRed leading-none">C$ {cartTotal}</span>
                        </div>
                        <button onClick={handleGoToCheckout} className="brutalist-btn w-full py-4 text-xl flex items-center justify-center">
                            FINALIZAR COMPRA
                        </button>
                        <button type="button" onClick={() => setIsCartOpen(false)} className="block w-full py-1 text-xs font-bold tracking-widest text-zinc-300 hover:text-white transition-colors">
                            SEGUIR COMPRANDO
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};
