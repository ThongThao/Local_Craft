import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import VnAddressFields from '@/components/ui/VnAddressSelector';
import {
  fetchVnProvinces,
  fetchVnWards,
  formatVnFullAddress,
  parseVnAddressString,
} from '@/services/api/vnAddress';
import { PaymentResultView } from '@/features/payments';
import WorkshopBookingPaymentStep, {
  OrderPaymentSummary,
} from '@/features/workshops/WorkshopBookingPaymentStep';
import {
  authApi,
  ordersApi,
  paymentsApi,
  getAccessToken,
  CartDto,
  CartItemDto,
  OrderDto,
  PaymentMethodCode,
  ShippingMethodCode,
  UserProfile,
} from '@/services/api';
import { formatVND } from '@/features/workshops/bookingUtils';

interface CheckoutPageProps {
  selectedCartItemIds?: number[] | null;
  onBackToHome?: () => void;
  onBackToCart?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onNavigateToLogin?: () => void;
  onNavigateToProfile?: (tab?: 'profile' | 'orders' | 'workshops') => void;
  onLogout?: () => void;
  isLoggedIn?: boolean;
  currentUser?: {
    email?: string;
    fullName?: string;
    full_name?: string;
    avatarUrl?: string;
    avatar_url?: string;
    roles?: string[];
  } | null;
}

interface CheckoutVillageGroup {
  villageId: number;
  villageName: string;
  villageProvince: string;
  locationText: string;
  artisanName: string;
  packagingNote: string;
  items: CartItemDto[];
  subtotal: number;
}

const FALLBACK_PRODUCT_IMG =
  'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=240&q=80';

const SHIPPING_PRICES: Record<ShippingMethodCode, number> = {
  STANDARD: 30000,
  EXPRESS: 60000,
};

const getInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

const inferPackagingNote = (villageName: string, sampleProductName = ''): string => {
  const text = `${villageName} ${sampleProductName}`.toLowerCase();
  if (text.includes('gốm') || text.includes('sứ')) {
    return 'Đóng gói chống sốc gốm sứ chuyên dụng';
  }
  if (text.includes('lụa') || text.includes('dệt') || text.includes('thêu')) {
    return 'Hộp quà lụa truyền thống chống ẩm';
  }
  if (text.includes('mây') || text.includes('tre') || text.includes('nón')) {
    return 'Thùng carton cứng định hình thủ công';
  }
  if (text.includes('gỗ') || text.includes('sơn mài') || text.includes('đồng')) {
    return 'Bọc xốp bảo vệ bề mặt chế tác tay';
  }
  return 'Đóng gói bảo vệ sản phẩm thủ công chuẩn xưởng';
};

