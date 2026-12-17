import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import Modal from '@/components/ui/Modal';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import ReviewListSection from '@/components/ui/ReviewListSection';
import {
  discoveryApi,
  recommendationsApi,
  ordersApi,
  getAccessToken,
  ProductDetailDto,
} from '@/services/api';

interface ProductDetailPageProps {
  productSlugOrId: string | number;
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectProduct?: (slugOrId: string | number) => void;
  onNavigateToCheckout?: (selectedItemIds?: number[]) => void;
  onNavigateToLogin?: () => void;
  onNavigateToProfile?: () => void;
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

type DetailTabKey = 'specs' | 'process' | 'care';

const FALLBACK_IMG =
  'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=1000&q=80';
const FALLBACK_AVATAR =
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80';

const formatVND = (amount: string | number): string => {
  const num = Number(amount);
  if (Number.isNaN(num)) return '0₫';
  return `${Math.round(num).toLocaleString('vi-VN')}₫`;
};

const renderSpecIcon = (iconKey?: string) => {
  switch (iconKey) {
    case 'flame':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
        </svg>
      );
    case 'ruler':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z" />
          <path d="m14.5 12.5 2-2" />
          <path d="m11.5 9.5 2-2" />
          <path d="m8.5 6.5 2-2" />
        </svg>
      );
    case 'hand':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" />
          <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" />
          <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" />
          <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
        </svg>
      );
    case 'origin':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      );
    case 'care':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <polyline points="9 12 11 14 15 10" />
        </svg>
      );
    default:
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 17 12 22 22 17" />
          <polyline points="2 12 12 17 22 12" />
        </svg>
      );
  }
};

