import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import Modal from '@/components/ui/Modal';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import ReviewListSection from '@/components/ui/ReviewListSection';
import {
  discoveryApi,
  bookingsApi,
  recommendationsApi,
  getAccessToken,
  WorkshopDetailDto,
  WorkshopSessionDto,
} from '@/services/api';

interface WorkshopDetailPageProps {
  workshopSlugOrId: string | number;
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectWorkshop?: (slugOrId: string | number) => void;
  onBookWorkshop?: (
    slugOrId: string | number,
    prefill?: { sessionId?: number | null; participantCount?: number; specialRequest?: string }
  ) => void;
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

const FALLBACK_IMG =
  'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=1000&q=80';
const FALLBACK_AVATAR =
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80';

const WEEKDAY_SHORT = ['Ch.Nhật', 'T.Hai', 'T.Ba', 'T.Tư', 'T.Năm', 'T.Sáu', 'T.Bảy'];

const formatVND = (amount: string | number): string => {
  const num = Number(amount);
  if (Number.isNaN(num)) return '0đ';
  return `${Math.round(num).toLocaleString('vi-VN')}đ`;
};

const formatDurationHours = (minutes: number): string => {
  const hrs = minutes / 60;
  return Number.isInteger(hrs) ? `${hrs}.0 giờ` : `${hrs.toFixed(1)} giờ`;
};

const toDateKey = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatTimeRange = (startIso: string, endIso: string): string => {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '';
  const fmt = (d: Date) =>
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${fmt(s)} – ${fmt(e)}`;
};

const renderPrepIcon = (icon?: string) => {
  switch (icon) {
    case 'shirt':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />
        </svg>
      );
    case 'package':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16.5 9.4 7.55 4.24" />
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.29 7 12 12 20.71 7" />
          <line x1="12" y1="22" x2="12" y2="12" />
        </svg>
      );
    case 'calendar':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
    default:
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      );
  }
};

export const WorkshopDetailPage: React.FC<WorkshopDetailPageProps> = ({
  workshopSlugOrId,
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onSelectVillage,
  onSelectWorkshop,
  onBookWorkshop,
  onNavigateToLogin,
  onNavigateToProfile,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [workshop, setWorkshop] = useState<WorkshopDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeImageUrl, setActiveImageUrl] = useState<string>('');
  const [selectedDateKey, setSelectedDateKey] = useState<string>('');
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [participantCount, setParticipantCount] = useState<number>(1);
  const [specialRequest, setSpecialRequest] = useState<string>('');
  const [isSubmittingBooking, setIsSubmittingBooking] = useState<boolean>(false);

  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);
  const [artisanModalOpen, setArtisanModalOpen] = useState<boolean>(false);
  const [isFavorited, setIsFavorited] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  }, []);

  const fetchDetail = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      const res = await discoveryApi.getWorkshopDetail(workshopSlugOrId);
      if (res.success && res.data) {
        setWorkshop(res.data);
        const firstImg =
          res.data.cover_image_url ||
          res.data.detail?.gallery_images?.[0]?.url ||
          FALLBACK_IMG;
        setActiveImageUrl(firstImg);
        setParticipantCount(res.data.min_participants || 1);

        const sessions = res.data.sessions || [];
        if (sessions.length > 0) {
          const firstOpen =
            sessions.find((s) => s.status === 'OPEN' && s.remaining_seats > 0) || sessions[0];
          setSelectedDateKey(toDateKey(firstOpen.start_at));
          setSelectedSessionId(firstOpen.session_id);
        } else {
          setSelectedDateKey('');
          setSelectedSessionId(null);
        }
      } else {
        setLoadError(res.message || 'Không tìm thấy thông tin workshop.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Đã có lỗi khi tải chi tiết workshop.');
    } finally {
      setIsLoading(false);
    }
  }, [workshopSlugOrId]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  useEffect(() => {
    if (!workshop || !getAccessToken()) {
      setIsFavorited(false);
      return;
    }
    recommendationsApi.trackInteraction({
      target_type: 'WORKSHOP',
      target_id: workshop.workshop_id,
      action_type: 'VIEW',
    });
    recommendationsApi
      .getFavorites()
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          setIsFavorited(
            res.data.some(
              (f) => f.target_type === 'WORKSHOP' && f.target_id === workshop.workshop_id
            )
          );
        }
      })
      .catch(() => {});
  }, [workshop?.workshop_id, isLoggedIn]);

  const handleToggleFavoriteWorkshop = async () => {
    if (!workshop) return;
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để lưu workshop yêu thích.');
      onNavigateToLogin?.();
      return;
    }
    try {
      const res = await recommendationsApi.toggleFavorite('WORKSHOP', workshop.workshop_id);
      if (res.success) {
        const nextFav = Boolean(res.data?.is_favorite);
        setIsFavorited(nextFav);
        showToast(nextFav ? 'Đã lưu workshop vào danh sách yêu thích!' : 'Đã bỏ lưu workshop.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể cập nhật trạng thái yêu thích.');
    }
  };

  const galleryItems = useMemo(() => {
    if (!workshop) return [];
    const items = workshop.detail?.gallery_images || [];
    if (items.length > 0) return items.slice(0, 4);
    return [{ url: workshop.cover_image_url || FALLBACK_IMG, caption: workshop.workshop_name }];
  }, [workshop]);

  const subGalleryItems = useMemo(() => {
    if (galleryItems.length <= 1) return [];
    return galleryItems;
  }, [galleryItems]);

  // Group open sessions by calendar date (first 5 unique dates)
  const dateGroups = useMemo(() => {
    const map = new Map<string, WorkshopSessionDto[]>();
    (workshop?.sessions || []).forEach((ses) => {
      const key = toDateKey(ses.start_at);
      const list = map.get(key) || [];
      list.push(ses);
      map.set(key, list);
    });
    return Array.from(map.entries())
      .slice(0, 21)
      .map(([dateKey, sessions]) => {
        const d = new Date(`${dateKey}T00:00:00`);
        return {
          dateKey,
          weekday: WEEKDAY_SHORT[d.getDay()],
          day: d.getDate(),
          monthLabel: `Th${d.getMonth() + 1}`,
          sessions,
        };
      });
  }, [workshop]);

  const shiftsForSelectedDate = useMemo(() => {
    const found = dateGroups.find((g) => g.dateKey === selectedDateKey);
    return found ? found.sessions : [];
  }, [dateGroups, selectedDateKey]);

  const selectedSession = useMemo(() => {
    return (workshop?.sessions || []).find((s) => s.session_id === selectedSessionId) || null;
  }, [workshop, selectedSessionId]);

  const unitPrice = selectedSession
    ? Number(selectedSession.price_per_person)
    : Number(workshop?.price_per_person || 0);

  const handleSelectDate = (dateKey: string) => {
    setSelectedDateKey(dateKey);
    const group = dateGroups.find((g) => g.dateKey === dateKey);
    if (group && group.sessions.length > 0) {
      const firstAvail = group.sessions.find((s) => s.remaining_seats > 0) || group.sessions[0];
      setSelectedSessionId(firstAvail.session_id);
      setParticipantCount(workshop?.min_participants || 1);
    }
  };

  const handleBookNow = async () => {
    if (!workshop) return;
    if (onBookWorkshop) {
      onBookWorkshop(workshop.slug || workshop.workshop_id, {
        sessionId: selectedSessionId,
        participantCount,
        specialRequest: specialRequest.trim() || undefined,
      });
      return;
    }
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để đặt chỗ trải nghiệm workshop.');
      onNavigateToLogin?.();
      return;
    }
    setIsSubmittingBooking(true);
    try {
      const res = await bookingsApi.createBooking({
        workshop_id: workshop.workshop_id,
        session_id: selectedSessionId || undefined,
        participant_count: participantCount,
        special_request: specialRequest.trim() || undefined,
      });
      if (res.success) {
        showToast(
          `Đặt chỗ thành công (${participantCount} khách) cho "${workshop.workshop_name}"!`
        );
        setSpecialRequest('');
        fetchDetail();
      } else {
        showToast(res.message || 'Không thể hoàn tất đặt chỗ workshop.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Đã có lỗi xảy ra khi đặt chỗ.');
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'workshops') {
      onNavigateToWorkshops?.();
    } else if (section === 'villages') {
      onNavigateToVillages?.();
    } else if (section === 'products') {
      onNavigateToProducts?.();
    } else {
      onNavigateToExplore?.(section);
    }
  };

  const detail = workshop?.detail || null;
  const villageInfo = workshop?.village_info || null;
  const artisanInfo = workshop?.artisan_info || null;
  const relatedWorkshops = workshop?.related_workshops || [];
  const ratingScore =
    workshop?.average_rating !== null && workshop?.average_rating !== undefined
      ? Number(workshop.average_rating).toFixed(1)
      : null;

  return (
    <div className="wd-page">
      <Navbar
        isLanding={false}
        activeNav="workshops"
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onBackToHome={onBackToHome}
        onOpenExplore={() => onNavigateToExplore?.('explore')}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={onNavigateToProfile}
        onLogout={onLogout}
        onOpenSearch={() => onNavigateToWorkshops?.()}
        onNavigateSection={handleNavbarSection}
      />

      <main className="wd-main">
        {/* Top Breadcrumb & Back Bar */}
        <div className="pd-breadcrumb-bar">
          <div className="wd-container pd-breadcrumb-inner">
            <nav className="pd-breadcrumb" aria-label="Breadcrumb">
              <button
                type="button"
                className="pd-breadcrumb-link"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                onClick={onBackToHome}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path d="M3 10.5L12 3l9 7.5" />
                  <path d="M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10" />
                </svg>
                Trang chủ
              </button>
              <span className="pd-breadcrumb-sep">›</span>
              <button
                type="button"
                className="pd-breadcrumb-link"
                onClick={() => onNavigateToExplore?.('explore')}
              >
                Khám phá
              </button>
              <span className="pd-breadcrumb-sep">›</span>
              <button type="button" className="pd-breadcrumb-link" onClick={onNavigateToWorkshops}>
                Workshop
              </button>
              <span className="pd-breadcrumb-sep">›</span>
              <span className="pd-breadcrumb-current">
                {workshop?.workshop_name || 'Đang tải workshop...'}
              </span>
            </nav>

            <button
              type="button"
              className="pd-back-btn"
              style={{ color: 'var(--color-forest)' }}
              onClick={onNavigateToWorkshops}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              <span>Quay lại danh sách Workshop</span>
            </button>
          </div>
        </div>

        {isLoading ? (
          <section className="wd-hero-section">
            <div className="wd-container">
              <div className="wd-hero-grid">
                <div className="product-skeleton-media" style={{ height: 420, borderRadius: 16 }} />
                <div className="product-skeleton-media" style={{ height: 480, borderRadius: 18 }} />
              </div>
            </div>
          </section>
        ) : loadError || !workshop ? (
          <section className="wd-hero-section">
            <div className="wd-container">
              <div className="products-empty-state">
                <h2 className="products-empty-title">Không tìm thấy thông tin workshop</h2>
                <p className="products-empty-desc">
                  {loadError || 'Lớp trải nghiệm này hiện không còn mở đăng ký.'}
                </p>
                <button
                  type="button"
                  className="products-empty-reset-btn"
                  onClick={onNavigateToWorkshops}
                >
                  Quay lại danh sách Workshop
                </button>
              </div>
            </div>
          </section>
        ) : (
          <>
            {/* SECTION 1: Gallery + Overview (Left) & Sticky Booking Widget (Right) */}
            <section className="wd-hero-section">
              <div className="wd-container">
                <div className="wd-hero-grid">
                  {/* Left Column */}
                  <div className="wd-left-col">
                    <div className="wd-gallery-block">
                      <div className="wd-main-media" onClick={() => setLightboxOpen(true)}>
                        <img
                          src={activeImageUrl || FALLBACK_IMG}
                          alt={workshop.workshop_name}
                          className="wd-main-img"
                        />
                        <div className="wd-main-gradient" />

                        <div className="wd-main-overlay-bottom">
                          <div className="wd-gallery-tags">
                            {(detail?.gallery_tags || [workshop.category_name]).map((tag, idx) => (
                              <span
                                key={tag}
                                className={idx === 0 ? 'wd-tag-cream' : 'wd-tag-forest'}
                              >
                                {idx === 0 && <span className="wd-tag-dot" />}
                                <span>{tag}</span>
                              </span>
                            ))}
                          </div>

                          <button
                            type="button"
                            className="wd-gallery-count-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightboxOpen(true);
                            }}
                          >
                            {galleryItems.length} ảnh tư liệu
                          </button>
                        </div>
                      </div>

                      {subGalleryItems.length > 0 && (
                        <div className="wd-sub-gallery">
                          {subGalleryItems.map((img, idx) => (
                            <button
                              key={`${img.url}-${idx}`}
                              type="button"
                              className={`wd-sub-thumb ${activeImageUrl === img.url ? 'active' : ''}`}
                              onClick={() => setActiveImageUrl(img.url)}
                            >
                              <img src={img.url} alt={img.caption || `Tư liệu ${idx + 1}`} />
                              {img.caption && (
                                <span className="wd-sub-caption">{img.caption}</span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="wd-intro-block">
                      <div className="wd-badges-row">
                        <span className="wd-exp-pill">
                          {detail?.experience_badge || 'TRẢI NGHIỆM THỦ CÔNG DI SẢN'}
                        </span>
                        <span className="wd-code-pill">
                          MÃ: {detail?.workshop_code || `WS-${workshop.workshop_id}`}
                        </span>
                        <button
                          type="button"
                          onClick={handleToggleFavoriteWorkshop}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '5px 12px',
                            borderRadius: 9999,
                            border: isFavorited ? '1px solid #984628' : '1px solid #E6D8C5',
                            background: isFavorited ? '#FFF3EE' : '#FFFFFF',
                            color: isFavorited ? '#984628' : '#414846',
                            fontSize: 12.5,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill={isFavorited ? 'currentColor' : 'none'}
                            stroke="currentColor"
                            strokeWidth="2.1"
                          >
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                          </svg>
                          <span>{isFavorited ? 'Đã lưu' : 'Yêu thích'}</span>
                        </button>
                        <span className="wd-cert-text">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                            <polyline points="9 12 11 14 15 10" />
                          </svg>
                          <span>{detail?.heritage_cert_label || `Chứng nhận ${workshop.village_name}`}</span>
                        </span>
                      </div>

                      <h1 className="wd-title">{workshop.workshop_name}</h1>
                      <p className="wd-lead">{workshop.description}</p>

                      {/* 5 Quick Facts Strip */}
                      <div className="wd-facts-strip">
                        <div className="wd-fact-item">
                          <span className="wd-fact-label">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <circle cx="12" cy="12" r="10" />
                              <polyline points="12 6 12 12 16 14" />
                            </svg>
                            Thời lượng
                          </span>
                          <span className="wd-fact-val">
                            {formatDurationHours(workshop.duration_minutes)}
                          </span>
                        </div>

                        <div className="wd-fact-item">
                          <span className="wd-fact-label">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                              <circle cx="12" cy="10" r="3" />
                            </svg>
                            Địa điểm
                          </span>
                          <span className="wd-fact-val">
                            {workshop.village_name.replace(/^Làng\s+/i, '')}
                          </span>
                        </div>

                        <div className="wd-fact-item">
                          <span className="wd-fact-label">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                              <circle cx="9" cy="7" r="4" />
                            </svg>
                            Quy mô
                          </span>
                          <span className="wd-fact-val">
                            Tối đa {workshop.max_capacity || 10} người
                          </span>
                        </div>

                        <div className="wd-fact-item">
                          <span className="wd-fact-label">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                            </svg>
                            Đánh giá
                          </span>
                          <span className="wd-fact-val">
                            {ratingScore ? (
                              <>
                                {ratingScore}{' '}
                                <span style={{ fontSize: 12, fontWeight: 500, color: '#717976' }}>
                                  ({workshop.review_count || 0})
                                </span>
                              </>
                            ) : (
                              <span style={{ fontSize: 13, fontWeight: 600, color: '#717976' }}>
                                Chưa có
                              </span>
                            )}
                          </span>
                        </div>

                        <div className="wd-fact-item">
                          <span className="wd-fact-label">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                            </svg>
                            Thành phẩm
                          </span>
                          <span className="wd-fact-val">
                            {detail?.takeaway_summary || 'Mang về nhà'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Sticky Interactive Booking Card */}
                  <aside className="wd-booking-card">
                    <div className="wd-booking-head">
                      <div className="wd-booking-price-row">
                        <div>
                          <span className="wd-booking-price-val">{formatVND(unitPrice)}</span>
                          <span className="wd-booking-price-unit">/ người</span>
                        </div>
                        {detail?.price_badge && (
                          <span className="wd-price-badge">{detail.price_badge}</span>
                        )}
                      </div>
                      <p className="wd-included-note">
                        {detail?.included_summary ||
                          'Bao gồm toàn bộ nguyên liệu thủ công, hướng dẫn nghệ nhân trực tiếp và thành phẩm mang về.'}
                      </p>
                    </div>

                    <div className="wd-booking-body">
                      {/* Step 1: Select Date */}
                      <div className="wd-step-block">
                        <div className="wd-step-head">
                          <span className="wd-step-title-wrap">
                            <span className="wd-step-num">1</span>
                            <span>Chọn ngày trải nghiệm</span>
                          </span>
                          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--color-clay)' }}>
                            {dateGroups.length} ngày đang mở
                          </span>
                        </div>

                        {dateGroups.length > 0 ? (
                          <div className="wd-date-grid">
                            {dateGroups.map((g) => (
                              <button
                                key={g.dateKey}
                                type="button"
                                className={`wd-date-tile ${
                                  selectedDateKey === g.dateKey ? 'active' : ''
                                }`}
                                onClick={() => handleSelectDate(g.dateKey)}
                              >
                                <span className="wd-date-weekday">{g.weekday}</span>
                                <span className="wd-date-day">{g.day}</span>
                                <span className="wd-date-month">{g.monthLabel}</span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p style={{ margin: 0, fontSize: 13, color: '#717976' }}>
                            Hiện workshop chưa có ca lịch mới mở. Vui lòng quay lại sau hoặc khám phá workshop khác cùng làng nghề.
                          </p>
                        )}
                      </div>

                      {/* Step 2: Select Shift */}
                      <div className="wd-step-block">
                        <div className="wd-step-head">
                          <span className="wd-step-title-wrap">
                            <span className="wd-step-num">2</span>
                            <span>Chọn khung giờ (Ca học)</span>
                          </span>
                        </div>

                        {shiftsForSelectedDate.length > 0 ? (
                          <div className="wd-shift-grid">
                            {shiftsForSelectedDate.map((ses) => {
                              const hour = new Date(ses.start_at).getHours();
                              const isMorning = hour < 12;
                              const isActive = selectedSessionId === ses.session_id;
                              return (
                                <button
                                  key={ses.session_id}
                                  type="button"
                                  disabled={ses.status !== 'OPEN' || ses.remaining_seats <= 0}
                                  className={`wd-shift-card ${isActive ? 'active' : ''}`}
                                  onClick={() => {
                                    setSelectedSessionId(ses.session_id);
                                    setParticipantCount(workshop.min_participants || 1);
                                  }}
                                >
                                  <div className="wd-shift-top">
                                    <span className="wd-shift-name">
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                                        {isMorning ? (
                                          <>
                                            <circle cx="12" cy="12" r="4" />
                                            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                                          </>
                                        ) : (
                                          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                                        )}
                                      </svg>
                                      <span>
                                        {ses.shift_label ||
                                          (isMorning ? 'Ca sáng' : hour < 17 ? 'Ca chiều' : 'Ca tối')}
                                      </span>
                                    </span>
                                    <span className="wd-shift-dot" />
                                  </div>
                                  <div className="wd-shift-time">
                                    {formatTimeRange(ses.start_at, ses.end_at)}
                                  </div>
                                  <div className="wd-shift-seats">
                                    {ses.remaining_seats <= 0
                                      ? 'Đã kín chỗ'
                                      : ses.remaining_seats <= 3
                                      ? `Còn đúng ${ses.remaining_seats} chỗ`
                                      : `Còn ${ses.remaining_seats} chỗ trống`}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <p style={{ margin: 0, fontSize: 13, color: '#717976' }}>
                            Chọn ngày phía trên để xem các khung giờ đang mở.
                          </p>
                        )}
                      </div>

                      {/* Participant Count & Total */}
                      <div className="wd-booking-qty-row">
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-forest)' }}>
                            Số khách tham gia
                          </div>
                          <div style={{ fontSize: 12, color: '#717976' }}>
                            Tổng: <strong style={{ color: 'var(--color-clay)' }}>{formatVND(unitPrice * participantCount)}</strong>
                          </div>
                        </div>
                        <div className="pd-qty-stepper">
                          <button
                            type="button"
                            className="pd-qty-btn"
                            onClick={() =>
                              setParticipantCount((c) => Math.max(workshop.min_participants || 1, c - 1))
                            }
                            aria-label="Giảm số khách"
                          >
                            −
                          </button>
                          <span className="pd-qty-val">{participantCount}</span>
                          <button
                            type="button"
                            className="pd-qty-btn"
                            onClick={() =>
                              setParticipantCount((c) => {
                                const minP = workshop.min_participants || 1;
                                const maxP = selectedSession
                                  ? Math.max(minP, selectedSession.remaining_seats)
                                  : c + 1;
                                return Math.min(maxP, c + 1);
                              })
                            }
                            aria-label="Tăng số khách"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="pd-form-field">
                        <input
                          type="text"
                          value={specialRequest}
                          onChange={(e) => setSpecialRequest(e.target.value)}
                          placeholder="Ghi chú cho nghệ nhân (tùy chọn)..."
                          style={{ padding: '9px 12px', fontSize: 13 }}
                        />
                      </div>

                      <button
                        type="button"
                        className="wd-booking-submit-btn"
                        disabled={
                          isSubmittingBooking ||
                          !selectedSession ||
                          selectedSession.remaining_seats <
                            (selectedSession.booked_participants > 0 ? 1 : workshop.min_participants || 1)
                        }
                        onClick={handleBookNow}
                      >
                        <span>
                          {isSubmittingBooking
                            ? 'Đang gửi yêu cầu...'
                            : !selectedSession ||
                              selectedSession.remaining_seats <
                                (selectedSession.booked_participants > 0 ? 1 : workshop.min_participants || 1)
                            ? 'Hiện chưa có suất trống'
                            : 'Đặt trải nghiệm ngay'}
                        </span>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </button>

                      <div className="wd-trust-row">
                        <span className="wd-trust-item">
                          <span className="wd-trust-check">✓</span>{' '}
                          {typeof workshop.refund_policy === 'string'
                            ? workshop.refund_policy
                            : workshop.refund_policy?.summary || 'Hoàn hủy linh hoạt theo chính sách làng nghề'}
                        </span>
                        <span className="wd-trust-item">
                          <span className="wd-trust-check">✓</span> Làng nghề xác nhận nhanh
                        </span>
                        <span className="wd-trust-item">
                          <span className="wd-trust-check">✓</span> Nghệ nhân trực tiếp
                        </span>
                      </div>
                    </div>
                  </aside>
                </div>
              </div>
            </section>

            {/* SECTION 2: 4-Step Artisan Process */}
            {detail?.agenda_steps && detail.agenda_steps.length > 0 && (
              <section className="wd-process-section">
                <div className="wd-container">
                  <div className="pd-section-header">
                    <div>
                      <div className="pd-section-eyebrow">QUY TRÌNH NGHỆ NHÂN</div>
                      <h2 className="pd-section-title">
                        Bạn sẽ trải nghiệm gì trong {formatDurationHours(workshop.duration_minutes)}?
                      </h2>
                    </div>
                    <p
                      style={{
                        margin: 0,
                        maxWidth: 440,
                        fontSize: 15,
                        color: 'var(--color-text-muted)',
                        lineHeight: 1.6,
                      }}
                    >
                      {detail.process_subtitle ||
                        'Mỗi bước đi là một sự đối thoại sâu sắc với văn hóa nghìn năm, cùng nghệ nhân tạo nên tác phẩm độc bản của riêng bạn.'}
                    </p>
                  </div>

                  <div className="wd-process-grid">
                    {detail.agenda_steps.map((step, idx) => (
                      <article key={idx} className="wd-agenda-card">
                        <div className="wd-agenda-top">
                          <span className={`wd-agenda-num ${step.highlighted ? 'highlighted' : ''}`}>
                            {step.step}
                          </span>
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#984628" strokeWidth="2">
                            <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
                          </svg>
                        </div>
                        <h3 className="wd-agenda-title">{step.title}</h3>
                        <p className="wd-agenda-desc">{step.description}</p>
                        {step.duration && (
                          <div className="wd-agenda-duration">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                              <circle cx="12" cy="12" r="10" />
                              <polyline points="12 6 12 12 16 14" />
                            </svg>
                            <span>{step.duration}</span>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* SECTION 3: 2-Column Venue + Artisan Cards */}
            <section className="wd-hosts-section">
              <div className="wd-container">
                <div className="wd-hosts-grid">
                  {/* Left: Venue / Village Card */}
                  {villageInfo && (
                    <article className="wd-host-card">
                      <div className="wd-host-top">
                        <span className="wd-host-badge-mint">ĐỊA ĐIỂM TỔ CHỨC</span>
                        {detail?.distance_note && (
                          <span className="wd-host-meta">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                              <circle cx="12" cy="10" r="3" />
                            </svg>
                            <span>{detail.distance_note}</span>
                          </span>
                        )}
                      </div>

                      <div className="wd-venue-banner">
                        <img
                          src={villageInfo.cover_image_url || FALLBACK_IMG}
                          alt={villageInfo.village_name}
                        />
                        <div className="wd-venue-banner-overlay">
                          <div style={{ fontWeight: 700, fontSize: 17 }}>
                            {villageInfo.village_name}
                          </div>
                          <div style={{ fontSize: 13, opacity: 0.92 }}>
                            {[villageInfo.district, villageInfo.province].filter(Boolean).join(', ')}
                          </div>
                        </div>
                      </div>

                      <h3
                        style={{
                          margin: 0,
                          fontFamily: 'var(--font-heading)',
                          fontSize: 20,
                          color: 'var(--color-forest)',
                          lineHeight: 1.35,
                        }}
                      >
                        {villageInfo.about_headline || villageInfo.village_name}
                      </h3>

                      <p
                        style={{
                          margin: 0,
                          fontSize: 14.5,
                          color: 'var(--color-text-muted)',
                          lineHeight: 1.65,
                        }}
                      >
                        {villageInfo.description}
                      </p>

                      <div className="wd-venue-address-box">
                        <div className="wd-venue-pin-box">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                          </svg>
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--color-forest)' }}>
                            {artisanInfo ? `Xưởng ${artisanInfo.display_name}` : villageInfo.village_name}
                          </div>
                          <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>
                            {workshop.location_address}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        className="wd-host-link"
                        onClick={() => onSelectVillage?.(villageInfo.slug || villageInfo.village_id)}
                      >
                        <span>Khám phá {villageInfo.village_name}</span>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </button>
                    </article>
                  )}

                  {/* Right: Artisan Instructor Card */}
                  {artisanInfo && (
                    <article className="wd-host-card">
                      <div className="wd-host-top">
                        <span className="wd-host-badge-blush">NGHỆ NHÂN TRỰC TIẾP DẪN DẮT</span>
                        <span className="wd-host-meta">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <circle cx="12" cy="8" r="6" />
                            <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
                          </svg>
                          <span>Nghệ nhân Ưu tú</span>
                        </span>
                      </div>

                      <div className="wd-artisan-profile-row">
                        <img
                          src={artisanInfo.avatar_url || FALLBACK_AVATAR}
                          alt={artisanInfo.display_name}
                          className="wd-artisan-portrait"
                        />
                        <div>
                          <h3
                            style={{
                              margin: 0,
                              fontFamily: 'var(--font-heading)',
                              fontSize: 23,
                              color: 'var(--color-forest)',
                            }}
                          >
                            {artisanInfo.display_name}
                          </h3>
                          <div
                            style={{
                              fontFamily: 'var(--font-ui)',
                              fontSize: 13.5,
                              fontWeight: 600,
                              color: 'var(--color-clay)',
                              marginTop: 2,
                            }}
                          >
                            {detail?.artisan_lineage || `Nghệ nhân ${artisanInfo.village_name}`}
                          </div>
                          {detail?.artisan_quote && (
                            <p className="wd-artisan-quote">{detail.artisan_quote}</p>
                          )}
                        </div>
                      </div>

                      <div className="wd-artisan-stats-bar">
                        <div>
                          <div style={{ fontSize: 12, color: '#717976' }}>Kinh nghiệm nghề</div>
                          <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--color-forest)' }}>
                            {artisanInfo.experience_years}+ năm
                          </div>
                        </div>
                        <div>
                          <div style={{ fontSize: 12, color: '#717976' }}>Sở trường di sản</div>
                          <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--color-forest)' }}>
                            {detail?.artisan_specialty || workshop.category_name}
                          </div>
                        </div>
                      </div>

                      <p
                        style={{
                          margin: 0,
                          fontSize: 14.5,
                          color: 'var(--color-text-muted)',
                          lineHeight: 1.65,
                        }}
                      >
                        {artisanInfo.bio}
                      </p>

                      <button
                        type="button"
                        className="wd-host-link"
                        onClick={() => setArtisanModalOpen(true)}
                      >
                        <span>Xem hồ sơ &amp; tác phẩm của nghệ nhân</span>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </button>
                    </article>
                  )}
                </div>
              </div>
            </section>

            {/* SECTION 4: Preparation Notes (2x2 Grid) */}
            {detail?.preparation_notes && detail.preparation_notes.length > 0 && (
              <section className="wd-prep-section">
                <div className="wd-container">
                  <div className="pd-section-header">
                    <div>
                      <div className="pd-section-eyebrow">HÀNH TRANG TRẢI NGHIỆM</div>
                      <h2 className="pd-section-title">Thông tin cần biết trước buổi học</h2>
                    </div>
                  </div>

                  <div className="wd-prep-grid">
                    {detail.preparation_notes.map((note, idx) => (
                      <article key={idx} className="wd-prep-card">
                        <div className="wd-prep-icon">{renderPrepIcon(note.icon)}</div>
                        <div>
                          <h3 className="wd-prep-title">{note.title}</h3>
                          <p className="wd-prep-desc">{note.description}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* SECTION 4.5: Verified Workshop Reviews */}
            <ReviewListSection
              workshopId={workshop.workshop_id}
              averageRating={workshop.average_rating}
              reviewCount={workshop.review_count}
              title="Đánh giá trải nghiệm từ học viên"
              emptyHint="Chưa có đánh giá nào cho workshop này. Sau khi hoàn thành buổi học, bạn có thể để lại cảm nhận tại Hồ sơ → Workshop."
            />

            {/* SECTION 5: Related Workshops */}
            {relatedWorkshops.length > 0 && (
              <section className="wd-related-section">
                <div className="wd-container">
                  <div className="pd-section-header">
                    <div>
                      <div className="pd-section-eyebrow">TIẾP NỐI HÀNH TRÌNH</div>
                      <h2 className="pd-section-title">Trải nghiệm tương tự tại làng nghề</h2>
                    </div>
                    <button
                      type="button"
                      className="pd-related-link"
                      onClick={onNavigateToWorkshops}
                    >
                      <span>Xem tất cả workshop</span>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <line x1="5" y1="12" x2="19" y2="12" />
                        <polyline points="12 5 19 12 12 19" />
                      </svg>
                    </button>
                  </div>

                  <div className="wd-related-grid">
                    {relatedWorkshops.map((rel) => (
                      <article key={rel.workshop_id} className="pd-related-card">
                        <div
                          className="pd-related-media"
                          onClick={() => onSelectWorkshop?.(rel.slug || rel.workshop_id)}
                        >
                          <img
                            src={rel.cover_image_url || FALLBACK_IMG}
                            alt={rel.workshop_name}
                            loading="lazy"
                          />
                          <span
                            className="pd-related-village-pill"
                            style={{ top: 12, bottom: 'auto', borderRadius: 9999 }}
                          >
                            {rel.village_name.replace(/^Làng\s+/i, '')}, {rel.village_province}
                          </span>
                        </div>

                        <div className="pd-related-body">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#717976' }}>
                            <span>{formatDurationHours(rel.duration_minutes)}</span>
                            <span>•</span>
                            <span style={{ color: 'var(--color-clay)', fontWeight: 600 }}>
                              {rel.average_rating ? `★ ${rel.average_rating.toFixed(1)}` : 'Chưa có đánh giá'}
                            </span>
                          </div>
                          <h3
                            className="pd-related-title"
                            onClick={() => onSelectWorkshop?.(rel.slug || rel.workshop_id)}
                          >
                            {rel.workshop_name}
                          </h3>
                          <p className="pd-related-desc">{rel.description}</p>

                          <div className="pd-related-footer">
                            <div>
                              <div style={{ fontSize: 11.5, color: '#717976' }}>Học phí trọn gói</div>
                              <span className="pd-related-price">
                                {formatVND(rel.price_per_person)}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="pd-related-btn"
                              onClick={() => onSelectWorkshop?.(rel.slug || rel.workshop_id)}
                            >
                              Xem chi tiết
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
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
          if (sec === 'workshops') {
            onNavigateToWorkshops?.();
          } else if (sec === 'villages') {
            onNavigateToVillages?.();
          } else if (sec === 'products') {
            onNavigateToProducts?.();
          } else {
            onNavigateToExplore?.(sec);
          }
        }}
      />

      <FloatingActionBubbles />

      {/* Gallery Lightbox Modal */}
      <Modal
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        title={workshop?.workshop_name || 'Ảnh tư liệu workshop'}
        maxWidth="920px"
      >
        <img
          src={activeImageUrl || FALLBACK_IMG}
          alt={workshop?.workshop_name || 'Workshop'}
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
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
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
              <button
                type="button"
                className="pd-btn-add-cart"
                style={{ padding: '0 18px' }}
                onClick={() => {
                  setArtisanModalOpen(false);
                  onNavigateToProducts?.();
                }}
              >
                Xem sản phẩm thủ công
              </button>
            </div>
          </div>
        )}
      </Modal>

      {toastMsg && <div className="pd-toast">{toastMsg}</div>}
    </div>
  );
};

export default WorkshopDetailPage;
