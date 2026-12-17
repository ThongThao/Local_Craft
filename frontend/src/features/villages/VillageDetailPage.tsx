import React, { useState, useEffect, useCallback } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import Modal from '@/components/ui/Modal';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import {
  discoveryApi,
  recommendationsApi,
  ordersApi,
  bookingsApi,
  getAccessToken,
  VillageDetailDto,
  ArtisanDto,
  ProductDto,
  WorkshopDto,
  CraftStoryDto,
} from '@/services/api';

interface VillageDetailPageProps {
  villageSlugOrId: string | number;
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onSelectProduct?: (slugOrId: string | number) => void;
  onSelectWorkshop?: (slugOrId: string | number) => void;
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
  } | null;
}

const FALLBACK_IMG =
  'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1200&q=80';

const formatVND = (amount: string | number): string => {
  const num = Number(amount);
  if (Number.isNaN(num)) return '0đ';
  return `${Math.round(num).toLocaleString('vi-VN')}đ`;
};

const formatDurationHours = (minutes: number): string => {
  const hrs = minutes / 60;
  return Number.isInteger(hrs) ? `${hrs} giờ` : `${hrs.toFixed(1)} giờ`;
};

const formatSessionDateTime = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const VillageDetailPage: React.FC<VillageDetailPageProps> = ({
  villageSlugOrId,
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onSelectProduct,
  onSelectWorkshop,
  onNavigateToLogin,
  onNavigateToProfile,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [village, setVillage] = useState<VillageDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isFavorited, setIsFavorited] = useState<boolean>(false);

  // Interactive Modals
  const [activeStory, setActiveStory] = useState<CraftStoryDto | null>(null);
  const [activeArtisan, setActiveArtisan] = useState<ArtisanDto | null>(null);

  const [activeProduct, setActiveProduct] = useState<ProductDto | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [productQty, setProductQty] = useState<number>(1);
  const [isLoadingProductDetail, setIsLoadingProductDetail] = useState<boolean>(false);
  const [isAddingToCart, setIsAddingToCart] = useState<boolean>(false);

  const [activeWorkshop, setActiveWorkshop] = useState<WorkshopDto | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [participantCount, setParticipantCount] = useState<number>(1);
  const [specialRequest, setSpecialRequest] = useState<string>('');
  const [isLoadingWorkshopDetail, setIsLoadingWorkshopDetail] = useState<boolean>(false);
  const [isSubmittingBooking, setIsSubmittingBooking] = useState<boolean>(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  }, []);

  const fetchVillageDetail = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await discoveryApi.getVillageDetail(villageSlugOrId);
      if (res.success && res.data) {
        setVillage(res.data);
      } else {
        setLoadError(res.message || 'Không tìm thấy thông tin làng nghề.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Không thể tải thông tin chi tiết làng nghề.');
    } finally {
      setIsLoading(false);
    }
  }, [villageSlugOrId]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    fetchVillageDetail();
  }, [fetchVillageDetail]);

  // Check if current village is in user favorites
  useEffect(() => {
    if (!village) return;
    const token = getAccessToken();
    if (!isLoggedIn && !token) {
      setIsFavorited(false);
      return;
    }
    recommendationsApi.trackInteraction({
      target_type: 'VILLAGE',
      target_id: village.village_id,
      action_type: 'VIEW',
    });
    recommendationsApi
      .getFavorites('VILLAGE')
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          setIsFavorited(res.data.some((f) => f.target_id === village.village_id));
        }
      })
      .catch(() => {});
  }, [village, isLoggedIn]);

  // Toggle favorite
  const handleToggleFavorite = async () => {
    if (!village) return;
    if (!isLoggedIn && !getAccessToken()) {
      showToast('Vui lòng đăng nhập để lưu làng nghề vào danh sách yêu thích.');
      onNavigateToLogin?.();
      return;
    }

    try {
      const res = await recommendationsApi.toggleFavorite('VILLAGE', village.village_id);
      if (res.success && res.data) {
        setIsFavorited(res.data.is_favorite);
        showToast(
          res.data.is_favorite
            ? `Đã lưu "${village.village_name}" vào danh sách yêu thích!`
            : `Đã bỏ lưu "${village.village_name}".`
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể cập nhật danh sách yêu thích.');
    }
  };

  // Share village link
  const handleShare = async () => {
    if (!village) return;
    const shareUrl = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${village.village_name} | LocalCraft`,
          text: village.tagline || village.description,
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      showToast('Đã sao chép liên kết làng nghề vào bộ nhớ tạm!');
    } catch {
      showToast('Liên kết làng nghề đã sẵn sàng để chia sẻ.');
    }
  };

  // Open Product Detail Modal
  const handleOpenProductModal = async (product: ProductDto) => {
    setActiveProduct(product);
    setSelectedVariantId(null);
    setProductQty(1);
    setIsLoadingProductDetail(true);
    try {
      const res = await discoveryApi.getProductDetail(product.product_id);
      if (res.success && res.data) {
        setActiveProduct(res.data);
        if (res.data.variants && res.data.variants.length > 0) {
          setSelectedVariantId(res.data.variants[0].variant_id);
        }
      }
    } catch {
      // keep preview
    } finally {
      setIsLoadingProductDetail(false);
    }
  };

  const handleAddToCart = async () => {
    if (!activeProduct) return;
    if (!isLoggedIn && !getAccessToken()) {
      showToast('Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.');
      setActiveProduct(null);
      onNavigateToLogin?.();
      return;
    }

    setIsAddingToCart(true);
    try {
      const res = await ordersApi.addToCart({
        variant_id: selectedVariantId || undefined,
        product_id: activeProduct.product_id,
        quantity: productQty,
      });
      if (res.success) {
        window.dispatchEvent(new CustomEvent('lc:cart-updated'));
        showToast(`Đã thêm "${activeProduct.product_name}" vào giỏ hàng!`);
        setActiveProduct(null);
      } else {
        showToast(res.message || 'Không thể thêm sản phẩm vào giỏ hàng.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể thêm sản phẩm vào giỏ hàng.');
    } finally {
      setIsAddingToCart(false);
    }
  };

  // Open Workshop Booking Modal
  const handleOpenWorkshopModal = async (workshop: WorkshopDto) => {
    if (onSelectWorkshop) {
      onSelectWorkshop(workshop.slug || workshop.workshop_id);
      return;
    }
    setActiveWorkshop(workshop);
    setSelectedSessionId(null);
    setParticipantCount(workshop.min_participants || 1);
    setSpecialRequest('');
    setIsLoadingWorkshopDetail(true);
    try {
      const res = await discoveryApi.getWorkshopDetail(workshop.workshop_id);
      if (res.success && res.data) {
        setActiveWorkshop(res.data);
        const openSession = res.data.sessions?.find((s) => s.status === 'OPEN' && s.remaining_seats > 0);
        if (openSession) {
          setSelectedSessionId(openSession.session_id);
        }
      }
    } catch {
      // keep preview
    } finally {
      setIsLoadingWorkshopDetail(false);
    }
  };

  const handleBookWorkshop = async () => {
    if (!activeWorkshop) return;
    if (!isLoggedIn && !getAccessToken()) {
      showToast('Vui lòng đăng nhập để đặt lịch trải nghiệm workshop.');
      setActiveWorkshop(null);
      onNavigateToLogin?.();
      return;
    }

    setIsSubmittingBooking(true);
    try {
      const res = await bookingsApi.createBooking({
        workshop_id: activeWorkshop.workshop_id,
        session_id: selectedSessionId || undefined,
        participant_count: participantCount,
        special_request: specialRequest.trim() || undefined,
      });
      if (res.success) {
        showToast(`Đặt chỗ thành công cho "${activeWorkshop.workshop_name}"!`);
        setActiveWorkshop(null);
      } else {
        showToast(res.message || 'Không thể đặt lịch workshop.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể đặt lịch workshop.');
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'villages') {
      onNavigateToVillages?.();
      return;
    }
    onNavigateToExplore?.(section);
  };

  const handleFooterSection = (section: FooterSectionKey) => {
    if (section === 'villages') {
      onNavigateToVillages?.();
      return;
    }
    onNavigateToExplore?.(section);
  };

  const primaryStory = village?.stories?.[0] || null;
  const storyParagraphs = (primaryStory?.content || village?.description || '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const hasCoords = Boolean(village?.latitude && village?.longitude);
  const mapsQuery = hasCoords
    ? `${village?.latitude},${village?.longitude}`
    : encodeURIComponent(village?.address || `${village?.village_name || ''}, ${village?.province || ''}`);
  const mapsEmbedUrl = `https://www.google.com/maps?q=${mapsQuery}&z=15&output=embed`;
  const mapsDirectionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${mapsQuery}`;

  return (
    <div className="vdetail-page">
      {toastMsg && (
        <div className="toast-container">
          <span>🌿</span>
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Synchronized Shared Header */}
      <Navbar
        isLanding={false}
        activeNav="villages"
        onBackToHome={onBackToHome}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={onNavigateToProfile}
        onLogout={onLogout}
        onOpenExplore={() => onNavigateToExplore?.('explore')}
        onNavigateSection={handleNavbarSection}
        onOpenSearch={() => onNavigateToExplore?.('explore')}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />

      <main className="vdetail-main">
        {/* ================================================================
            1. BREADCRUMB SUB-BAR
           ================================================================ */}
        <div className="vdetail-breadcrumb-bar">
          <div className="vdetail-container vdetail-breadcrumb-inner">
            <nav className="vdetail-breadcrumb-list" aria-label="Breadcrumb">
              <button type="button" className="vdetail-breadcrumb-btn" onClick={onBackToHome}>
                Trang chủ
              </button>
              <span className="vdetail-breadcrumb-slash">/</span>
              <button
                type="button"
                className="vdetail-breadcrumb-btn"
                onClick={() => onNavigateToExplore?.('explore')}
              >
                Khám phá
              </button>
              <span className="vdetail-breadcrumb-slash">/</span>
              <button type="button" className="vdetail-breadcrumb-btn" onClick={onNavigateToVillages}>
                Làng nghề
              </button>
              <span className="vdetail-breadcrumb-slash">/</span>
              <span className="vdetail-breadcrumb-current">
                {village ? `${village.village_name} (${village.province})` : 'Đang tải...'}
              </span>
            </nav>

            <button
              type="button"
              className="vdetail-back-link"
              onClick={() => onNavigateToExplore?.('explore')}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              <span>Quay lại trang Khám phá</span>
            </button>
          </div>
        </div>

        {/* Loading & Error States */}
        {isLoading ? (
          <div className="vdetail-container" style={{ paddingTop: 28, paddingBottom: 60 }}>
            <div className="explore-skeleton-block" style={{ height: 520, borderRadius: 18, marginBottom: 32 }} />
            <div className="explore-grid-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="explore-skeleton-block" style={{ height: 180, borderRadius: 14 }} />
              ))}
            </div>
          </div>
        ) : loadError || !village ? (
          <div className="vdetail-container" style={{ paddingTop: 48, paddingBottom: 72 }}>
            <div className="explore-empty-box">
              <h2 className="explore-empty-title">Không tìm thấy thông tin làng nghề</h2>
              <p className="explore-empty-desc">
                {loadError || 'Làng nghề bạn tìm kiếm hiện không khả dụng hoặc đã thay đổi đường dẫn.'}
              </p>
              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button type="button" className="explore-btn-soft" onClick={fetchVillageDetail}>
                  Thử lại
                </button>
                <button type="button" className="explore-btn-primary" onClick={onNavigateToVillages}>
                  Về danh sách làng nghề
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* ================================================================
                2. CINEMATIC HERO BANNER
               ================================================================ */}
            <section className="vdetail-hero-wrap">
              <div className="vdetail-container">
                <div className="vdetail-hero-card">
                  <img
                    src={village.cover_image_url || FALLBACK_IMG}
                    alt={village.village_name}
                    className="vdetail-hero-bg"
                  />
                  <div className="vdetail-hero-overlay-bottom" />
                  <div className="vdetail-hero-overlay-left" />

                  <div className="vdetail-hero-content">
                    <div className="vdetail-hero-badges">
                      <span className="vdetail-hero-pill cream">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                        <span>
                          {[village.district, village.province].filter(Boolean).join(' · ')}
                        </span>
                      </span>

                      <span className="vdetail-hero-pill coral">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                        <span>{village.heritage_badge || 'Làng nghề di sản xác thực'}</span>
                      </span>
                    </div>

                    <h1 className="vdetail-hero-title">{village.village_name}</h1>
                    <p className="vdetail-hero-tagline">
                      {village.tagline || `“${village.description}”`}
                    </p>

                    <div className="vdetail-hero-actions-row">
                      <div className="vdetail-hero-btn-group">
                        <button
                          type="button"
                          className={`vdetail-btn-fav ${isFavorited ? 'is-saved' : ''}`}
                          onClick={handleToggleFavorite}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill={isFavorited ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                          </svg>
                          <span>
                            {isFavorited ? 'Đã lưu làng nghề' : 'Lưu làng nghề (Yêu thích)'}
                          </span>
                        </button>

                        <button type="button" className="vdetail-btn-share" onClick={handleShare}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <circle cx="18" cy="5" r="3" />
                            <circle cx="6" cy="12" r="3" />
                            <circle cx="18" cy="19" r="3" />
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                          </svg>
                          <span>Chia sẻ</span>
                        </button>
                      </div>

                      {village.best_visit_time && (
                        <div className="vdetail-visit-time-box">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <circle cx="12" cy="12" r="10" />
                            <polyline points="12 6 12 12 16 14" />
                          </svg>
                          <span>
                            Thời điểm lý tưởng: <strong>{village.best_visit_time}</strong>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ================================================================
                3. VỀ LÀNG NGHỀ & 3 HIGHLIGHT CARDS
               ================================================================ */}
            <section className="vdetail-section">
              <div className="vdetail-container vdetail-about-grid">
                <div>
                  <div className="vdetail-eyebrow">
                    <span className="vdetail-eyebrow-dot" />
                    <span>VỀ LÀNG NGHỀ</span>
                  </div>
                  <h2 className="vdetail-heading">
                    {village.about_headline || `Tinh hoa di sản ${village.village_name}`}
                  </h2>
                  <p className="vdetail-lead">{village.description}</p>

                  <div className="vdetail-about-trust">
                    <span className="vdetail-about-trust-item">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <polyline points="9 12 11 14 15 10" />
                      </svg>
                      <span>Di sản văn hóa {village.province}</span>
                    </span>
                    <span className="vdetail-about-divider" />
                    <span className="vdetail-about-trust-item">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z" />
                        <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
                      </svg>
                      <span>100% Thủ công nguyên bản</span>
                    </span>
                  </div>
                </div>

                <div className="vdetail-highlights-grid">
                  {/* Card 1: Nghề truyền thống */}
                  <div className="vdetail-highlight-card">
                    <div>
                      <div className="vdetail-highlight-icon forest">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                        </svg>
                      </div>
                      <span className="vdetail-highlight-label">NGHỀ TRUYỀN THỐNG</span>
                      <h3 className="vdetail-highlight-title">
                        {village.craft_specialty ||
                          village.craft_categories?.[0] ||
                          'Thủ công mỹ nghệ cổ truyền'}
                      </h3>
                    </div>
                    <p className="vdetail-highlight-note">
                      {village.craft_specialty_note ||
                        'Kỹ nghệ chế tác thủ công tinh xảo được trao truyền nhiều thế hệ.'}
                    </p>
                  </div>

                  {/* Card 2: Địa điểm */}
                  <div className="vdetail-highlight-card">
                    <div>
                      <div className="vdetail-highlight-icon clay">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                      </div>
                      <span className="vdetail-highlight-label">ĐỊA ĐIỂM</span>
                      <h3 className="vdetail-highlight-title">
                        {village.address || [village.district, village.province].filter(Boolean).join(', ')}
                      </h3>
                    </div>
                    <p className="vdetail-highlight-note">
                      {village.location_highlight ||
                        `Điểm đến văn hóa tiêu biểu tại ${village.province}.`}
                    </p>
                  </div>

                  {/* Card 3: Điểm đặc trưng */}
                  <div className="vdetail-highlight-card">
                    <div>
                      <div className="vdetail-highlight-icon sage">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                      </div>
                      <span className="vdetail-highlight-label">ĐIỂM ĐẶC TRƯNG</span>
                      <h3 className="vdetail-highlight-title">
                        {village.signature_feature || 'Bản sắc thủ công độc bản không trộn lẫn'}
                      </h3>
                    </div>
                    <p className="vdetail-highlight-note">
                      {village.signature_feature_note ||
                        'Từng tác phẩm mang dấu ấn thiên nhiên và hồn cốt văn hóa vùng miền.'}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* ================================================================
                4. KÝ ỨC DI SẢN (STORY SPLIT SECTION)
               ================================================================ */}
            <section className="vdetail-section vdetail-section-sand">
              <div className="vdetail-container vdetail-story-split">
                <div>
                  <span className="vdetail-eyebrow">
                    KÝ ỨC DI SẢN · CÂU CHUYỆN LÀNG NGHỀ
                  </span>
                  <h2 className="vdetail-heading">
                    {primaryStory?.title || `Ký ức văn hóa và nghệ nhân tại ${village.village_name}`}
                  </h2>

                  <div className="vdetail-story-paragraphs">
                    {storyParagraphs.slice(0, 2).map((para, i) => (
                      <p key={i}>{para}</p>
                    ))}
                  </div>

                  {primaryStory && (
                    <button
                      type="button"
                      className="vdetail-story-link"
                      onClick={() => setActiveStory(primaryStory)}
                    >
                      <span>Đọc thêm câu chuyện văn hóa</span>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <line x1="5" y1="12" x2="19" y2="12" />
                        <polyline points="12 5 19 12 12 19" />
                      </svg>
                    </button>
                  )}

                  {village.stories && village.stories.length > 1 && (
                    <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#717976', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                        Các câu chuyện khác ({village.stories.length - 1})
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {village.stories.slice(1).map((st) => (
                          <button
                            key={st.story_id}
                            type="button"
                            onClick={() => setActiveStory(st)}
                            style={{
                              padding: '7px 14px',
                              borderRadius: 9999,
                              border: '1px solid #D9CCB8',
                              background: '#FFFFFF',
                              color: '#002720',
                              fontSize: 13,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            📖 {st.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="vdetail-story-visual-wrap">
                  <div className="vdetail-story-frame">
                    <img
                      src={primaryStory?.cover_image_url || village.cover_image_url || FALLBACK_IMG}
                      alt={primaryStory?.title || village.village_name}
                      loading="lazy"
                    />
                    <div className="vdetail-story-caption">
                      {primaryStory?.summary ||
                        `Không gian làng nghề truyền thống ${village.village_name}, nơi lưu giữ hồn nghề qua bao thế hệ.`}
                    </div>
                  </div>

                  <div className="vdetail-era-floating-card">
                    <div className="vdetail-era-icon">
                      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <path d="M12 8v4l3 3" />
                        <circle cx="12" cy="12" r="9" />
                      </svg>
                    </div>
                    <div>
                      <div className="vdetail-era-label">NIÊN ĐẠI LÀNG NGHỀ</div>
                      <div className="vdetail-era-value">
                        {village.founded_era || 'Làng nghề cổ truyền'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ================================================================
                5. BẢN ĐỒ HÀNH TRÌNH — VỊ TRÍ LÀNG NGHỀ
               ================================================================ */}
            <section className="vdetail-section">
              <div className="vdetail-container">
                <div className="vdetail-section-header">
                  <div>
                    <div className="vdetail-eyebrow">
                      <span className="vdetail-eyebrow-dot" />
                      <span>BẢN ĐỒ HÀNH TRÌNH</span>
                    </div>
                    <h2 className="vdetail-heading">Vị trí làng nghề</h2>
                    <p className="vdetail-lead" style={{ maxWidth: 660 }}>
                      {village.location_highlight || village.address || village.province}
                    </p>
                  </div>

                  <a
                    href={mapsDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="vdetail-gmaps-btn"
                  >
                    <span>Xem chỉ đường trên Google Maps</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                      <polyline points="15 3 21 3 21 9" />
                      <line x1="10" y1="14" x2="21" y2="3" />
                    </svg>
                  </a>
                </div>

                <div className="vdetail-map-shell">
                  <iframe
                    title={`Bản đồ ${village.village_name}`}
                    src={mapsEmbedUrl}
                    className="vdetail-map-iframe"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />

                  <div className="vdetail-map-overlay-card">
                    <div className="vdetail-map-card-head">
                      <div className="vdetail-map-pin-circle">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                      </div>
                      <div>
                        <h3 className="vdetail-map-dest-title">Điểm đến: {village.village_name}</h3>
                        <p className="vdetail-map-dest-address">
                          {village.address || [village.district, village.province].filter(Boolean).join(', ')}
                        </p>
                      </div>
                    </div>

                    {village.travel_guide && (
                      <p className="vdetail-map-guide">
                        <strong>Hướng dẫn đường đi: </strong>
                        {village.travel_guide}
                      </p>
                    )}

                    <div className="vdetail-map-card-foot">
                      <span className="vdetail-map-landmarks">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                          <polygon points="3 11 22 2 13 21 11 13 3 11" />
                        </svg>
                        <span>{village.nearby_landmarks || `Tuyến di sản ${village.province}`}</span>
                      </span>
                      <span className="vdetail-map-hours">
                        Mở cửa: {village.opening_hours || '08:00 - 18:00'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ================================================================
                6. CON NGƯỜI DI SẢN — GẶP GỠ NGHỆ NHÂN
               ================================================================ */}
            {village.artisans && village.artisans.length > 0 && (
              <section className="vdetail-section vdetail-section-sand-soft">
                <div className="vdetail-container">
                  <div className="vdetail-section-header">
                    <div>
                      <div className="vdetail-eyebrow">
                        <span className="vdetail-eyebrow-dot" />
                        <span>CON NGƯỜI DI SẢN</span>
                      </div>
                      <h2 className="vdetail-heading">Gặp gỡ nghệ nhân</h2>
                      <p className="vdetail-lead">
                        Những con người cả đời bền bỉ giữ ấm ngọn lửa nghề truyền thống tại {village.village_name}.
                      </p>
                    </div>
                  </div>

                  <div className="vdetail-artisans-grid">
                    {village.artisans.map((art) => (
                      <article key={art.artisan_id} className="vdetail-artisan-card">
                        <div className="vdetail-artisan-portrait">
                          <img
                            src={art.avatar_url || village.cover_image_url || FALLBACK_IMG}
                            alt={art.display_name}
                            loading="lazy"
                          />
                          <span className="vdetail-artisan-exp-pill">
                            {art.experience_years} năm nghề
                          </span>
                        </div>

                        <div className="vdetail-artisan-info">
                          <div>
                            <div className="vdetail-artisan-role-tag">
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                              </svg>
                              <span>
                                {(art.experience_years || 0) >= 20
                                  ? 'NGHỆ NHÂN ƯU TÚ'
                                  : 'NGHỆ NHÂN BẢN ĐỊA'}
                              </span>
                            </div>
                            <h3 className="vdetail-artisan-name">{art.display_name}</h3>
                            <p className="vdetail-artisan-sub">
                              {art.experience_years} năm gắn bó với {village.village_name}
                            </p>
                            <p className="vdetail-artisan-bio">{art.bio}</p>
                          </div>

                          <div className="vdetail-artisan-foot">
                            <button
                              type="button"
                              className="vdetail-artisan-link"
                              onClick={() => setActiveArtisan(art)}
                            >
                              <span>Xem hồ sơ nghệ nhân</span>
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                                <line x1="5" y1="12" x2="19" y2="12" />
                                <polyline points="12 5 19 12 12 19" />
                              </svg>
                            </button>
                            <span className="vdetail-artisan-studio-pill">
                              {village.village_name}
                            </span>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* ================================================================
                7. TÁC PHẨM THỦ CÔNG — SẢN PHẨM CỦA LÀNG NGHỀ
               ================================================================ */}
            <section className="vdetail-section">
              <div className="vdetail-container">
                <div className="vdetail-section-header">
                  <div>
                    <div className="vdetail-eyebrow">
                      <span className="vdetail-eyebrow-dot" />
                      <span>TÁC PHẨM THỦ CÔNG</span>
                    </div>
                    <h2 className="vdetail-heading">Sản phẩm của làng nghề</h2>
                  </div>

                  {village.products && village.products.length > 0 && (
                    <button
                      type="button"
                      className="explore-section-link"
                      style={{ color: 'var(--color-forest)' }}
                      onClick={() => onNavigateToExplore?.('products', '', village.village_id)}
                    >
                      <span>Xem tất cả sản phẩm ({village.products.length})</span>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <line x1="5" y1="12" x2="19" y2="12" />
                        <polyline points="12 5 19 12 12 19" />
                      </svg>
                    </button>
                  )}
                </div>

                {!village.products || village.products.length === 0 ? (
                  <div className="explore-empty-box">
                    <h3 className="explore-empty-title">Sản phẩm đang được nghệ nhân cập nhật</h3>
                    <p className="explore-empty-desc">
                      Các tác phẩm thủ công độc bản của {village.village_name} sẽ sớm ra mắt trên LocalCraft.
                    </p>
                  </div>
                ) : (
                  <div className="vdetail-products-grid">
                    {village.products.slice(0, 6).map((prod) => (
                      <article key={prod.product_id} className="vdetail-product-card">
                        <div>
                          <div className="vdetail-product-media">
                            <img
                              src={prod.cover_image_url || village.cover_image_url || FALLBACK_IMG}
                              alt={prod.product_name}
                              loading="lazy"
                            />
                            <span
                              className={`vdetail-product-badge ${
                                prod.is_unique_piece || prod.craft_badge?.tone === 'terracotta'
                                  ? 'coral'
                                  : ''
                              }`}
                            >
                              {prod.craft_badge?.label ||
                                (prod.is_unique_piece
                                  ? 'Độc bản'
                                  : prod.category_name || 'Thủ công truyền thống')}
                            </span>
                          </div>

                          <div className="vdetail-product-body">
                            <span className="vdetail-product-maker">
                              {prod.artisan_name || village.village_name}
                            </span>
                            <h3 className="vdetail-product-title">{prod.product_name}</h3>
                          </div>
                        </div>

                        <div className="vdetail-product-foot">
                          <div>
                            <div className="explore-price-caption">Giá niêm yết</div>
                            <div className="vdetail-price-clay">{formatVND(prod.base_price)}</div>
                          </div>
                          <button
                            type="button"
                            className="vdetail-pill-btn-forest"
                            onClick={() => {
                              if (onSelectProduct) {
                                onSelectProduct(prod.slug || prod.product_id);
                              } else {
                                handleOpenProductModal(prod);
                              }
                            }}
                          >
                            Xem sản phẩm
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* ================================================================
                8. CHẠM TAY VÀO DI SẢN — TRẢI NGHIỆM TẠI LÀNG NGHỀ
               ================================================================ */}
            <section className="vdetail-section vdetail-section-sand">
              <div className="vdetail-container">
                <div className="vdetail-section-header">
                  <div>
                    <div className="vdetail-eyebrow">
                      <span className="vdetail-eyebrow-dot" />
                      <span>CHẠM TAY VÀO DI SẢN</span>
                    </div>
                    <h2 className="vdetail-heading">Trải nghiệm tại làng nghề</h2>
                    <p className="vdetail-lead">
                      Tự tay thực hành kỹ nghệ truyền thống và học hỏi bí quyết từ các nghệ nhân gạo cội.
                    </p>
                  </div>
                </div>

                {!village.workshops || village.workshops.length === 0 ? (
                  <div className="explore-empty-box">
                    <h3 className="explore-empty-title">Hiện chưa có lịch workshop mở đăng ký</h3>
                    <p className="explore-empty-desc">
                      Bạn có thể khám phá thêm các trải nghiệm thủ công đang mở tại những làng nghề khác.
                    </p>
                    <button
                      type="button"
                      className="explore-btn-primary"
                      onClick={() => onNavigateToExplore?.('workshops')}
                    >
                      Xem workshop đang mở
                    </button>
                  </div>
                ) : (
                  <div className="vdetail-workshops-grid">
                    {village.workshops.map((ws) => {
                      const seats = ws.remaining_seats ?? 0;
                      const firstOpenSession = ws.sessions?.find((s) => s.status === 'OPEN');
                      return (
                        <article key={ws.workshop_id} className="vdetail-workshop-card">
                          <div className="vdetail-workshop-media">
                            <img
                              src={ws.cover_image_url || village.cover_image_url || FALLBACK_IMG}
                              alt={ws.workshop_name}
                              loading="lazy"
                            />
                            <span className={`vdetail-workshop-pill ${seats > 0 && seats <= 4 ? 'coral' : ''}`}>
                              {seats > 0
                                ? `Còn ${seats} chỗ trống`
                                : ws.category_name || 'Workshop truyền nghề'}
                            </span>
                          </div>

                          <div className="vdetail-workshop-content">
                            <div>
                              <div className="vdetail-workshop-host">
                                {ws.artisan_name
                                  ? `Hướng dẫn trực tiếp bởi ${ws.artisan_name}`
                                  : `Không gian Xưởng Di sản ${village.village_name}`}
                              </div>
                              <h3 className="vdetail-workshop-title">{ws.workshop_name}</h3>

                              <div className="vdetail-workshop-meta-list">
                                <div className="vdetail-workshop-meta-item">
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                    <circle cx="12" cy="12" r="10" />
                                    <polyline points="12 6 12 12 16 14" />
                                  </svg>
                                  <span>Thời lượng: {formatDurationHours(ws.duration_minutes)}</span>
                                </div>

                                <div className="vdetail-workshop-meta-item">
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                                    <circle cx="9" cy="7" r="4" />
                                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                                  </svg>
                                  <span>
                                    Quy mô:{' '}
                                    {firstOpenSession
                                      ? `Nhóm tối đa ${firstOpenSession.capacity} người (còn ${firstOpenSession.remaining_seats} chỗ)`
                                      : `Tối thiểu ${ws.min_participants} người`}
                                  </span>
                                </div>

                                <div className="vdetail-workshop-meta-item">
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                    <rect x="3" y="4" width="18" height="18" rx="2" />
                                    <line x1="16" y1="2" x2="16" y2="6" />
                                    <line x1="8" y1="2" x2="8" y2="6" />
                                    <line x1="3" y1="10" x2="21" y2="10" />
                                  </svg>
                                  <span>
                                    Lịch:{' '}
                                    {firstOpenSession
                                      ? formatSessionDateTime(firstOpenSession.start_at)
                                      : `Mở hàng ngày (${village.opening_hours || '08:00 - 17:00'})`}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="vdetail-workshop-foot">
                              <div className="vdetail-workshop-price-wrap">
                                <span className="explore-price-caption">Chi phí tham gia</span>
                                <span className="vdetail-workshop-price-val">
                                  <span className="vdetail-price-clay">{formatVND(ws.price_per_person)}</span>
                                  <span className="vdetail-workshop-unit">/ người</span>
                                </span>
                              </div>

                              <button
                                type="button"
                                className="vdetail-pill-btn-forest"
                                onClick={() => handleOpenWorkshopModal(ws)}
                              >
                                Xem trải nghiệm &amp; Đặt chỗ
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* ================================================================
                9. BOTTOM DISCOVERY BANNER
               ================================================================ */}
            <section className="vdetail-section">
              <div className="vdetail-container">
                <div className="vdetail-bottom-banner">
                  <div>
                    <span className="vdetail-bottom-banner-eyebrow">BẢN ĐỒ VĂN HÓA VIỆT NAM</span>
                    <h2 className="vdetail-bottom-banner-title">
                      Khám phá thêm những nét đẹp thủ công Việt Nam
                    </h2>
                    <p className="vdetail-bottom-banner-desc">
                      Từ gốm Bát Tràng, lụa Vạn Phúc đến đá mỹ nghệ Non Nước — hàng trăm làng nghề đang chờ bạn tìm về.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="vdetail-bottom-cta-btn"
                    onClick={onNavigateToVillages}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <line x1="19" y1="12" x2="5" y2="12" />
                      <polyline points="12 19 5 12 12 5" />
                    </svg>
                    <span>Khám phá làng nghề khác</span>
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Synchronized Shared Footer */}
      <Footer onBackToHome={onBackToHome} onNavigateSection={handleFooterSection} />

      {/* Synchronized Floating Action Bubbles */}
      <FloatingActionBubbles />

      {/* ================================================================
          INTERACTIVE MODALS (STORY, ARTISAN, PRODUCT, WORKSHOP)
         ================================================================ */}

      {/* Full Cultural Story Modal */}
      <Modal
        isOpen={!!activeStory}
        onClose={() => setActiveStory(null)}
        title={activeStory?.title || 'Câu chuyện di sản'}
        subtitle={
          activeStory
            ? `${activeStory.village_name}${activeStory.artisan_name ? ` · ${activeStory.artisan_name}` : ''}`
            : ''
        }
        maxWidth="680px"
      >
        {activeStory && (
          <div>
            <img
              src={activeStory.cover_image_url || village?.cover_image_url || FALLBACK_IMG}
              alt={activeStory.title}
              className="explore-modal-hero-img"
            />
            <p className="explore-modal-desc" style={{ fontWeight: 600, color: 'var(--color-forest)' }}>
              {activeStory.summary}
            </p>
            <p className="explore-modal-desc">{activeStory.content}</p>
          </div>
        )}
      </Modal>

      {/* Artisan Profile Modal */}
      <Modal
        isOpen={!!activeArtisan}
        onClose={() => setActiveArtisan(null)}
        title={activeArtisan?.display_name || 'Hồ sơ nghệ nhân'}
        subtitle={
          activeArtisan
            ? `${activeArtisan.village_name || village?.village_name || ''} · ${activeArtisan.experience_years} năm gắn bó với nghề`
            : ''
        }
        maxWidth="600px"
      >
        {activeArtisan && (
          <div>
            <img
              src={activeArtisan.avatar_url || village?.cover_image_url || FALLBACK_IMG}
              alt={activeArtisan.display_name}
              className="explore-modal-hero-img"
              style={{ objectPosition: 'center 22%' }}
            />
            <div className="explore-modal-meta-chips">
              <span className="explore-modal-chip">🏡 {activeArtisan.village_name || village?.village_name}</span>
              <span className="explore-modal-chip">⏳ {activeArtisan.experience_years} năm kinh nghiệm</span>
              <span className="explore-modal-chip">🏺 {activeArtisan.product_count ?? 0} tác phẩm</span>
              <span className="explore-modal-chip">🎨 {activeArtisan.workshop_count ?? 0} workshop</span>
            </div>
            <p className="explore-modal-desc">{activeArtisan.bio}</p>
          </div>
        )}
      </Modal>

      {/* Product Detail & Add to Cart Modal */}
      <Modal
        isOpen={!!activeProduct}
        onClose={() => setActiveProduct(null)}
        title={activeProduct?.product_name || 'Chi tiết sản phẩm'}
        subtitle={
          activeProduct
            ? `${activeProduct.village_name}${activeProduct.artisan_name ? ` · ${activeProduct.artisan_name}` : ''}`
            : ''
        }
        maxWidth="620px"
      >
        {activeProduct && (
          <div>
            <img
              src={activeProduct.cover_image_url || village?.cover_image_url || FALLBACK_IMG}
              alt={activeProduct.product_name}
              className="explore-modal-hero-img"
            />
            <div className="explore-modal-meta-chips">
              <span className="explore-modal-chip">🏺 {activeProduct.category_name}</span>
              <span className="explore-modal-chip">🏡 {activeProduct.village_name}</span>
            </div>
            <p className="explore-modal-desc">{activeProduct.description}</p>

            {isLoadingProductDetail ? (
              <p style={{ fontSize: 13, color: '#717976' }}>Đang tải phiên bản &amp; tồn kho...</p>
            ) : activeProduct.variants && activeProduct.variants.length > 0 ? (
              <div>
                <span className="explore-modal-section-label">Chọn phiên bản tác phẩm:</span>
                <div className="explore-variant-list">
                  {activeProduct.variants.map((variant) => (
                    <button
                      key={variant.variant_id}
                      type="button"
                      className={`explore-option-btn ${selectedVariantId === variant.variant_id ? 'selected' : ''}`}
                      onClick={() => setSelectedVariantId(variant.variant_id)}
                    >
                      <span>
                        <strong>{variant.variant_name}</strong> · Còn {variant.sellable_quantity} sản phẩm
                      </span>
                      <strong>{formatVND(variant.price)}</strong>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="explore-qty-row">
              <div>
                <div className="explore-price-caption">Tổng tạm tính</div>
                <div className="explore-price-value">
                  {formatVND(
                    (Number(
                      activeProduct.variants?.find((v) => v.variant_id === selectedVariantId)?.price ||
                        activeProduct.base_price
                    ) || 0) * productQty
                  )}
                </div>
              </div>
              <div className="explore-qty-controls">
                <button
                  type="button"
                  className="explore-qty-btn"
                  onClick={() => setProductQty((q) => Math.max(1, q - 1))}
                >
                  −
                </button>
                <strong style={{ minWidth: 22, textAlign: 'center' }}>{productQty}</strong>
                <button
                  type="button"
                  className="explore-qty-btn"
                  onClick={() => setProductQty((q) => q + 1)}
                >
                  +
                </button>
              </div>
            </div>

            <div className="explore-modal-actions">
              <button
                type="button"
                className="explore-btn-soft"
                onClick={() => setActiveProduct(null)}
              >
                Đóng
              </button>
              <button
                type="button"
                className="explore-btn-primary"
                disabled={isAddingToCart}
                onClick={handleAddToCart}
              >
                {isAddingToCart ? 'Đang thêm...' : 'Thêm vào giỏ hàng'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Workshop Detail & Booking Modal */}
      <Modal
        isOpen={!!activeWorkshop}
        onClose={() => setActiveWorkshop(null)}
        title={activeWorkshop?.workshop_name || 'Đặt lịch trải nghiệm'}
        subtitle={
          activeWorkshop
            ? `${activeWorkshop.village_name} · ${formatDurationHours(activeWorkshop.duration_minutes)}`
            : ''
        }
        maxWidth="640px"
      >
        {activeWorkshop && (
          <div>
            <img
              src={activeWorkshop.cover_image_url || village?.cover_image_url || FALLBACK_IMG}
              alt={activeWorkshop.workshop_name}
              className="explore-modal-hero-img"
            />
            <div className="explore-modal-meta-chips">
              <span className="explore-modal-chip">📍 {activeWorkshop.location_address}</span>
              <span className="explore-modal-chip">
                ⏱ {formatDurationHours(activeWorkshop.duration_minutes)}
              </span>
              {activeWorkshop.artisan_name && (
                <span className="explore-modal-chip">👨‍🎨 {activeWorkshop.artisan_name}</span>
              )}
            </div>
            <p className="explore-modal-desc">{activeWorkshop.description}</p>

            {isLoadingWorkshopDetail ? (
              <p style={{ fontSize: 13, color: '#717976' }}>Đang tải lịch trải nghiệm mở đăng ký...</p>
            ) : activeWorkshop.sessions && activeWorkshop.sessions.length > 0 ? (
              <div>
                <span className="explore-modal-section-label">Chọn khung giờ trải nghiệm:</span>
                <div className="explore-session-list">
                  {activeWorkshop.sessions.slice(0, 4).map((sess) => (
                    <button
                      key={sess.session_id}
                      type="button"
                      disabled={sess.remaining_seats <= 0}
                      className={`explore-option-btn ${selectedSessionId === sess.session_id ? 'selected' : ''}`}
                      onClick={() => setSelectedSessionId(sess.session_id)}
                    >
                      <span>
                        <strong>{formatSessionDateTime(sess.start_at)}</strong>
                      </span>
                      <span style={{ color: '#40655C', fontWeight: 700 }}>
                        Còn {sess.remaining_seats} chỗ
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="explore-qty-row">
              <div>
                <div className="explore-price-caption">Tổng chi phí ({participantCount} người)</div>
                <div className="explore-price-value">
                  {formatVND((Number(activeWorkshop.price_per_person) || 0) * participantCount)}
                </div>
              </div>
              <div className="explore-qty-controls">
                <button
                  type="button"
                  className="explore-qty-btn"
                  onClick={() =>
                    setParticipantCount((c) => Math.max(activeWorkshop.min_participants || 1, c - 1))
                  }
                >
                  −
                </button>
                <strong style={{ minWidth: 22, textAlign: 'center' }}>{participantCount}</strong>
                <button
                  type="button"
                  className="explore-qty-btn"
                  onClick={() => setParticipantCount((c) => c + 1)}
                >
                  +
                </button>
              </div>
            </div>

            <div style={{ marginBottom: 14 }}>
              <label className="explore-modal-section-label">Ghi chú cho nghệ nhân (tùy chọn):</label>
              <input
                type="text"
                value={specialRequest}
                onChange={(e) => setSpecialRequest(e.target.value)}
                placeholder="Ví dụ: Đi cùng gia đình, muốn trải nghiệm thêm chụp ảnh..."
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: '1px solid rgba(0, 39, 32, 0.14)',
                  fontFamily: 'var(--font-body)',
                  fontSize: 13.5,
                  outline: 'none',
                }}
              />
            </div>

            <div className="explore-modal-actions">
              <button
                type="button"
                className="explore-btn-soft"
                onClick={() => setActiveWorkshop(null)}
              >
                Đóng
              </button>
              <button
                type="button"
                className="explore-btn-clay"
                disabled={isSubmittingBooking}
                onClick={handleBookWorkshop}
              >
                {isSubmittingBooking ? 'Đang đặt chỗ...' : 'Đặt lịch trải nghiệm ngay'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default VillageDetailPage;