export const ProductDetailPage: React.FC<ProductDetailPageProps> = ({
  productSlugOrId,
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onSelectVillage,
  onSelectProduct,
  onNavigateToCheckout,
  onNavigateToLogin,
  onNavigateToProfile,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [product, setProduct] = useState<ProductDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeImageUrl, setActiveImageUrl] = useState<string>('');
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState<number>(1);
  const [activeTab, setActiveTab] = useState<DetailTabKey>('specs');

  const [favoritedIds, setFavoritedIds] = useState<Set<number>>(new Set());
  const [isAddingToCart, setIsAddingToCart] = useState<boolean>(false);
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);
  const [artisanModalOpen, setArtisanModalOpen] = useState<boolean>(false);

  // Quick Order Modal
  const [buyModalOpen, setBuyModalOpen] = useState<boolean>(false);
  const [recipientName, setRecipientName] = useState<string>(
    currentUser?.fullName || currentUser?.full_name || ''
  );
  const [recipientPhone, setRecipientPhone] = useState<string>('');
  const [shippingAddress, setShippingAddress] = useState<string>('');
  const [shippingNote, setShippingNote] = useState<string>('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState<boolean>(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3400);
  }, []);

  const fetchDetail = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      const res = await discoveryApi.getProductDetail(productSlugOrId);
      if (res.success && res.data) {
        setProduct(res.data);
        const firstImg =
          res.data.cover_image_url || res.data.images?.[0]?.image_url || FALLBACK_IMG;
        setActiveImageUrl(firstImg);
        const defaultVariant =
          res.data.variants?.find((v) => v.sellable_quantity > 0) || res.data.variants?.[0];
        setSelectedVariantId(defaultVariant ? defaultVariant.variant_id : null);
        setQuantity(1);
        setActiveTab('specs');
        recommendationsApi.trackInteraction({
          target_type: 'PRODUCT',
          target_id: res.data.product_id,
          action_type: 'VIEW',
        });
      } else {
        setLoadError(res.message || 'Không tìm thấy thông tin sản phẩm.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Đã có lỗi khi tải chi tiết sản phẩm.');
    } finally {
      setIsLoading(false);
    }
  }, [productSlugOrId]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  useEffect(() => {
    if (!getAccessToken()) return;
    recommendationsApi
      .getFavorites()
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          const ids = new Set<number>(
            res.data.filter((f) => f.target_type === 'PRODUCT').map((f) => Number(f.target_id))
          );
          setFavoritedIds(ids);
        }
      })
      .catch(() => {});
  }, [isLoggedIn]);

  const galleryImages = useMemo(() => {
    if (!product) return [];
    const list: Array<{ url: string; alt: string }> = [];
    if (product.images && product.images.length > 0) {
      product.images.forEach((img, i) => {
        if (img.image_url && !list.some((x) => x.url === img.image_url)) {
          list.push({
            url: img.image_url,
            alt: img.alt_text || `${product.product_name} - Ảnh ${i + 1}`,
          });
        }
      });
    }
    if (product.cover_image_url && !list.some((x) => x.url === product.cover_image_url)) {
      list.unshift({ url: product.cover_image_url, alt: product.product_name });
    }
    if (list.length === 0) {
      list.push({ url: FALLBACK_IMG, alt: product.product_name });
    }
    return list.slice(0, 4);
  }, [product]);

  const selectedVariant = useMemo(() => {
    if (!product?.variants || product.variants.length === 0) return null;
    return product.variants.find((v) => v.variant_id === selectedVariantId) || product.variants[0];
  }, [product, selectedVariantId]);

  const displayPrice = selectedVariant ? selectedVariant.price : product?.base_price || 0;
  const variantStock = selectedVariant
    ? selectedVariant.sellable_quantity
    : product?.total_stock || 0;

  const handleToggleFavorite = async (productId: number, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để lưu sản phẩm yêu thích.');
      onNavigateToLogin?.();
      return;
    }
    const alreadyFav = favoritedIds.has(productId);
    try {
      const res = await recommendationsApi.toggleFavorite('PRODUCT', productId);
      if (res.success) {
        setFavoritedIds((prev) => {
          const next = new Set(prev);
          if (alreadyFav) next.delete(productId);
          else next.add(productId);
          return next;
        });
        showToast(alreadyFav ? 'Đã bỏ lưu khỏi yêu thích.' : 'Đã lưu tác phẩm vào yêu thích.');
      }
    } catch {
      showToast('Không thể cập nhật trạng thái yêu thích.');
    }
  };

  const handleAddToCart = async () => {
    if (!product) return;
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để thêm tác phẩm vào giỏ hàng.');
      onNavigateToLogin?.();
      return;
    }
    setIsAddingToCart(true);
    try {
      const res = await ordersApi.addToCart({
        variant_id: selectedVariant?.variant_id,
        product_id: product.product_id,
        quantity,
      });
      if (res.success) {
        window.dispatchEvent(new CustomEvent('lc:cart-updated'));
        showToast(`Đã thêm ${quantity} × "${product.product_name}" vào giỏ hàng!`);
      } else {
        showToast(res.message || 'Không thể thêm sản phẩm vào giỏ hàng.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể thêm sản phẩm vào giỏ hàng.');
    } finally {
      setIsAddingToCart(false);
    }
  };

  const handleOpenBuyNow = () => {
    if (!product) return;
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để đặt mua tác phẩm.');
      onNavigateToLogin?.();
      return;
    }
    const targetVariant =
      selectedVariant || product.variants?.find((v) => v.sellable_quantity > 0) || product.variants?.[0];
    if (!targetVariant || targetVariant.sellable_quantity <= 0) {
      showToast('Sản phẩm hiện tạm hết hàng hoặc chưa có phân loại khả dụng.');
      return;
    }
    if (quantity > targetVariant.sellable_quantity) {
      showToast(`Số lượng tồn kho chỉ còn ${targetVariant.sellable_quantity} sản phẩm.`);
      return;
    }

    // Isolated direct Buy-Now: pass variant + quantity directly to /checkout without touching user's cart!
    if (onNavigateToCheckout) {
      const unitPrice = Number(targetVariant.price || product.base_price || 0);
      const directPayload = {
        cart_item_id: -1,
        variant: targetVariant.variant_id,
        product_id: product.product_id,
        product_slug: product.slug,
        product_name: product.product_name,
        product_image: product.cover_image_url || '',
        variant_name: targetVariant.variant_name,
        variant_color: targetVariant.color || null,
        variant_size: targetVariant.size || null,
        village_id: product.village,
        village_name: product.village_name || 'Làng nghề LocalCraft',
        village_slug: product.village_slug || '',
        village_district: product.village_info?.district || null,
        village_province: product.village_province || product.village_info?.province || null,
        artisan_name: product.artisan_name || product.artisan_info?.display_name || '',
        sellable_quantity: targetVariant.sellable_quantity,
        is_available: true,
        price: String(unitPrice),
        quantity,
        line_total: String(unitPrice * quantity),
      };
      try {
        sessionStorage.setItem('lc_direct_buy_now', JSON.stringify(directPayload));
        sessionStorage.removeItem('lc_checkout_item_ids');
      } catch {
        // ignore storage errors
      }
      onNavigateToCheckout();
      return;
    }

    if (!recipientName && (currentUser?.fullName || currentUser?.full_name)) {
      setRecipientName(currentUser?.fullName || currentUser?.full_name || '');
    }
    setBuyModalOpen(true);
  };

  const handleConfirmQuickOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    const targetVariantId =
      selectedVariant?.variant_id || product.variants?.[0]?.variant_id;
    if (!targetVariantId) {
      showToast('Sản phẩm chưa có phân loại khả dụng để đặt mua.');
      return;
    }
    if (!recipientName.trim() || !recipientPhone.trim() || !shippingAddress.trim()) {
      showToast('Vui lòng điền đầy đủ họ tên, số điện thoại và địa chỉ nhận hàng.');
      return;
    }
    setIsSubmittingOrder(true);
    try {
      // Isolated direct Buy-Now COD order (never omits variant_id or touches existing cart items!)
      const res = await ordersApi.createOrder({
        variant_id: targetVariantId,
        quantity,
        payment_method: 'COD',
        recipient_name: recipientName.trim(),
        recipient_phone: recipientPhone.trim(),
        shipping_address: shippingAddress.trim(),
        shipping_note: shippingNote.trim() || undefined,
      });
      if (res.success && res.data?.orders?.length) {
        const firstCode = res.data.orders[0].order_code;
        showToast(
          `Đặt mua thành công (${firstCode})! Xem chi tiết trong Hồ sơ → Đơn hàng.`
        );
        setBuyModalOpen(false);
        setShippingNote('');
        // Refresh product detail so displayed stock reflects deduction immediately
        discoveryApi
          .getProductDetail(productSlugOrId)
          .then((fresh) => {
            if (fresh.success && fresh.data) setProduct(fresh.data);
          })
          .catch(() => {});
      } else {
        showToast(res.message || 'Không thể tạo đơn hàng.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Đã có lỗi khi đặt mua tác phẩm.');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'products') {
      onNavigateToProducts?.();
    } else if (section === 'villages') {
      onNavigateToVillages?.();
    } else {
      onNavigateToExplore?.(section);
    }
  };

  const detail = product?.detail || null;
  const villageInfo = product?.village_info || null;
  const artisanInfo = product?.artisan_info || null;
  const relatedProducts = product?.related_products || [];
  const isCurrentFav = product ? favoritedIds.has(product.product_id) : false;

  const specs = detail?.specifications || [];
  const steps = detail?.crafting_steps || [];
  const careGuides = detail?.care_guides || [];
  const heritageMetrics =
    detail?.heritage_metrics && detail.heritage_metrics.length > 0
      ? detail.heritage_metrics
      : [
          { value: '300+ Năm', label: 'Lịch sử gìn giữ nghề tổ liên tục' },
          { value: '100% Thủ công', label: 'Chế tác trực tiếp tại làng nghề' },
        ];

  const ratingScore =
    product?.average_rating !== null && product?.average_rating !== undefined
      ? Number(product.average_rating).toFixed(1)
      : null;
  const reviewCount = product?.review_count || 0;

  return (
    <div className="pd-page">
      <Navbar
        isLanding={false}
        activeNav="products"
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onBackToHome={onBackToHome}
        onOpenExplore={() => onNavigateToExplore?.('explore')}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={onNavigateToProfile}
        onLogout={onLogout}
        onOpenSearch={() => onNavigateToProducts?.()}
        onNavigateSection={handleNavbarSection}
      />

      <main className="pd-main">
        {/* Top Breadcrumb Bar */}
        <div className="pd-breadcrumb-bar">
          <div className="pd-container pd-breadcrumb-inner">
            <nav className="pd-breadcrumb" aria-label="Breadcrumb">
              <button type="button" className="pd-breadcrumb-link" onClick={onBackToHome}>
                Trang chủ
              </button>
              <span className="pd-breadcrumb-sep">/</span>
              <button
                type="button"
                className="pd-breadcrumb-link"
                onClick={() => onNavigateToExplore?.('explore')}
              >
                Khám phá
              </button>
              <span className="pd-breadcrumb-sep">/</span>
              <button
                type="button"
                className="pd-breadcrumb-link"
                onClick={onNavigateToProducts}
              >
                Sản phẩm thủ công
              </button>
              <span className="pd-breadcrumb-sep">/</span>
              <span className="pd-breadcrumb-current">
                {product?.product_name || 'Đang tải tác phẩm...'}
              </span>
            </nav>

            <button type="button" className="pd-back-btn" onClick={onNavigateToProducts}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              <span>Quay lại danh sách sản phẩm</span>
            </button>
          </div>
        </div>

        {isLoading ? (
          <section className="pd-hero-section">
            <div className="pd-container">
              <div className="pd-hero-grid">
                <div className="product-skeleton-media" style={{ height: 500, borderRadius: 16 }} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div className="product-skeleton-line" style={{ width: '45%', height: 22 }} />
                  <div className="product-skeleton-line" style={{ width: '88%', height: 42 }} />
                  <div className="product-skeleton-line" style={{ width: '65%', height: 20 }} />
                  <div className="product-skeleton-line" style={{ width: '100%', height: 96 }} />
                  <div className="product-skeleton-line" style={{ width: '100%', height: 84 }} />
                </div>
              </div>
            </div>
          </section>
        ) : loadError || !product ? (
          <section className="pd-hero-section">
            <div className="pd-container">
              <div className="products-empty-state">
                <h2 className="products-empty-title">Không tìm thấy sản phẩm</h2>
                <p className="products-empty-desc">
                  {loadError || 'Tác phẩm này có thể đã được chuyển sang bộ sưu tập khác.'}
                </p>
                <button
                  type="button"
                  className="products-empty-reset-btn"
                  onClick={onNavigateToProducts}
                >
                  Quay lại danh sách sản phẩm
                </button>
              </div>
            </div>
          </section>
        ) : (
          <>
            {/* SECTION 1: Gallery + Purchase Panel */}
            <section className="pd-hero-section">
              <div className="pd-container">
                <div className="pd-hero-grid">
                  {/* Left: Gallery */}
                  <div className="pd-gallery-col">
                    <div className="pd-main-image-card">
                      <img
                        src={activeImageUrl || FALLBACK_IMG}
                        alt={product.product_name}
                        className="pd-main-img"
                        onClick={() => setLightboxOpen(true)}
                      />
                      <div className="pd-main-img-gradient" />

                      <div className="pd-gallery-badges">
                        <span className="pd-badge-unique">
                          <span className="pd-badge-dot" />
                          <span>{product.craft_badge?.label || 'Tác phẩm độc bản'}</span>
                        </span>
                        <span className="pd-badge-certified">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                            <polyline points="9 12 11 14 15 10" />
                          </svg>
                          <span>Chứng nhận di sản {product.village_name}</span>
                        </span>
                      </div>

                      <button
                        type="button"
                        className="pd-zoom-btn"
                        onClick={() => setLightboxOpen(true)}
                        title="Phóng to ảnh tác phẩm"
                        aria-label="Phóng to ảnh tác phẩm"
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="11" cy="11" r="8" />
                          <line x1="21" y1="21" x2="16.65" y2="16.65" />
                          <line x1="11" y1="8" x2="11" y2="14" />
                          <line x1="8" y1="11" x2="14" y2="11" />
                        </svg>
                      </button>
                    </div>

                    {galleryImages.length > 1 && (
                      <div className="pd-thumb-grid">
                        {galleryImages.map((img, idx) => (
                          <button
                            key={`${img.url}-${idx}`}
                            type="button"
                            className={`pd-thumb-btn ${activeImageUrl === img.url ? 'active' : ''}`}
                            onClick={() => setActiveImageUrl(img.url)}
                            aria-label={`Xem góc ảnh ${idx + 1}`}
                          >
                            <img src={img.url} alt={img.alt} />
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="pd-craft-banner-mini">
                      <div className="pd-craft-mini-icon">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
                        </svg>
                      </div>
                      <div>
                        <div className="pd-craft-mini-title">
                          100% Chế tác thủ công bởi nghệ nhân
                        </div>
                        <div className="pd-craft-mini-desc">
                          {detail?.artisan_craft_note ||
                            'Mỗi tác phẩm đều mang dấu ấn bàn tay thủ công và sắc thái hoàn toàn độc nhất vô nhị.'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right: Purchase Info */}
                  <div className="pd-info-col">
                    <div className="pd-meta-top">
                      <span className="pd-craft-pill">
                        {detail?.craft_subtitle || product.category_name}
                      </span>
                      <span className="pd-heritage-code">
                        MÃ DI SẢN: {detail?.heritage_code || `LC-${product.product_id}`}
                      </span>
                    </div>

                    <h1 className="pd-title">{product.product_name}</h1>

                    <div className="pd-attribution">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="#984628">
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                      <span>Chế tác bởi</span>
                      {artisanInfo ? (
                        <button
                          type="button"
                          className="pd-attribution-link"
                          onClick={() => {
                            const el = document.getElementById('pd-artisan-section');
                            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }}
                        >
                          {artisanInfo.display_name}
                        </button>
                      ) : (
                        <strong>Nghệ nhân {product.village_name}</strong>
                      )}
                      <span>·</span>
                      <button
                        type="button"
                        className="pd-attribution-link"
                        onClick={() =>
                          onSelectVillage?.(villageInfo?.slug || product.village_slug || product.village)
                        }
                      >
                        {product.village_name}
                      </button>
                      {villageInfo?.district && <span>, {villageInfo.district}</span>}
                      {product.village_province && <span>, {product.village_province}</span>}
                    </div>

                    <div className="pd-rating-block">
                      <div className="pd-rating-row">
                        {ratingScore ? (
                          <>
                            <div className="pd-stars" aria-label={`Đánh giá ${ratingScore} trên 5 sao`}>
                              {Array.from({ length: 5 }).map((_, i) => (
                                <svg
                                  key={i}
                                  width="15"
                                  height="15"
                                  viewBox="0 0 24 24"
                                  fill={i < Math.round(Number(ratingScore)) ? 'currentColor' : 'none'}
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                >
                                  <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                                </svg>
                              ))}
                            </div>
                            <span className="pd-rating-score">{ratingScore}</span>
                            <span className="pd-rating-sep">•</span>
                            <a
                              href="#lc-reviews-section"
                              className="pd-rating-count"
                              style={{ textDecoration: 'none', color: 'inherit' }}
                            >
                              {reviewCount} đánh giá đã xác thực
                            </a>
                          </>
                        ) : (
                          <span className="pd-rating-count">Chưa có đánh giá</span>
                        )}
                      </div>

                      <span className="pd-verified-pill">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        <span>Đã chứng thực xuất xứ</span>
                      </span>
                    </div>

                    {/* Price & Stock Box */}
                    <div className="pd-price-card">
                      <div>
                        <div className="pd-price-main">
                          <span className="pd-price-now">{formatVND(displayPrice)}</span>
                          {detail?.compare_at_price &&
                            Number(detail.compare_at_price) > Number(displayPrice) && (
                              <span className="pd-price-compare">
                                {formatVND(detail.compare_at_price)}
                              </span>
                            )}
                        </div>
                        <div className="pd-price-note">
                          {detail?.gift_packaging_note ||
                            'Đã bao gồm hộp quà giấy dó cao cấp & thẻ chứng nhận'}
                        </div>
                      </div>

                      <div className={`pd-stock-pill ${variantStock > 10 ? 'plenty' : ''}`}>
                        <span className="pd-stock-dot" />
                        <span>
                          {variantStock <= 0
                            ? 'Tạm hết tác phẩm tại xưởng'
                            : variantStock <= 10
                            ? `Chỉ còn ${variantStock} tác phẩm độc bản tại xưởng`
                            : `Còn ${variantStock} sản phẩm sẵn sàng giao`}
                        </span>
                      </div>
                    </div>

                    <p className="pd-description">{product.description}</p>

                    {/* Dynamic Variants Selector */}
                    {product.variants && product.variants.length > 0 && (
                      <div className="pd-variant-section">
                        <div className="pd-variant-header">
                          <span className="pd-variant-label">
                            {detail?.variant_option_label || 'Phiên bản & Kích thước:'}
                          </span>
                          {selectedVariant && (
                            <span className="pd-variant-selected-text">
                              {selectedVariant.variant_name}
                              {selectedVariant.size ? ` (${selectedVariant.size})` : ''}
                            </span>
                          )}
                        </div>

                        <div className="pd-variant-grid">
                          {product.variants.map((variant) => {
                            const isActive = selectedVariant?.variant_id === variant.variant_id;
                            return (
                              <button
                                key={variant.variant_id}
                                type="button"
                                className={`pd-variant-btn ${isActive ? 'active' : ''}`}
                                disabled={variant.sellable_quantity <= 0}
                                onClick={() => {
                                  setSelectedVariantId(variant.variant_id);
                                  setQuantity(1);
                                }}
                              >
                                <span className="pd-variant-name">{variant.variant_name}</span>
                                <span className="pd-variant-size">
                                  {variant.size || formatVND(variant.price)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Quantity + Favorite + Shipping Note */}
                    <div className="pd-qty-bar">
                      <div className="pd-qty-stepper">
                        <button
                          type="button"
                          className="pd-qty-btn"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          aria-label="Giảm số lượng"
                        >
                          −
                        </button>
                        <span className="pd-qty-val">{quantity}</span>
                        <button
                          type="button"
                          className="pd-qty-btn"
                          disabled={variantStock <= 0 || quantity >= variantStock}
                          onClick={() =>
                            setQuantity((q) =>
                              variantStock > 0 ? Math.min(variantStock, q + 1) : q
                            )
                          }
                          aria-label="Tăng số lượng"
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        className={`pd-fav-square-btn ${isCurrentFav ? 'active' : ''}`}
                        onClick={() => handleToggleFavorite(product.product_id)}
                        title={isCurrentFav ? 'Bỏ yêu thích' : 'Lưu vào yêu thích'}
                        aria-label={isCurrentFav ? 'Bỏ yêu thích' : 'Lưu vào yêu thích'}
                      >
                        <svg
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill={isCurrentFav ? 'currentColor' : 'none'}
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                      </button>

                      <span className="pd-shipping-note">
                        Đóng gói chống sốc chuẩn làng nghề · Phí vận chuyển 30.000₫ / làng nghề
                      </span>
                    </div>

                    {/* Primary & Secondary Action Buttons */}
                    <div className="pd-cta-row">
                      <button
                        type="button"
                        className="pd-btn-add-cart"
                        disabled={isAddingToCart || variantStock <= 0}
                        onClick={handleAddToCart}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                          <path d="M3 6h18" />
                          <path d="M16 10a4 4 0 0 1-8 0" />
                        </svg>
                        <span>{isAddingToCart ? 'Đang thêm...' : 'Thêm vào giỏ'}</span>
                      </button>

                      <button
                        type="button"
                        className="pd-btn-buy-now"
                        disabled={variantStock <= 0}
                        onClick={handleOpenBuyNow}
                      >
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                          <polyline points="9 12 11 14 15 10" />
                        </svg>
                        <span>Đặt mua tác phẩm ngay</span>
                      </button>
                    </div>

                    {/* 3 Service Assurances */}
                    <div className="pd-assurance-grid">
                      <div className="pd-assurance-card">
                        <span className="pd-assurance-icon">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect x="1" y="3" width="15" height="13" rx="1" />
                            <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                            <circle cx="5.5" cy="18.5" r="2.5" />
                            <circle cx="18.5" cy="18.5" r="2.5" />
                          </svg>
                        </span>
                        <div>
                          <div className="pd-assurance-title">Vận chuyển an toàn</div>
                          <div className="pd-assurance-desc">Đóng gói bọc đệm 5 lớp chuyên dụng</div>
                        </div>
                      </div>

                      <div className="pd-assurance-card">
                        <span className="pd-assurance-icon">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <polyline points="23 4 23 10 17 10" />
                            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                          </svg>
                        </span>
                        <div>
                          <div className="pd-assurance-title">Chính sách hoàn tiền</div>
                          <div className="pd-assurance-desc">
                            {product.refund_policy?.summary ||
                              'Hoàn tiền minh bạch theo chính sách sản phẩm khi hủy đơn hợp lệ'}
                          </div>
                        </div>
                      </div>

                      <div className="pd-assurance-card">
                        <span className="pd-assurance-icon">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle cx="12" cy="8" r="6" />
                            <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
                          </svg>
                        </span>
                        <div>
                          <div className="pd-assurance-title">Chứng thư di sản</div>
                          <div className="pd-assurance-desc">Có chữ ký &amp; mộc son nghệ nhân</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION 2: Craftsmanship Specs, Process & Care Tabs */}
            <section className="pd-specs-section">
              <div className="pd-container">
                <div className="pd-section-header">
                  <div>
                    <div className="pd-section-eyebrow">QUY CHUẨN CHẾ TÁC &amp; BẢO QUẢN</div>
                    <h2 className="pd-section-title">Kỹ thuật tạo tác &amp; Thông số cổ truyền</h2>
                  </div>

                  <div className="pd-tabs-bar" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'specs'}
                      className={`pd-tab-btn ${activeTab === 'specs' ? 'active' : ''}`}
                      onClick={() => setActiveTab('specs')}
                    >
                      {detail?.specs_tab_label || 'Thông số tác phẩm'}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'process'}
                      className={`pd-tab-btn ${activeTab === 'process' ? 'active' : ''}`}
                      onClick={() => setActiveTab('process')}
                    >
                      {detail?.process_tab_label || 'Quy trình chế tác'}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'care'}
                      className={`pd-tab-btn ${activeTab === 'care' ? 'active' : ''}`}
                      onClick={() => setActiveTab('care')}
                    >
                      {detail?.care_tab_label || 'Gìn giữ & Bảo quản'}
                    </button>
                  </div>
                </div>

                {activeTab === 'specs' && (
                  <div className="pd-specs-grid">
                    {specs.length > 0 ? (
                      specs.map((spec, idx) => (
                        <div key={idx} className="pd-spec-card">
                          <div className="pd-spec-label-row">
                            {renderSpecIcon(spec.icon)}
                            <span>{spec.label}</span>
                          </div>
                          <div className="pd-spec-title">{spec.title}</div>
                          <p className="pd-spec-detail">{spec.detail}</p>
                        </div>
                      ))
                    ) : (
                      <div className="pd-spec-card">
                        <div className="pd-spec-label-row">
                          {renderSpecIcon('origin')}
                          <span>XUẤT XỨ &amp; DI SẢN</span>
                        </div>
                        <div className="pd-spec-title">
                          {product.village_name}, {product.village_province}
                        </div>
                        <p className="pd-spec-detail">{product.description}</p>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'process' && (
                  <div className="pd-process-grid">
                    {steps.length > 0 ? (
                      steps.map((item, idx) => (
                        <div key={idx} className="pd-process-card">
                          <div className="pd-process-head">
                            <span className="pd-process-step-pill">CÔNG ĐOẠN {item.step}</span>
                            {item.duration && (
                              <span className="pd-process-duration">{item.duration}</span>
                            )}
                          </div>
                          <div className="pd-spec-title">{item.title}</div>
                          <p className="pd-spec-detail">{item.description}</p>
                        </div>
                      ))
                    ) : (
                      <div className="pd-process-card">
                        <div className="pd-spec-title">Đang cập nhật quy trình chế tác</div>
                        <p className="pd-spec-detail">
                          Tác phẩm được chế tác thủ công trực tiếp tại {product.village_name}. Thông tin chi tiết từng công đoạn sẽ sớm được nghệ nhân bổ sung.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'care' && (
                  <div className="pd-process-grid">
                    {careGuides.length > 0 ? (
                      careGuides.map((guide, idx) => (
                        <div key={idx} className="pd-process-card">
                          <div className="pd-spec-label-row">
                            {renderSpecIcon('care')}
                            <span>LƯU Ý BẢO QUẢN {idx + 1}</span>
                          </div>
                          <div className="pd-spec-title">{guide.title}</div>
                          <p className="pd-spec-detail">{guide.description}</p>
                          {guide.do_note && <div className="pd-care-note">✦ {guide.do_note}</div>}
                        </div>
                      ))
                    ) : (
                      <div className="pd-process-card">
                        <div className="pd-spec-title">Hướng dẫn bảo quản cơ bản</div>
                        <p className="pd-spec-detail">
                          Bảo quản tác phẩm nơi khô ráo, tránh va đập mạnh và lau nhẹ bằng khăn mềm khô để giữ nguyên sắc màu tự nhiên của thủ công mỹ nghệ.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* SECTION 3: Village Heritage Story Split Card */}
            {villageInfo && (
              <section className="pd-heritage-section">
                <div className="pd-container">
                  <div className="pd-heritage-card">
                    <div className="pd-heritage-copy">
                      <div className="pd-heritage-eyebrow">
                        <span className="pd-heritage-dot" />
                        <span>CÁI NÔI DI SẢN NGÀN NĂM</span>
                      </div>
                      <h2 className="pd-heritage-title">
                        {villageInfo.village_name}
                        {villageInfo.about_headline ? ` — ${villageInfo.about_headline}` : ''}
                      </h2>
                      <p className="pd-heritage-desc">{villageInfo.description}</p>

                      <div className="pd-heritage-metrics">
                        {heritageMetrics.slice(0, 2).map((m, idx) => (
                          <div key={idx} className="pd-heritage-metric-card">
                            <div className="pd-heritage-metric-val">{m.value}</div>
                            <div className="pd-heritage-metric-label">{m.label}</div>
                          </div>
                        ))}
                      </div>

                      <button
                        type="button"
                        className="pd-heritage-cta"
                        onClick={() => onSelectVillage?.(villageInfo.slug || villageInfo.village_id)}
                      >
                        <span>Khám phá {villageInfo.village_name}</span>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </button>
                    </div>

                    <div className="pd-heritage-media">
                      <img
                        src={villageInfo.cover_image_url || FALLBACK_IMG}
                        alt={villageInfo.village_name}
                        className="pd-heritage-img"
                      />
                      <div className="pd-heritage-media-overlay" />
                      <div className="pd-heritage-location-pill">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="#984628">
                          <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" />
                        </svg>
                        <span>
                          Vùng di sản{' '}
                          {[villageInfo.district, villageInfo.province].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* SECTION 4: The Artisan Behind the Work */}
            {artisanInfo && (
              <section id="pd-artisan-section" className="pd-artisan-section">
                <div className="pd-container">
                  <div className="pd-artisan-card">
                    <div className="pd-artisan-avatar-wrap">
                      <img
                        src={artisanInfo.avatar_url || FALLBACK_AVATAR}
                        alt={artisanInfo.display_name}
                        className="pd-artisan-avatar"
                      />
                      <span className="pd-artisan-badge">
                        <span className="pd-artisan-badge-dot" />
                        <span>Nghệ nhân Ưu tú</span>
                      </span>
                    </div>

                    <div className="pd-artisan-copy">
                      <div className="pd-section-eyebrow">NGƯỜI NGHỆ NHÂN SAU TÁC PHẨM</div>
                      <h2 className="pd-artisan-name">{artisanInfo.display_name}</h2>
                      <div className="pd-artisan-subtitle">
                        {artisanInfo.experience_years}+ năm gìn giữ tinh hoa tại{' '}
                        {artisanInfo.village_name || product.village_name}
                      </div>
                      <p className="pd-artisan-bio">{artisanInfo.bio}</p>

                      <div className="pd-artisan-actions">
                        <button
                          type="button"
                          className="pd-artisan-btn"
                          onClick={() => setArtisanModalOpen(true)}
                        >
                          <span>Xem hồ sơ nghệ nhân</span>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                            <line x1="7" y1="17" x2="17" y2="7" />
                            <polyline points="7 7 17 7 17 17" />
                          </svg>
                        </button>

                        <span className="pd-artisan-works-note">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#984628" strokeWidth="2.2">
                            <circle cx="12" cy="8" r="6" />
                            <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
                          </svg>
                          <span>
                            {artisanInfo.product_count ?? 0} tác phẩm tuyển chọn &amp;{' '}
                            {artisanInfo.workshop_count ?? 0} workshop truyền nghề trên LocalCraft
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* SECTION 4.5: Verified Customer Reviews */}
            <ReviewListSection
              productId={product.product_id}
              averageRating={product.average_rating}
              reviewCount={product.review_count}
              title="Đánh giá tác phẩm từ khách hàng"
              emptyHint="Chưa có đánh giá nào cho tác phẩm này. Sau khi nhận hàng thành công, bạn có thể viết đánh giá ngay tại Hồ sơ → Đơn hàng."
            />

            {/* SECTION 5: Related Products */}
            {relatedProducts.length > 0 && (
              <section className="pd-related-section">
                <div className="pd-container">
                  <div className="pd-section-header">
                    <div>
                      <div className="pd-section-eyebrow">BỘ SƯU TẬP LIÊN QUAN</div>
                      <h2 className="pd-section-title">Có thể bạn cũng thích</h2>
                    </div>

                    <button
                      type="button"
                      className="pd-related-link"
                      onClick={onNavigateToProducts}
                    >
                      <span>Xem tất cả sản phẩm thủ công</span>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                    </button>
                  </div>

                  <div className="pd-related-grid">
                    {relatedProducts.map((rel) => {
                      const relFav = favoritedIds.has(rel.product_id);
                      const relImg =
                        rel.cover_image_url || rel.images?.[0]?.image_url || FALLBACK_IMG;
                      return (
                        <article key={rel.product_id} className="pd-related-card">
                          <div
                            className="pd-related-media"
                            onClick={() => onSelectProduct?.(rel.slug || rel.product_id)}
                          >
                            <img src={relImg} alt={rel.product_name} loading="lazy" />
                            <button
                              type="button"
                              className={`product-card-fav-btn ${relFav ? 'active' : ''}`}
                              onClick={(e) => handleToggleFavorite(rel.product_id, e)}
                              aria-label="Lưu vào yêu thích"
                            >
                              <svg
                                width="15"
                                height="15"
                                viewBox="0 0 24 24"
                                fill={relFav ? 'currentColor' : 'none'}
                                stroke="currentColor"
                                strokeWidth="2.1"
                              >
                                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                              </svg>
                            </button>
                            <span className="pd-related-village-pill">{rel.village_name}</span>
                          </div>

                          <div className="pd-related-body">
                            <span className="pd-related-cat">{rel.category_name}</span>
                            <h3
                              className="pd-related-title"
                              onClick={() => onSelectProduct?.(rel.slug || rel.product_id)}
                            >
                              {rel.product_name}
                            </h3>
                            <p className="pd-related-desc">{rel.description}</p>

                            <div className="pd-related-footer">
                              <span className="pd-related-price">{formatVND(rel.base_price)}</span>
                              <button
                                type="button"
                                className="pd-related-btn"
                                onClick={() => onSelectProduct?.(rel.slug || rel.product_id)}
                              >
                                Xem chi tiết
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </main>

      <Footer
        onBackToHome={onBackToHome}
        onNavigateSection={(sec) => {
          if (sec === 'products') {
            onNavigateToProducts?.();
          } else if (sec === 'villages') {
            onNavigateToVillages?.();
          } else {
            onNavigateToExplore?.(sec);
          }
        }}
      />

      <FloatingActionBubbles />

      {/* Image Zoom Lightbox Modal */}
      <Modal
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        title={product?.product_name || 'Xem ảnh tác phẩm'}
        maxWidth="920px"
      >
        <img
          src={activeImageUrl || FALLBACK_IMG}
          alt={product?.product_name || 'Ảnh tác phẩm'}
          className="pd-lightbox-img"
        />
      </Modal>

      {/* Artisan Profile Modal */}
      <Modal
        isOpen={artisanModalOpen}
        onClose={() => setArtisanModalOpen(false)}
        title={artisanInfo?.display_name || 'Hồ sơ nghệ nhân'}
        maxWidth="620px"
      >
        {artisanInfo && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <img
                src={artisanInfo.avatar_url || FALLBACK_AVATAR}
                alt={artisanInfo.display_name}
                style={{ width: 84, height: 84, borderRadius: '50%', objectFit: 'cover' }}
              />
              <div>
                <div style={{ fontWeight: 700, fontSize: 18, color: 'var(--color-forest)' }}>
                  {artisanInfo.display_name}
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--color-clay)', fontWeight: 600 }}>
                  {artisanInfo.experience_years}+ năm kinh nghiệm · {artisanInfo.village_name}
                </div>
              </div>
            </div>
            <p style={{ margin: 0, lineHeight: 1.65, color: 'var(--color-text-dark)' }}>
              {artisanInfo.bio}
            </p>
            {villageInfo && (
              <button
                type="button"
                className="pd-heritage-cta"
                onClick={() => {
                  setArtisanModalOpen(false);
                  onSelectVillage?.(villageInfo.slug || villageInfo.village_id);
                }}
              >
                Khám phá {villageInfo.village_name} →
              </button>
            )}
          </div>
        )}
      </Modal>

      {/* Quick Order Checkout Modal */}
      <Modal
        isOpen={buyModalOpen}
        onClose={() => setBuyModalOpen(false)}
        title="Đặt mua tác phẩm thủ công"
        maxWidth="560px"
      >
        {product && (
          <form className="pd-order-form" onSubmit={handleConfirmQuickOrder}>
            <div className="pd-order-summary">
              <div>
                <div style={{ fontWeight: 700, color: 'var(--color-forest)', fontSize: 14.5 }}>
                  {product.product_name}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', marginTop: 2 }}>
                  {selectedVariant ? selectedVariant.variant_name : 'Tiêu chuẩn'} × {quantity} (+ 30.000₫ phí vận chuyển)
                </div>
              </div>
              <div style={{ fontWeight: 700, fontSize: 18, color: 'var(--color-clay)' }}>
                {formatVND(Number(displayPrice) * quantity + 30000)}
              </div>
            </div>

            <div className="pd-form-field">
              <label htmlFor="pd-rec-name">Họ và tên người nhận *</label>
              <input
                id="pd-rec-name"
                type="text"
                required
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="Nguyễn Văn A"
              />
            </div>

            <div className="pd-form-field">
              <label htmlFor="pd-rec-phone">Số điện thoại *</label>
              <input
                id="pd-rec-phone"
                type="tel"
                required
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder="0912 345 678"
              />
            </div>

            <div className="pd-form-field">
              <label htmlFor="pd-rec-addr">Địa chỉ giao hàng *</label>
              <input
                id="pd-rec-addr"
                type="text"
                required
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố"
              />
            </div>

            <div className="pd-form-field">
              <label htmlFor="pd-rec-note">Ghi chú đóng gói quà tặng (tùy chọn)</label>
              <textarea
                id="pd-rec-note"
                rows={2}
                value={shippingNote}
                onChange={(e) => setShippingNote(e.target.value)}
                placeholder="Ví dụ: Viết thiệp tặng, giao giờ hành chính..."
              />
            </div>

            <button
              type="submit"
              className="pd-btn-buy-now"
              disabled={isSubmittingOrder}
              style={{ width: '100%' }}
            >
              {isSubmittingOrder ? 'Đang tạo đơn hàng...' : 'Xác nhận đặt mua ngay'}
            </button>
          </form>
        )}
      </Modal>

      {toastMsg && <div className="pd-toast">{toastMsg}</div>}
    </div>
  );
};

export default ProductDetailPage;
