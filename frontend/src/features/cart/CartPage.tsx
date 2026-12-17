import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import Modal from '@/components/ui/Modal';
import VnAddressFields from '@/components/ui/VnAddressSelector';
import {
  fetchVnProvinces,
  fetchVnWards,
  formatVnFullAddress,
  parseVnAddressString,
} from '@/services/api/vnAddress';
import {
  authApi,
  ordersApi,
  paymentsApi,
  getAccessToken,
  CartDto,
  CartItemDto,
} from '@/services/api';
import { formatVND } from '@/features/workshops/bookingUtils';

interface CartPageProps {
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectProduct?: (slugOrId: string | number) => void;
  onProceedToCheckout?: (selectedCartItemIds: number[]) => void;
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

interface VillageCartGroup {
  key: string;
  villageId: number;
  villageName: string;
  villageSlug?: string;
  locationText: string;
  artisanName: string;
  items: CartItemDto[];
}

const FALLBACK_PRODUCT_IMG =
  'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=240&q=80';

const SHIPPING_PER_VILLAGE = 30000;

const getInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

export const CartPage: React.FC<CartPageProps> = ({
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onSelectVillage,
  onSelectProduct,
  onProceedToCheckout,
  onNavigateToLogin,
  onNavigateToProfile,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [cart, setCart] = useState<CartDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Checkout Modal State
  const [checkoutOpen, setCheckoutOpen] = useState<boolean>(false);
  const [recipientName, setRecipientName] = useState<string>('');
  const [recipientPhone, setRecipientPhone] = useState<string>('');
  const [shippingAddress, setShippingAddress] = useState<string>('');
  const [shippingProvince, setShippingProvince] = useState<string>('');
  const [shippingWard, setShippingWard] = useState<string>('');
  const [shippingNote, setShippingNote] = useState<string>('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState<boolean>(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const skipNextCartEventRef = React.useRef(false);

  const fetchCart = useCallback(async (selectAllAvailableOnLoad = false, silent = false) => {
    if (!getAccessToken()) {
      setCart(null);
      setSelectedIds(new Set());
      setIsLoading(false);
      return;
    }
    if (!silent) {
      setIsLoading(true);
    }
    try {
      const res = await ordersApi.getCart();
      if (res.success && res.data) {
        setCart(res.data);
        const availableIds = (res.data.items || [])
          .filter((it) => it.is_available !== false && (it.sellable_quantity ?? 1) > 0)
          .map((it) => it.cart_item_id);
        setSelectedIds((prev) => {
          if (selectAllAvailableOnLoad) return new Set(availableIds);
          const availSet = new Set(availableIds);
          const kept = new Set<number>();
          prev.forEach((id) => {
            if (availSet.has(id)) kept.add(id);
          });
          return kept;
        });
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể tải dữ liệu giỏ hàng từ máy chủ.');
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    fetchCart(true);
    const onCartEvent = () => {
      if (skipNextCartEventRef.current) {
        skipNextCartEventRef.current = false;
        return;
      }
      fetchCart(false, true);
    };
    window.addEventListener('lc:cart-updated', onCartEvent);
    return () => window.removeEventListener('lc:cart-updated', onCartEvent);
  }, [fetchCart]);

  // Prefill recipient contact from logged-in profile
  useEffect(() => {
    if (!getAccessToken()) return;
    authApi
      .getMe()
      .then((res) => {
        if (res.success && res.data) {
          setRecipientName((prev) => prev || res.data.full_name || '');
          setRecipientPhone((prev) => prev || res.data.phone || '');
          const savedAddr = res.data.address || '';
          setShippingAddress((prev) => prev || savedAddr);
          if (savedAddr.trim()) {
            Promise.all([fetchVnProvinces(), fetchVnWards()])
              .then(([provs, wards]) => {
                const parsed = parseVnAddressString(savedAddr, provs, wards);
                if (parsed.province) {
                  setShippingProvince((prev) => prev || parsed.province);
                  setShippingWard((prev) => prev || parsed.ward);
                  setShippingAddress((prev) => (prev === savedAddr ? parsed.detail || savedAddr : prev));
                }
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {});
  }, [isLoggedIn]);

  const items = cart?.items || [];

  const availableItems = useMemo(
    () => items.filter((it) => it.is_available !== false && (it.sellable_quantity ?? 1) > 0),
    [items]
  );

  // Group items by Craft Village
  const villageGroups = useMemo<VillageCartGroup[]>(() => {
    const map = new Map<string, VillageCartGroup>();
    items.forEach((it) => {
      const vId = it.village_id || 0;
      const key = String(vId);
      const locParts = [it.village_district, it.village_province].filter(Boolean).join(', ');
      if (!map.has(key)) {
        map.set(key, {
          key,
          villageId: vId,
          villageName: it.village_name || 'Làng nghề LocalCraft',
          villageSlug: it.village_slug,
          locationText: locParts ? `${it.village_name || ''} (${locParts})` : it.village_name || '',
          artisanName: it.artisan_name || it.village_name || 'Xưởng thủ công truyền thống',
          items: [],
        });
      }
      map.get(key)!.items.push(it);
    });
    return Array.from(map.values());
  }, [items]);

  const selectedItems = useMemo(
    () => availableItems.filter((it) => selectedIds.has(it.cart_item_id)),
    [availableItems, selectedIds]
  );

  const selectedQty = useMemo(
    () => selectedItems.reduce((sum, it) => sum + it.quantity, 0),
    [selectedItems]
  );

  const selectedSubtotal = useMemo(
    () => selectedItems.reduce((sum, it) => sum + Number(it.line_total || 0), 0),
    [selectedItems]
  );

  const selectedVillageCount = useMemo(() => {
    const villages = new Set(selectedItems.map((it) => it.village_id || 0));
    return villages.size;
  }, [selectedItems]);

  const estimatedShipping = selectedVillageCount * SHIPPING_PER_VILLAGE;
  const grandTotal = selectedSubtotal + estimatedShipping;

  const isAllSelected =
    availableItems.length > 0 && selectedItems.length === availableItems.length;

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(availableItems.map((it) => it.cart_item_id)));
    }
  };

  const toggleSelectItem = (item: CartItemDto) => {
    const avail = item.is_available !== false && (item.sellable_quantity ?? 1) > 0;
    if (!avail) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.cart_item_id)) next.delete(item.cart_item_id);
      else next.add(item.cart_item_id);
      return next;
    });
  };

  const toggleSelectGroup = (group: VillageCartGroup) => {
    const groupAvailIds = group.items
      .filter((it) => it.is_available !== false && (it.sellable_quantity ?? 1) > 0)
      .map((it) => it.cart_item_id);
    if (groupAvailIds.length === 0) return;

    const allChecked = groupAvailIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      groupAvailIds.forEach((id) => {
        if (allChecked) next.delete(id);
        else next.add(id);
      });
      return next;
    });
  };

  const handleUpdateQty = async (item: CartItemDto, delta: number) => {
    const nextQty = item.quantity + delta;
    if (nextQty <= 0) {
      handleRemoveItem(item.cart_item_id);
      return;
    }
    if (item.sellable_quantity !== undefined && nextQty > item.sellable_quantity) {
      showToast(`Số lượng tồn kho chỉ còn ${item.sellable_quantity} sản phẩm.`);
      return;
    }

    setBusyItemId(item.cart_item_id);
    skipNextCartEventRef.current = true;
    try {
      const res = await ordersApi.updateCartItem(item.cart_item_id, nextQty);
      if (res.success && res.data) {
        setCart(res.data);
      }
    } catch (err: any) {
      skipNextCartEventRef.current = false;
      showToast(err?.message || 'Không thể cập nhật số lượng.');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleRemoveItem = async (cartItemId: number) => {
    setBusyItemId(cartItemId);
    skipNextCartEventRef.current = true;
    try {
      const res = await ordersApi.removeCartItem(cartItemId);
      if (res.success && res.data) {
        setCart(res.data);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(cartItemId);
          return next;
        });
        showToast('Đã xóa sản phẩm khỏi giỏ hàng.');
      }
    } catch (err: any) {
      skipNextCartEventRef.current = false;
      showToast(err?.message || 'Không thể xóa sản phẩm.');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDeleteSelected = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setIsBulkDeleting(true);
    try {
      let latestCart: CartDto | null = null;
      for (const id of ids) {
        skipNextCartEventRef.current = true;
        const res = await ordersApi.removeCartItem(id);
        if (res.success && res.data) latestCart = res.data;
      }
      if (latestCart) setCart(latestCart);
      setSelectedIds(new Set());
      showToast(`Đã xóa ${ids.length} sản phẩm đã chọn khỏi giỏ hàng.`);
    } catch (err: any) {
      skipNextCartEventRef.current = false;
      showToast(err?.message || 'Không thể xóa một số mục đã chọn.');
      fetchCart(false, true);
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent, payViaVnpay: boolean) => {
    e.preventDefault();
    if (selectedItems.length === 0) {
      showToast('Vui lòng chọn ít nhất 1 sản phẩm khả dụng để đặt hàng.');
      return;
    }
    const composedAddress = formatVnFullAddress({
      detail: shippingAddress,
      ward: shippingWard,
      province: shippingProvince,
    });
    if (!recipientName.trim() || !recipientPhone.trim() || !composedAddress.trim()) {
      showToast('Vui lòng điền đầy đủ họ tên, số điện thoại và địa chỉ giao hàng.');
      return;
    }

    setIsSubmittingOrder(true);
    try {
      const orderRes = await ordersApi.createOrder({
        recipient_name: recipientName.trim(),
        recipient_phone: recipientPhone.trim(),
        shipping_address: composedAddress,
        shipping_note: shippingNote.trim() || undefined,
        payment_method: payViaVnpay ? 'VNPAY' : 'COD',
        cart_item_ids: selectedItems.map((it) => it.cart_item_id),
      });

      if (!orderRes.success || !orderRes.data?.orders?.length) {
        showToast(orderRes.message || 'Không thể tạo đơn hàng.');
        return;
      }

      const createdOrders = orderRes.data.orders;
      if (payViaVnpay) {
        const orderIds = createdOrders.map((o) => o.order_id);
        const vnpayRes = await paymentsApi.createVnpayUrl({
          ...(orderIds.length > 1 ? { order_ids: orderIds } : { order_id: orderIds[0] }),
          bank_code: '',
          locale: 'vn',
          return_url: `${window.location.origin}/payment/vnpay-return`,
        });
        if (vnpayRes.success && vnpayRes.data?.payment_url) {
          showToast('Đang chuyển hướng sang cổng thanh toán VNPay...');
          window.location.href = vnpayRes.data.payment_url;
          return;
        }
        showToast(
          vnpayRes.message ||
            'Đơn hàng đã được tạo nhưng không thể kết nối VNPay lúc này. Vui lòng thanh toán lại trong Hồ sơ → Đơn hàng.'
        );
        setCheckoutOpen(false);
        fetchCart(true);
        setTimeout(() => {
          onNavigateToProfile?.('orders');
        }, 1000);
        return;
      }

      setCheckoutOpen(false);
      setShippingNote('');
      const codes = createdOrders.map((o) => o.order_code).join(', ');
      showToast(`Đặt hàng thành công (${codes})!`);
      fetchCart(true);
      setTimeout(() => {
        onNavigateToProfile?.('orders');
      }, 900);
    } catch (err: any) {
      showToast(err?.message || 'Đã có lỗi khi tạo đơn hàng.');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'products') onNavigateToProducts?.();
    else if (section === 'villages') onNavigateToVillages?.();
    else if (section === 'workshops') onNavigateToWorkshops?.();
    else onNavigateToExplore?.(section);
  };

  const isAuthenticated = Boolean(getAccessToken());

  return (
    <div className="cart-page">
      {toastMsg && (
        <div className="cart-toast" role="status">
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

      <main className="cart-main">
        <div className="cart-container">
          {/* 1. Breadcrumb */}
          <nav className="cart-breadcrumb" aria-label="Đường dẫn">
            <button type="button" className="cart-crumb-btn" onClick={onBackToHome}>
              Trang chủ
            </button>
            <span>›</span>
            <span className="cart-crumb-current">Giỏ hàng</span>
          </nav>

          {/* 2. Page Header */}
          <header className="cart-header">
            <div>
              <div className="cart-title-row">
                <h1 className="cart-title">Giỏ hàng</h1>
                <span className="cart-count-pill">
                  {cart?.total_items ?? 0} sản phẩm
                </span>
              </div>
              <p className="cart-subtitle">
                Kiểm tra các tác phẩm thủ công bạn đã lựa chọn trước khi đặt hàng từ làng nghề.
              </p>
            </div>
          </header>

          {/* 3. Content States */}
          {!isAuthenticated ? (
            <section className="cart-empty-card">
              <div className="cart-empty-icon">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>
              <h2 className="cart-empty-title">Đăng nhập để xem giỏ hàng</h2>
              <p className="cart-empty-desc">
                Đăng nhập vào tài khoản LocalCraft để đồng bộ tác phẩm yêu thích và đặt hàng trực tiếp từ các làng nghề truyền thống.
              </p>
              <div className="cart-empty-actions">
                <button
                  type="button"
                  className="cart-btn primary"
                  style={{ width: 'auto', padding: '0 26px' }}
                  onClick={onNavigateToLogin}
                >
                  Đăng nhập ngay
                </button>
                <button
                  type="button"
                  className="cart-btn outline"
                  style={{ width: 'auto', padding: '0 22px' }}
                  onClick={onNavigateToProducts}
                >
                  Khám phá sản phẩm
                </button>
              </div>
            </section>
          ) : isLoading ? (
            <div className="cart-grid">
              <div className="cart-left-col">
                <div className="cart-skeleton" style={{ height: 58 }} />
                <div className="cart-skeleton" style={{ height: 220 }} />
                <div className="cart-skeleton" style={{ height: 180 }} />
              </div>
              <div className="cart-skeleton" style={{ height: 380 }} />
            </div>
          ) : items.length === 0 ? (
            <section className="cart-empty-card">
              <div className="cart-empty-icon">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
              </div>
              <h2 className="cart-empty-title">Giỏ hàng của bạn đang trống</h2>
              <p className="cart-empty-desc">
                Hãy khám phá các tác phẩm gốm sứ, lụa tơ tằm, mây tre đan và sơn mài chế tác tay từ nghệ nhân khắp ba miền.
              </p>
              <div className="cart-empty-actions">
                <button
                  type="button"
                  className="cart-btn primary"
                  style={{ width: 'auto', padding: '0 26px' }}
                  onClick={onNavigateToProducts}
                >
                  <span>Khám phá tác phẩm thủ công</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <polyline points="12 5 19 12 12 19" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="cart-btn outline"
                  style={{ width: 'auto', padding: '0 22px' }}
                  onClick={onNavigateToVillages}
                >
                  Xem các làng nghề
                </button>
              </div>
            </section>
          ) : (
            <div className="cart-grid">
              {/* ================= LEFT COLUMN: TOOLBAR + VILLAGE GROUPS ================= */}
              <div className="cart-left-col">
                {/* Select All Toolbar */}
                <div className="cart-toolbar">
                  <button
                    type="button"
                    className="cart-select-all-btn"
                    onClick={toggleSelectAll}
                  >
                    <span
                      className={`cart-checkbox ${isAllSelected ? 'checked' : ''}`}
                      aria-hidden="true"
                    >
                      {isAllSelected && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </span>
                    <span>
                      Chọn tất cả ({availableItems.length} sản phẩm khả dụng)
                    </span>
                  </button>

                  <button
                    type="button"
                    className="cart-delete-selected-btn"
                    disabled={selectedItems.length === 0 || isBulkDeleting}
                    onClick={handleDeleteSelected}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                      <path d="M10 11v6M14 11v6" />
                    </svg>
                    <span>
                      {isBulkDeleting
                        ? 'Đang xóa...'
                        : `Xóa mục đã chọn${selectedItems.length > 0 ? ` (${selectedItems.length})` : ''}`}
                    </span>
                  </button>
                </div>

                {/* Village Groups */}
                {villageGroups.map((group) => {
                  const groupAvailItems = group.items.filter(
                    (it) => it.is_available !== false && (it.sellable_quantity ?? 1) > 0
                  );
                  const allGroupChecked =
                    groupAvailItems.length > 0 &&
                    groupAvailItems.every((it) => selectedIds.has(it.cart_item_id));
                  const groupHasAvail = groupAvailItems.length > 0;

                  return (
                    <section key={group.key} className="cart-group-card">
                      {/* Village Header */}
                      <div className="cart-group-head">
                        <div className="cart-group-left">
                          <button
                            type="button"
                            className={`cart-checkbox ${allGroupChecked ? 'checked' : ''}`}
                            disabled={!groupHasAvail}
                            onClick={() => toggleSelectGroup(group)}
                            aria-label={`Chọn tất cả sản phẩm của ${group.villageName}`}
                          >
                            {allGroupChecked && (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </button>

                          <div className={`cart-group-avatar ${!groupHasAvail ? 'muted' : ''}`}>
                            {getInitials(group.artisanName)}
                          </div>

                          <div className="cart-group-title-wrap">
                            <span className="cart-group-name">{group.artisanName}</span>
                            {group.artisanName !== group.villageName && (
                              <>
                                <span className="cart-group-dot">•</span>
                                <span className="cart-group-loc">{group.locationText}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {(group.villageSlug || group.villageId > 0) && onSelectVillage && (
                          <button
                            type="button"
                            className="cart-visit-shop-btn"
                            onClick={() =>
                              onSelectVillage(group.villageSlug || group.villageId)
                            }
                          >
                            <span>Xem xưởng</span>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                              <polyline points="9 18 15 12 9 6" />
                            </svg>
                          </button>
                        )}
                      </div>

                      {/* Items in Village */}
                      <div>
                        {group.items.map((item) => {
                          const isAvail =
                            item.is_available !== false && (item.sellable_quantity ?? 1) > 0;
                          const isChecked = isAvail && selectedIds.has(item.cart_item_id);
                          const isBusy = busyItemId === item.cart_item_id;
                          const variantMeta = [
                            item.variant_name,
                            item.variant_color,
                            item.variant_size,
                          ]
                            .filter(Boolean)
                            .join(' • ');

                          return (
                            <article
                              key={item.cart_item_id}
                              className={`cart-item-row ${!isAvail ? 'unavailable' : ''}`}
                            >
                              <div className="cart-item-main">
                                <button
                                  type="button"
                                  className={`cart-checkbox ${isChecked ? 'checked' : ''}`}
                                  disabled={!isAvail}
                                  onClick={() => toggleSelectItem(item)}
                                  aria-label={`Chọn ${item.product_name}`}
                                >
                                  {isChecked && (
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2">
                                      <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  className="cart-item-thumb-btn"
                                  onClick={() =>
                                    (item.product_slug || item.product_id) &&
                                    onSelectProduct?.(item.product_slug || item.product_id!)
                                  }
                                >
                                  <img
                                    src={item.product_image || FALLBACK_PRODUCT_IMG}
                                    alt={item.product_name}
                                  />
                                </button>

                                <div className="cart-item-info">
                                  <div className="cart-item-title-line">
                                    <button
                                      type="button"
                                      className="cart-item-name"
                                      onClick={() =>
                                        (item.product_slug || item.product_id) &&
                                        onSelectProduct?.(item.product_slug || item.product_id!)
                                      }
                                    >
                                      {item.product_name}
                                    </button>
                                    {!isAvail && (
                                      <span className="cart-oos-badge">
                                        {item.sellable_quantity !== undefined && item.sellable_quantity > 0
                                          ? 'Vượt tồn kho'
                                          : 'Tạm hết hàng'}
                                      </span>
                                    )}
                                  </div>

                                  {variantMeta && (
                                    <div className="cart-item-variant">{variantMeta}</div>
                                  )}

                                  {!isAvail ? (
                                    <div className="cart-stock-warn">
                                      {item.sellable_quantity !== undefined && item.sellable_quantity > 0
                                        ? `Chỉ còn ${item.sellable_quantity} sản phẩm — vui lòng giảm số lượng để thanh toán`
                                        : 'Sản phẩm tạm hết hàng, không thể chọn thanh toán'}
                                    </div>
                                  ) : item.sellable_quantity !== undefined &&
                                    item.sellable_quantity <= 5 ? (
                                    <div className="cart-stock-warn">
                                      Chỉ còn {item.sellable_quantity} sản phẩm tại xưởng
                                    </div>
                                  ) : null}
                                </div>
                              </div>

                              <div className="cart-item-controls">
                                {(isAvail || (item.sellable_quantity !== undefined && item.sellable_quantity > 0)) && (
                                  <>
                                    <span className="cart-unit-price">
                                      {formatVND(item.price)}
                                    </span>

                                    <div className="cart-stepper">
                                      <button
                                        type="button"
                                        className="cart-stepper-btn"
                                        disabled={isBusy}
                                        onClick={() => handleUpdateQty(item, -1)}
                                        aria-label="Giảm số lượng"
                                      >
                                        −
                                      </button>
                                      <span className="cart-stepper-val">{item.quantity}</span>
                                      <button
                                        type="button"
                                        className="cart-stepper-btn"
                                        disabled={
                                          isBusy ||
                                          (item.sellable_quantity !== undefined &&
                                            item.quantity >= item.sellable_quantity)
                                        }
                                        onClick={() => handleUpdateQty(item, 1)}
                                        aria-label="Tăng số lượng"
                                      >
                                        +
                                      </button>
                                    </div>

                                    <span className="cart-line-total">
                                      {formatVND(item.line_total)}
                                    </span>
                                  </>
                                )}

                                <button
                                  type="button"
                                  className="cart-remove-btn"
                                  disabled={isBusy}
                                  onClick={() => handleRemoveItem(item.cart_item_id)}
                                  title="Xóa khỏi giỏ hàng"
                                  aria-label={`Xóa ${item.product_name}`}
                                >
                                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                                    <polyline points="3 6 5 6 21 6" />
                                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                    <path d="M10 11v6M14 11v6" />
                                  </svg>
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>

              {/* ================= RIGHT COLUMN: STICKY SUMMARY ================= */}
              <aside className="cart-right-col">
                <section className="cart-summary-card">
                  <h2 className="cart-summary-title">Tóm tắt đơn hàng</h2>

                  <div className="cart-summary-rows">
                    <div className="cart-summary-row">
                      <span>Sản phẩm đã chọn</span>
                      <strong>
                        {selectedQty} sản phẩm ({selectedItems.length} loại)
                      </strong>
                    </div>

                    <div className="cart-summary-row">
                      <span>Tạm tính</span>
                      <strong>{formatVND(selectedSubtotal)}</strong>
                    </div>

                    <div className="cart-summary-row">
                      <span>Phí vận chuyển</span>
                      <div>
                        <strong>
                          {selectedVillageCount > 0 ? formatVND(estimatedShipping) : 'Chưa tính'}
                        </strong>
                        {selectedVillageCount > 0 && (
                          <span className="cart-summary-subnote">
                            {selectedVillageCount} xưởng × {formatVND(SHIPPING_PER_VILLAGE)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="cart-summary-total-box">
                    <div className="cart-summary-total-row">
                      <span className="cart-summary-total-label">Tổng cộng</span>
                      <span className="cart-summary-total-val">
                        {formatVND(selectedItems.length > 0 ? grandTotal : 0)}
                      </span>
                    </div>
                    <p className="cart-summary-pack-note">
                      Đã bao gồm đóng gói chống sốc bảo vệ sản phẩm thủ công
                    </p>
                  </div>

                  <div className="cart-summary-actions">
                    <button
                      type="button"
                      className="cart-btn primary"
                      disabled={selectedItems.length === 0}
                      onClick={() => {
                        if (onProceedToCheckout) {
                          onProceedToCheckout(selectedItems.map((it) => it.cart_item_id));
                        } else {
                          setCheckoutOpen(true);
                        }
                      }}
                    >
                      <span>Tiến hành đặt hàng</span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <line x1="5" y1="12" x2="19" y2="12" />
                        <polyline points="12 5 19 12 12 19" />
                      </svg>
                    </button>

                    <button
                      type="button"
                      className="cart-btn outline"
                      onClick={onNavigateToProducts}
                    >
                      Tiếp tục khám phá
                    </button>
                  </div>

                  <div className="cart-trust-box">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <polyline points="9 12 11 14 15 10" />
                    </svg>
                    <span>
                      100% sản phẩm chính gốc từ làng nghề, kiểm tra tồn kho thực tế trước khi xác nhận.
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
        onNavigateSection={(sec) => {
          if (sec === 'products') onNavigateToProducts?.();
          else if (sec === 'villages') onNavigateToVillages?.();
          else if (sec === 'workshops') onNavigateToWorkshops?.();
          else onNavigateToExplore?.(sec);
        }}
      />

      <FloatingActionBubbles />

      {/* Selective Cart Checkout Modal */}
      <Modal
        isOpen={checkoutOpen}
        onClose={() => !isSubmittingOrder && setCheckoutOpen(false)}
        title="Xác nhận thông tin giao hàng"
        maxWidth="540px"
      >
        <form
          onSubmit={(e) => handlePlaceOrder(e, true)}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div className="cart-checkout-summary">
            <div className="cart-checkout-summary-row">
              <span>Số sản phẩm đặt mua</span>
              <strong>
                {selectedQty} sản phẩm ({selectedItems.length} loại · {selectedVillageCount} xưởng)
              </strong>
            </div>
            <div className="cart-checkout-summary-row">
              <span>Tạm tính</span>
              <strong>{formatVND(selectedSubtotal)}</strong>
            </div>
            <div className="cart-checkout-summary-row">
              <span>Phí vận chuyển ({selectedVillageCount} xưởng)</span>
              <strong>{formatVND(estimatedShipping)}</strong>
            </div>
            <div className="cart-checkout-summary-row total">
              <span>Tổng thanh toán</span>
              <span>{formatVND(grandTotal)}</span>
            </div>
          </div>

          <div className="pd-form-field">
            <label htmlFor="cart-rec-name">Họ và tên người nhận *</label>
            <input
              id="cart-rec-name"
              type="text"
              required
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              placeholder="Nguyễn Hoàng Minh"
            />
          </div>

          <div className="pd-form-field">
            <label htmlFor="cart-rec-phone">Số điện thoại nhận hàng *</label>
            <input
              id="cart-rec-phone"
              type="tel"
              required
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              placeholder="0912 345 678"
            />
          </div>

          <div className="pd-form-field">
            <VnAddressFields
              idPrefix="cart-rec"
              province={shippingProvince}
              ward={shippingWard}
              detail={shippingAddress}
              onProvinceChange={setShippingProvince}
              onWardChange={setShippingWard}
              onDetailChange={setShippingAddress}
              requiredProvince
              requiredDetail
              detailLabel="Địa chỉ giao hàng chi tiết"
              detailPlaceholder="Số nhà, tên đường, thôn/xóm..."
            />
          </div>

          <div className="pd-form-field">
            <label htmlFor="cart-rec-note">Ghi chú cho xưởng đóng gói (tùy chọn)</label>
            <input
              id="cart-rec-note"
              type="text"
              value={shippingNote}
              onChange={(e) => setShippingNote(e.target.value)}
              placeholder="VD: Giao giờ hành chính, gói quà tặng..."
            />
          </div>

          <div className="cart-modal-actions-grid">
            <button type="submit" className="cart-btn primary" disabled={isSubmittingOrder}>
              {isSubmittingOrder ? 'Đang xử lý...' : 'Thanh toán VNPay'}
            </button>
            <button
              type="button"
              className="cart-btn outline"
              disabled={isSubmittingOrder}
              onClick={(e) => handlePlaceOrder(e, false)}
            >
              Đặt hàng (COD)
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default CartPage;