export const CheckoutPage: React.FC<CheckoutPageProps> = ({
  selectedCartItemIds = null,
  onBackToHome,
  onBackToCart,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onNavigateToLogin,
  onNavigateToProfile,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [cart, setCart] = useState<CartDto | null>(null);
  const [directBuyItem, setDirectBuyItem] = useState<CartItemDto | null>(() => {
    try {
      const raw = sessionStorage.getItem('lc_direct_buy_now');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.variant ? (parsed as CartItemDto) : null;
    } catch {
      return null;
    }
  });
  const [savedProfile, setSavedProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Checkout Step: 2 = Xác nhận đơn hàng (Address + Parcels), 3 = Thanh toán (reuses WorkshopBookingPaymentStep)
  const [checkoutStep, setCheckoutStep] = useState<2 | 3>(2);

  // Address Mode & Fields
  const [addressMode, setAddressMode] = useState<'saved' | 'custom'>('saved');
  const [recipientName, setRecipientName] = useState<string>('');
  const [recipientPhone, setRecipientPhone] = useState<string>('');
  const [recipientEmail, setRecipientEmail] = useState<string>('');
  const [province, setProvince] = useState<string>('');
  const [ward, setWard] = useState<string>('');
  const [detailAddress, setDetailAddress] = useState<string>('');
  const [shippingNote, setShippingNote] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Per-village shipping method
  const [villageShipping, setVillageShipping] = useState<Record<number, ShippingMethodCode>>({});

  // Step 3 Payment State (delegated to WorkshopBookingPaymentStep)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>('VNPAY');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [pendingOrders, setPendingOrders] = useState<OrderDto[]>([]);
  const [completedOrders, setCompletedOrders] = useState<OrderDto[]>([]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const applyProfileToForm = useCallback((profile: UserProfile) => {
    setRecipientName(profile.full_name || '');
    setRecipientPhone(profile.phone || '');
    setRecipientEmail(profile.email || '');
    const rawAddr = profile.address || '';
    setDetailAddress(rawAddr);
    setProvince('');
    setWard('');
    setFieldErrors({});
    if (rawAddr.trim()) {
      Promise.all([fetchVnProvinces(), fetchVnWards()])
        .then(([provs, wards]) => {
          const parsed = parseVnAddressString(rawAddr, provs, wards);
          if (parsed.province) {
            setProvince(parsed.province);
            setWard(parsed.ward);
            setDetailAddress(parsed.detail || rawAddr);
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (!getAccessToken()) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    Promise.allSettled([ordersApi.getCart(), authApi.getMe()])
      .then(([cartRes, meRes]) => {
        if (cancelled) return;

        if (cartRes.status === 'fulfilled' && cartRes.value.success && cartRes.value.data) {
          setCart(cartRes.value.data);
        }

        if (meRes.status === 'fulfilled' && meRes.value.success && meRes.value.data) {
          const prof = meRes.value.data;
          setSavedProfile(prof);
          applyProfileToForm(prof);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [applyProfileToForm]);

  const handleSelectAddressMode = (mode: 'saved' | 'custom') => {
    setAddressMode(mode);
    setFieldErrors({});
    if (mode === 'saved' && savedProfile) {
      applyProfileToForm(savedProfile);
    } else if (mode === 'custom') {
      setRecipientName('');
      setRecipientPhone('');
      setDetailAddress('');
      setProvince('');
      setWard('');
      if (savedProfile?.email) {
        setRecipientEmail(savedProfile.email);
      }
    }
  };

  // Clean up stale checkout session markers when leaving CheckoutPage
  useEffect(() => {
    return () => {
      try {
        sessionStorage.removeItem('lc_direct_buy_now');
        sessionStorage.removeItem('lc_checkout_item_ids');
      } catch {
        // ignore storage errors
      }
    };
  }, []);

  // Determine exact items to checkout (direct Buy-Now is isolated from cart; selective checkout never falls back to entire cart)
  const checkoutItems = useMemo<CartItemDto[]>(() => {
    if (directBuyItem) {
      return [directBuyItem];
    }
    const allAvail = (cart?.items || []).filter(
      (it) => it.is_available !== false && (it.sellable_quantity ?? 1) >= it.quantity
    );
    if (selectedCartItemIds && selectedCartItemIds.length > 0) {
      const idSet = new Set(selectedCartItemIds);
      return allAvail.filter((it) => idSet.has(it.cart_item_id));
    }
    return allAvail;
  }, [cart, directBuyItem, selectedCartItemIds]);

  // Group items by Craft Village
  const villageGroups = useMemo<CheckoutVillageGroup[]>(() => {
    const map = new Map<number, CheckoutVillageGroup>();
    checkoutItems.forEach((it) => {
      const vId = it.village_id || 0;
      const locParts = [it.village_district, it.village_province].filter(Boolean).join(', ');
      if (!map.has(vId)) {
        map.set(vId, {
          villageId: vId,
          villageName: it.village_name || 'Làng nghề LocalCraft',
          villageProvince: it.village_province || '',
          locationText: locParts || it.village_name || '',
          artisanName: it.artisan_name || it.village_name || 'Xưởng thủ công truyền thống',
          packagingNote: inferPackagingNote(it.village_name || '', it.product_name),
          items: [],
          subtotal: 0,
        });
      }
      const g = map.get(vId)!;
      g.items.push(it);
      g.subtotal += Number(it.line_total || 0);
    });
    return Array.from(map.values());
  }, [checkoutItems]);

  const isSameProvinceForExpress = useCallback(
    (villageProvince: string): boolean => {
      const normalize = (s: string) =>
        s
          .trim()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/gi, 'd')
          .toLowerCase()
          .replace(/^(thanh pho|tinh|tp\.?)\s+/i, '')
          .trim();
      const vp = normalize(villageProvince);
      if (!vp) return false;
      const destText = normalize(`${province} ${detailAddress}`);
      return destText.includes(vp);
    },
    [province, detailAddress]
  );

  // Auto-reset EXPRESS to STANDARD if user switches to a destination province outside the village's province
  useEffect(() => {
    setVillageShipping((prev) => {
      let changed = false;
      const next = { ...prev };
      villageGroups.forEach((g) => {
        if (next[g.villageId] === 'EXPRESS' && !isSameProvinceForExpress(g.villageProvince)) {
          next[g.villageId] = 'STANDARD';
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [villageGroups, isSameProvinceForExpress]);

  const totalQty = useMemo(
    () => checkoutItems.reduce((sum, it) => sum + it.quantity, 0),
    [checkoutItems]
  );

  const subtotal = useMemo(
    () => checkoutItems.reduce((sum, it) => sum + Number(it.line_total || 0), 0),
    [checkoutItems]
  );

  const totalShipping = useMemo(() => {
    return villageGroups.reduce((sum, g) => {
      const method = villageShipping[g.villageId] || 'STANDARD';
      return sum + SHIPPING_PRICES[method];
    }, 0);
  }, [villageGroups, villageShipping]);

  const grandTotal = subtotal + totalShipping;

  const validateForm = (): boolean => {
    const errs: Record<string, string> = {};
    if (!recipientName.trim()) {
      errs.recipientName = 'Vui lòng nhập họ và tên người nhận.';
    }
    const cleanPhone = recipientPhone.replace(/\s+/g, '');
    if (!cleanPhone) {
      errs.recipientPhone = 'Vui lòng nhập số điện thoại.';
    } else if (!/^[0-9+]{9,15}$/.test(cleanPhone)) {
      errs.recipientPhone = 'Số điện thoại không hợp lệ (9–15 chữ số).';
    }
    if (recipientEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim())) {
      errs.recipientEmail = 'Email không đúng định dạng.';
    }
    if (addressMode === 'custom' && !province.trim()) {
      errs.province = 'Vui lòng chọn Tỉnh / Thành phố giao hàng.';
    }
    if (!detailAddress.trim() || detailAddress.trim().length < 6) {
      errs.detailAddress = 'Vui lòng nhập địa chỉ giao hàng chi tiết (tối thiểu 6 ký tự).';
    }

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      showToast('Vui lòng kiểm tra lại thông tin giao hàng còn thiếu.');
      return false;
    }
    return true;
  };

  const buildFullAddress = useCallback((): string => {
    return formatVnFullAddress({
      detail: detailAddress,
      ward,
      province,
    });
  }, [detailAddress, ward, province]);

  // Step 2 -> Step 3 (Payment screen reused from WorkshopBookingPaymentStep)
  const handleProceedToPaymentStep = () => {
    if (checkoutItems.length === 0) {
      showToast('Không có sản phẩm khả dụng để đặt hàng.');
      return;
    }
    if (!validateForm()) return;
    setCheckoutStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Step 3 Pay Now handler
  const handleCompletePayment = async () => {
    if (checkoutItems.length === 0 && pendingOrders.length === 0) {
      showToast('Không có sản phẩm khả dụng để đặt hàng.');
      return;
    }
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để hoàn tất đặt hàng.');
      onNavigateToLogin?.();
      return;
    }

    const orderPaymentMethod = paymentMethod === 'COD' ? 'COD' : 'VNPAY';
    setIsSubmitting(true);
    try {
      let targetOrders = pendingOrders;

      if (targetOrders.length === 0) {
        const shippingMap: Record<string, ShippingMethodCode> = {};
        villageGroups.forEach((g) => {
          if (g.villageId > 0) {
            shippingMap[String(g.villageId)] = villageShipping[g.villageId] || 'STANDARD';
          }
        });

        const orderRes = await ordersApi.createOrder({
          recipient_name: recipientName.trim(),
          recipient_phone: recipientPhone.trim(),
          shipping_address: buildFullAddress(),
          shipping_note: shippingNote.trim() || undefined,
          payment_method: orderPaymentMethod,
          vendor_shipping_methods: shippingMap,
          ...(directBuyItem
            ? { variant_id: directBuyItem.variant, quantity: directBuyItem.quantity }
            : { cart_item_ids: checkoutItems.map((it) => it.cart_item_id) }),
        });

        if (!orderRes.success || !orderRes.data?.orders?.length) {
          showToast(orderRes.message || 'Không thể tạo đơn hàng. Vui lòng thử lại.');
          return;
        }
        targetOrders = orderRes.data.orders;
        setPendingOrders(targetOrders);
        if (directBuyItem) setDirectBuyItem(null);

        try {
          sessionStorage.removeItem('lc_checkout_item_ids');
          sessionStorage.removeItem('lc_direct_buy_now');
        } catch {
          // Ignore storage errors
        }
      }

      if (orderPaymentMethod === 'VNPAY' || pendingOrders.length > 0) {
        const orderIds = targetOrders.map((o) => o.order_id);
        const vnpayRes = await paymentsApi.createVnpayUrl({
          ...(orderIds.length > 1 ? { order_ids: orderIds } : { order_id: orderIds[0] }),
          bank_code: '',
          locale: 'vn',
          return_url: `${window.location.origin}/payment/vnpay-return`,
        });
        if (vnpayRes.success && vnpayRes.data?.payment_url) {
          showToast(
            vnpayRes.data.gateway_mode === 'VNPAY_GATEWAY'
              ? 'Đang chuyển hướng sang cổng thanh toán VNPay...'
              : 'Đang mở cổng thử nghiệm VNPay Sandbox...'
          );
          window.location.href = vnpayRes.data.payment_url;
          return;
        }
        showToast(
          vnpayRes.message ||
            'Không thể khởi tạo liên kết VNPay lúc này. Bạn có thể thử lại hoặc kiểm tra trong mục Đơn hàng.'
        );
        return;
      }

      // COD order(s) confirmed
      setCompletedOrders(targetOrders);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      showToast(err?.message || 'Đã xảy ra lỗi khi xử lý đơn hàng.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const orderPaymentSummary = useMemo<OrderPaymentSummary>(() => {
    const first = checkoutItems[0];
    return {
      recipientName: recipientName.trim(),
      recipientPhone: recipientPhone.trim(),
      recipientEmail: recipientEmail.trim() || undefined,
      shippingAddress: buildFullAddress(),
      shippingNote: shippingNote.trim() || undefined,
      subtotal,
      shippingFee: totalShipping,
      totalAmount: grandTotal,
      totalQuantity: totalQty,
      villageCount: villageGroups.length,
      coverImageUrl: first?.product_image || FALLBACK_PRODUCT_IMG,
      primaryProductName: first?.product_name || 'Đơn hàng thủ công LocalCraft',
      items: checkoutItems.map((it) => ({
        id: it.cart_item_id,
        productName: it.product_name,
        variantMeta: [it.variant_name, it.variant_color, it.variant_size].filter(Boolean).join(' • '),
        villageName: it.village_name,
        imageUrl: it.product_image,
        quantity: it.quantity,
        lineTotal: Number(it.line_total || 0),
      })),
    };
  }, [
    checkoutItems,
    recipientName,
    recipientPhone,
    recipientEmail,
    buildFullAddress,
    shippingNote,
    subtotal,
    totalShipping,
    grandTotal,
    totalQty,
    villageGroups.length,
  ]);

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'products') onNavigateToProducts?.();
    else if (section === 'villages') onNavigateToVillages?.();
    else if (section === 'workshops') onNavigateToWorkshops?.();
    else onNavigateToExplore?.(section);
  };

  const isAuthenticated = Boolean(getAccessToken());

  const savedAddressPreview = savedProfile
    ? [savedProfile.full_name, savedProfile.phone, savedProfile.address].filter(Boolean).join(' • ')
    : 'Sử dụng thông tin từ hồ sơ tài khoản của bạn';

  const hasCompleted = completedOrders.length > 0;
  const primaryCompleted = completedOrders[0] || null;
  const completedTotalAmount = completedOrders.reduce(
    (sum, o) => sum + Number(o.total_amount || 0),
    0
  );

  return (
    <div className="chk-page">
      {toastMsg && (
        <div className="chk-toast" role="status">
          <span>🌿</span>
          <span>{toastMsg}</span>
        </div>
      )}

      <Navbar
        isLanding={false}
        activeNav="products"
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onBackToHome={onBackToHome}
        onOpenExplore={() => onNavigateToExplore?.('explore')}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={() => onNavigateToProfile?.('profile')}
        onLogout={onLogout}
        onOpenSearch={() => onNavigateToProducts?.()}
        onNavigateSection={handleNavbarSection}
      />

      <main className="chk-main">
        <div className="chk-container">
          {/* Breadcrumb */}
          <nav className="chk-breadcrumb" aria-label="Đường dẫn">
            <button type="button" className="chk-crumb-btn" onClick={onBackToHome}>
              Trang chủ
            </button>
            <span>›</span>
            <button type="button" className="chk-crumb-btn" onClick={onBackToCart}>
              Giỏ hàng
            </button>
            <span>›</span>
            {checkoutStep === 3 && !hasCompleted ? (
              <>
                <button
                  type="button"
                  className="chk-crumb-btn"
                  disabled={pendingOrders.length > 0}
                  onClick={() => {
                    if (pendingOrders.length > 0) {
                      showToast('Đơn hàng đã được khởi tạo, không thể quay lại sửa thông tin giao hàng.');
                      return;
                    }
                    setCheckoutStep(2);
                  }}
                >
                  Xác nhận đơn hàng
                </button>
                <span>›</span>
                <span className="chk-crumb-current">Thanh toán</span>
              </>
            ) : (
              <span className="chk-crumb-current">
                {hasCompleted ? 'Hoàn tất đặt hàng' : 'Xác nhận đơn hàng'}
              </span>
            )}
          </nav>

          {/* Header & 3-Step Checkout Progress */}
          <header className="chk-top-bar">
            <div>
              <h1 className="chk-title">
                {hasCompleted
                  ? 'Xác nhận hoàn tất đơn hàng'
                  : checkoutStep === 3
                    ? 'Thanh toán đơn hàng'
                    : 'Xác nhận đơn hàng'}
              </h1>
              <p className="chk-subtitle">
                {hasCompleted
                  ? completedOrders.length > 1
                    ? `Đã tạo thành công ${completedOrders.length} đơn hàng riêng biệt gửi tới từng làng nghề.`
                    : 'Cảm ơn bạn đã ủng hộ nghệ nhân và bảo tồn làng nghề truyền thống Việt Nam.'
                  : checkoutStep === 3
                    ? 'Kiểm tra lại thông tin giao dịch và chọn phương thức thanh toán phù hợp.'
                    : 'Kiểm tra địa chỉ giao nhận và chọn gói vận chuyển theo từng làng nghề.'}
              </p>
            </div>

            <div className="chk-stepper" aria-label="Tiến trình đặt hàng">
              <button
                type="button"
                className="chk-step done clickable"
                onClick={onBackToCart}
                disabled={hasCompleted}
              >
                <span className="chk-step-num">✓</span>
                <span>Giỏ hàng</span>
              </button>
              <span className="chk-step-divider" />
              <button
                type="button"
                className={`chk-step ${
                  checkoutStep === 3 || hasCompleted
                    ? pendingOrders.length > 0 || hasCompleted
                      ? 'done'
                      : 'done clickable'
                    : 'active'
                }`}
                onClick={() => {
                  if (pendingOrders.length > 0) {
                    showToast('Đơn hàng đã được khởi tạo. Vui lòng tiếp tục thanh toán hoặc xem trong Hồ sơ → Đơn hàng.');
                    return;
                  }
                  if (checkoutStep === 3 && !hasCompleted) setCheckoutStep(2);
                }}
                disabled={checkoutStep === 2 || hasCompleted || pendingOrders.length > 0}
              >
                <span className="chk-step-num">
                  {checkoutStep === 3 || hasCompleted ? '✓' : '2'}
                </span>
                <span>Đặt hàng</span>
              </button>
              <span className="chk-step-divider" />
              <div className={`chk-step ${checkoutStep === 3 || hasCompleted ? 'active' : ''}`}>
                <span className="chk-step-num">{hasCompleted ? '✓' : '3'}</span>
                <span>Thanh toán &amp; Hoàn tất</span>
              </div>
            </div>
          </header>

          {/* Body Content */}
          {!isAuthenticated ? (
            <section className="chk-empty-card">
              <h2 className="chk-empty-title">Vui lòng đăng nhập để đặt hàng</h2>
              <p className="chk-empty-desc">
                Đăng nhập tài khoản LocalCraft để bảo vệ đơn hàng và theo dõi tiến trình giao nhận từ các làng nghề.
              </p>
              <button
                type="button"
                className="chk-btn primary"
                style={{ maxWidth: 240, margin: '0 auto' }}
                onClick={onNavigateToLogin}
              >
                Đăng nhập ngay
              </button>
            </section>
          ) : hasCompleted && primaryCompleted ? (
            <PaymentResultView
              status="SUCCESS"
              order={primaryCompleted}
              orders={completedOrders}
              payment={{
                payment_id: primaryCompleted.order_id,
                payment_code:
                  completedOrders.length > 1
                    ? `${completedOrders.length} đơn hàng`
                    : primaryCompleted.order_code,
                order: primaryCompleted.order_id,
                payment_method: primaryCompleted.payment_method || 'COD',
                amount: String(completedTotalAmount),
                currency: 'VND',
                status: primaryCompleted.payment_status,
                created_at: primaryCompleted.created_at,
              }}
              onViewBookingDetail={() => onNavigateToProfile?.('orders')}
              onContinueExplore={() => onNavigateToProducts?.()}
            />
          ) : isLoading ? (
            <div className="chk-grid">
              <div className="chk-left-col">
                <div className="chk-skeleton" style={{ height: 310 }} />
                <div className="chk-skeleton" style={{ height: 280 }} />
              </div>
              <div className="chk-skeleton" style={{ height: 380 }} />
            </div>
          ) : checkoutItems.length === 0 && pendingOrders.length === 0 ? (
            <section className="chk-empty-card">
              <h2 className="chk-empty-title">Chưa có sản phẩm nào để đặt hàng</h2>
              <p className="chk-empty-desc">
                Giỏ hàng của bạn hiện đang trống hoặc các sản phẩm đã chọn không còn khả dụng.
              </p>
              <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="chk-btn primary"
                  style={{ width: 'auto', padding: '0 24px' }}
                  onClick={onNavigateToProducts}
                >
                  Khám phá sản phẩm
                </button>
                <button
                  type="button"
                  className="chk-btn outline"
                  style={{ width: 'auto', padding: '0 22px' }}
                  onClick={onBackToCart}
                >
                  Quay lại giỏ hàng
                </button>
              </div>
            </section>
          ) : checkoutStep === 3 ? (
            <div className="chk-payment-step-wrap">
              <WorkshopBookingPaymentStep
                orderSummary={orderPaymentSummary}
                totalAmount={grandTotal}
                paymentMethod={paymentMethod}
                isLoggedIn={isLoggedIn}
                hasAuthToken={isAuthenticated}
                isProcessingPayment={isSubmitting}
                onSelectPaymentMethod={(nextMethod) => {
                  if (pendingOrders.length > 0 && nextMethod !== 'VNPAY') {
                    showToast(
                      'Đơn hàng VNPay đã được khởi tạo. Vui lòng tiếp tục thanh toán VNPay hoặc quản lý trong Hồ sơ → Đơn hàng.'
                    );
                    return;
                  }
                  setPaymentMethod(nextMethod);
                }}
                onBackToConfirm={() => {
                  if (pendingOrders.length > 0) {
                    onNavigateToProfile?.('orders');
                    return;
                  }
                  setCheckoutStep(2);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onNavigateToLogin={onNavigateToLogin}
                onPayNow={handleCompletePayment}
              />
            </div>
          ) : (
            <div className="chk-grid">
              {/* ================= LEFT COLUMN (ONLY SECTION 1 & SECTION 2) ================= */}
              <div className="chk-left-col">
                {/* SECTION 1: RECIPIENT & SHIPPING ADDRESS */}
                <section className="chk-card">
                  <div className="chk-card-head">
                    <div className="chk-card-head-left">
                      <span className="chk-sec-badge">1</span>
                      <div>
                        <h2 className="chk-card-title">Thông tin người nhận &amp; Địa chỉ giao hàng</h2>
                        <p className="chk-card-sub">
                          Nghệ nhân và đơn vị vận chuyển sẽ liên hệ theo thông tin này
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="chk-card-body">
                    {/* Address Mode Selector */}
                    <div className="chk-addr-modes">
                      <button
                        type="button"
                        className={`chk-mode-card ${addressMode === 'saved' ? 'active' : ''}`}
                        onClick={() => handleSelectAddressMode('saved')}
                      >
                        <span className="chk-radio-dot" aria-hidden="true" />
                        <div>
                          <div className="chk-mode-title-row">
                            <span className="chk-mode-title">Địa chỉ đã lưu</span>
                            <span className="chk-default-tag">Mặc định</span>
                          </div>
                          <p className="chk-mode-desc">
                            {savedAddressPreview || 'Chưa cập nhật địa chỉ trong hồ sơ — vui lòng điền bên dưới'}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        className={`chk-mode-card ${addressMode === 'custom' ? 'active' : ''}`}
                        onClick={() => handleSelectAddressMode('custom')}
                      >
                        <span className="chk-radio-dot" aria-hidden="true" />
                        <div>
                          <div className="chk-mode-title-row">
                            <span className="chk-mode-title">Giao đến địa chỉ khác</span>
                          </div>
                          <p className="chk-mode-desc">
                            Nhập người nhận mới hoặc gửi tặng quà thủ công tới bạn bè, đối tác
                          </p>
                        </div>
                      </button>
                    </div>

                    {/* Editable Address Fields */}
                    <div className="chk-form-grid">
                      <div className="chk-field">
                        <label className="chk-label" htmlFor="chk-name">
                          Họ và tên người nhận <span className="chk-req">*</span>
                        </label>
                        <input
                          id="chk-name"
                          type="text"
                          className={`chk-input ${fieldErrors.recipientName ? 'has-error' : ''}`}
                          placeholder="VD: Nguyễn Minh Anh"
                          value={recipientName}
                          onChange={(e) => {
                            setRecipientName(e.target.value);
                            if (fieldErrors.recipientName) {
                              setFieldErrors((p) => ({ ...p, recipientName: '' }));
                            }
                          }}
                        />
                        {fieldErrors.recipientName && (
                          <span className="chk-field-err">{fieldErrors.recipientName}</span>
                        )}
                      </div>

                      <div className="chk-field">
                        <label className="chk-label" htmlFor="chk-phone">
                          Số điện thoại <span className="chk-req">*</span>
                        </label>
                        <input
                          id="chk-phone"
                          type="tel"
                          className={`chk-input ${fieldErrors.recipientPhone ? 'has-error' : ''}`}
                          placeholder="VD: 0912 345 678"
                          value={recipientPhone}
                          onChange={(e) => {
                            setRecipientPhone(e.target.value);
                            if (fieldErrors.recipientPhone) {
                              setFieldErrors((p) => ({ ...p, recipientPhone: '' }));
                            }
                          }}
                        />
                        {fieldErrors.recipientPhone && (
                          <span className="chk-field-err">{fieldErrors.recipientPhone}</span>
                        )}
                      </div>

                      <div className="chk-field full">
                        <label className="chk-label" htmlFor="chk-email">
                          Email nhận thông báo đơn hàng (theo tài khoản)
                        </label>
                        <input
                          id="chk-email"
                          type="email"
                          readOnly
                          disabled
                          className="chk-input"
                          style={{ background: '#F3EFE7', color: '#5E6864', cursor: 'not-allowed' }}
                          value={recipientEmail || currentUser?.email || ''}
                        />
                      </div>

                      <div className="chk-field full">
                        <VnAddressFields
                          idPrefix="chk"
                          province={province}
                          ward={ward}
                          detail={detailAddress}
                          onProvinceChange={(nextProv) => {
                            setProvince(nextProv);
                            if (fieldErrors.province) {
                              setFieldErrors((p) => ({ ...p, province: '' }));
                            }
                          }}
                          onWardChange={setWard}
                          onDetailChange={(nextDetail) => {
                            setDetailAddress(nextDetail);
                            if (fieldErrors.detailAddress) {
                              setFieldErrors((p) => ({ ...p, detailAddress: '' }));
                            }
                          }}
                          provinceError={fieldErrors.province}
                          detailError={fieldErrors.detailAddress}
                          requiredProvince={addressMode === 'custom'}
                          requiredDetail
                          detailLabel="Địa chỉ chi tiết (Số nhà, tên đường, tòa nhà)"
                          detailPlaceholder="VD: Số 24 phố Nhà Thờ"
                        />
                      </div>

                      <div className="chk-field full">
                        <label className="chk-label" htmlFor="chk-note">
                          Ghi chú giao hàng (tùy chọn)
                        </label>
                        <textarea
                          id="chk-note"
                          className="chk-textarea"
                          placeholder="VD: Giao giờ hành chính, gọi trước 15 phút hoặc ghi chú gói quà tặng..."
                          value={shippingNote}
                          onChange={(e) => setShippingNote(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                </section>

                {/* SECTION 2: PRODUCTS & PER-VILLAGE SHIPPING */}
                <section className="chk-card">
                  <div className="chk-card-head">
                    <div className="chk-card-head-left">
                      <span className="chk-sec-badge">2</span>
                      <div>
                        <h2 className="chk-card-title">Sản phẩm &amp; Vận chuyển theo Làng nghề</h2>
                        <p className="chk-card-sub">
                          {villageGroups.length} kiện hàng được đóng gói trực tiếp từ {villageGroups.length} xưởng thủ công
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="chk-card-body">
                    <div className="chk-parcel-list">
                      {villageGroups.map((group, idx) => {
                        const chosenShip = villageShipping[group.villageId] || 'STANDARD';
                        return (
                          <div key={group.villageId || idx} className="chk-parcel">
                            <div className="chk-parcel-head">
                              <div className="chk-parcel-vendor">
                                <span className="chk-parcel-avatar">
                                  {getInitials(group.artisanName)}
                                </span>
                                <div>
                                  <div className="chk-parcel-name">
                                    Kiện {idx + 1}: {group.artisanName}
                                  </div>
                                  {group.locationText && (
                                    <div className="chk-parcel-loc">{group.locationText}</div>
                                  )}
                                </div>
                              </div>
                              <span className="chk-pack-badge">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                                </svg>
                                <span>{group.packagingNote}</span>
                              </span>
                            </div>

                            {/* Items */}
                            <div className="chk-item-list">
                              {group.items.map((item) => {
                                const variantMeta = [
                                  item.variant_name,
                                  item.variant_color,
                                  item.variant_size,
                                ]
                                  .filter(Boolean)
                                  .join(' • ');
                                return (
                                  <div key={item.cart_item_id} className="chk-item-row">
                                    <div className="chk-item-left">
                                      <img
                                        src={item.product_image || FALLBACK_PRODUCT_IMG}
                                        alt={item.product_name}
                                        className="chk-item-thumb"
                                      />
                                      <div className="chk-item-info">
                                        <div className="chk-item-name">{item.product_name}</div>
                                        {variantMeta && (
                                          <div className="chk-item-meta">{variantMeta}</div>
                                        )}
                                      </div>
                                    </div>
                                    <div className="chk-item-right">
                                      <div className="chk-item-qty">
                                        {item.quantity} × {formatVND(item.price)}
                                      </div>
                                      <div className="chk-item-total">
                                        {formatVND(item.line_total)}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Shipping Method for this Village */}
                            <div className="chk-ship-section">
                              <div className="chk-ship-label">Phương thức vận chuyển cho kiện này</div>
                              <div className="chk-ship-options">
                                <button
                                  type="button"
                                  className={`chk-ship-opt ${chosenShip === 'STANDARD' ? 'active' : ''}`}
                                  onClick={() =>
                                    setVillageShipping((prev) => ({
                                      ...prev,
                                      [group.villageId]: 'STANDARD',
                                    }))
                                  }
                                >
                                  <div className="chk-ship-opt-left">
                                    <span className="chk-radio-dot" aria-hidden="true" />
                                    <div>
                                      <div className="chk-ship-name">Giao hàng tiêu chuẩn</div>
                                      <div className="chk-ship-eta">Dự kiến 2 – 4 ngày làm việc</div>
                                    </div>
                                  </div>
                                  <span className="chk-ship-price">
                                    {formatVND(SHIPPING_PRICES.STANDARD)}
                                  </span>
                                </button>

                                {(() => {
                                  const canExpress = isSameProvinceForExpress(group.villageProvince);
                                  return (
                                    <button
                                      type="button"
                                      disabled={!canExpress}
                                      className={`chk-ship-opt ${chosenShip === 'EXPRESS' ? 'active' : ''}`}
                                      style={!canExpress ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
                                      onClick={() => {
                                        if (!canExpress) return;
                                        setVillageShipping((prev) => ({
                                          ...prev,
                                          [group.villageId]: 'EXPRESS',
                                        }));
                                      }}
                                    >
                                      <div className="chk-ship-opt-left">
                                        <span className="chk-radio-dot" aria-hidden="true" />
                                        <div>
                                          <div className="chk-ship-name">Giao nhanh nội thành</div>
                                          <div className="chk-ship-eta">
                                            {canExpress
                                              ? 'Ưu tiên đóng gói, giao trong 24h'
                                              : `Chỉ áp dụng giao nội tỉnh ${group.villageProvince || 'cùng làng nghề'}`}
                                          </div>
                                        </div>
                                      </div>
                                      <span className="chk-ship-price">
                                        {formatVND(SHIPPING_PRICES.EXPRESS)}
                                      </span>
                                    </button>
                                  );
                                })()}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>
              </div>

              {/* ================= RIGHT COLUMN: STICKY SUMMARY ================= */}
              <aside className="chk-right-col">
                <section className="chk-summary-card">
                  <div className="chk-sum-head">
                    <h2 className="chk-sum-title">Tóm tắt đơn hàng</h2>
                    <span className="chk-sum-pill">
                      {totalQty} sản phẩm ({checkoutItems.length} loại)
                    </span>
                  </div>

                  {/* Breakdown Rows */}
                  <div className="chk-sum-rows">
                    <div className="chk-sum-row">
                      <span>Tạm tính</span>
                      <strong>{formatVND(subtotal)}</strong>
                    </div>

                    <div className="chk-sum-row">
                      <span>Tổng phí vận chuyển</span>
                      <div>
                        <strong>{formatVND(totalShipping)}</strong>
                        <span className="chk-sum-sub">
                          {villageGroups.length} kiện hàng từ {villageGroups.length} làng nghề
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Grand Total */}
                  <div className="chk-sum-total">
                    <div className="chk-sum-total-row">
                      <span className="chk-sum-total-label">Tổng thanh toán</span>
                      <span className="chk-sum-total-val">{formatVND(grandTotal)}</span>
                    </div>
                    <p className="chk-sum-note">
                      Đã bao gồm đóng gói chống sốc tiêu chuẩn làng nghề &amp; VAT (nếu có).
                    </p>
                  </div>

                  {/* CTA Buttons */}
                  <div className="chk-actions">
                    <button
                      type="button"
                      className="chk-btn primary"
                      disabled={checkoutItems.length === 0}
                      onClick={handleProceedToPaymentStep}
                    >
                      <span>Tiếp tục thanh toán</span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <line x1="5" y1="12" x2="19" y2="12" />
                        <polyline points="12 5 19 12 12 19" />
                      </svg>
                    </button>

                    <button
                      type="button"
                      className="chk-btn outline"
                      onClick={onBackToCart}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                        <line x1="19" y1="12" x2="5" y2="12" />
                        <polyline points="12 19 5 12 12 5" />
                      </svg>
                      <span>Quay lại giỏ hàng</span>
                    </button>
                  </div>
                </section>

                {/* Heritage Assurance Strip */}
                <section className="chk-guarantee" aria-label="Cam kết bảo vệ đơn hàng">
                  <div className="chk-guarantee-item">
                    <span className="chk-guarantee-icon" aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <polyline points="9 12 11 14 15 10" />
                      </svg>
                    </span>
                    <span>
                      <strong>100% chế tác chính gốc</strong> — kiểm chứng nguồn gốc trực tiếp từ nghệ nhân làng nghề.
                    </span>
                  </div>
                  <div className="chk-guarantee-item">
                    <span className="chk-guarantee-icon" aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <rect x="1" y="3" width="15" height="13" />
                        <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                        <circle cx="5.5" cy="18.5" r="2.5" />
                        <circle cx="18.5" cy="18.5" r="2.5" />
                      </svg>
                    </span>
                    <span>
                      <strong>Đóng gói chống sốc</strong> — bọc đệm chuyên biệt theo từng dòng nghề thủ công, gửi hóa đơn điện tử tự động qua email.
                    </span>
                  </div>
                </section>
              </aside>
            </div>
          )}
        </div>
      </main>

      <Footer
        onBackToHome={onBackToHome}
        onNavigateSection={(section) => onNavigateToExplore?.(section)}
      />

      <FloatingActionBubbles />
    </div>
  );
};

export default CheckoutPage;
