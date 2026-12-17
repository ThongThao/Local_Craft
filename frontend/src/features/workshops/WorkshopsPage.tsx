import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import Modal from '@/components/ui/Modal';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import { normalizeVnText, useVnProvinces } from '@/services/api/vnAddress';
import {
  discoveryApi,
  recommendationsApi,
  bookingsApi,
  getAccessToken,
  WorkshopDto,
  CategoryDto,
  VillageDto,
} from '@/services/api';

interface WorkshopsPageProps {
  initialSearch?: string;
  initialVillageId?: number | null;
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectWorkshop?: (slugOrId: string | number) => void;
  onNavigateToLogin?: () => void;
  onNavigateToRegister?: () => void;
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

type SortKey = 'upcoming' | 'price_per_person' | '-price_per_person' | 'duration_minutes' | '-created_at';
type DropdownKey = 'location' | 'category' | 'price' | 'date' | 'sort' | null;

const MAX_PRICE_BOUND = 1500000;
const PRICE_STEP = 50000;
const PAGE_SIZE = 6;

const FALLBACK_IMG =
  'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=900&q=80';

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: 'upcoming', label: 'Sắp diễn ra' },
  { value: 'price_per_person', label: 'Giá thấp đến cao' },
  { value: '-price_per_person', label: 'Giá cao đến thấp' },
  { value: 'duration_minutes', label: 'Thời lượng ngắn nhất' },
  { value: '-created_at', label: 'Mới nhất' },
];

const PRICE_PRESETS: Array<{ label: string; min: number; max: number }> = [
  { label: 'Dưới 300k', min: 0, max: 300000 },
  { label: '300k – 500k', min: 300000, max: 500000 },
  { label: '500k – 1tr', min: 500000, max: 1000000 },
  { label: 'Trên 1tr', min: 1000000, max: MAX_PRICE_BOUND },
];

const formatVND = (amount: string | number): string => {
  const num = Number(amount);
  if (Number.isNaN(num)) return '0đ';
  return `${Math.round(num).toLocaleString('vi-VN')}đ`;
};

const formatCompactPrice = (val: number): string => {
  if (val === 0) return '0đ';
  if (val >= 1000000) {
    const tr = val / 1000000;
    return `${Number.isInteger(tr) ? tr : tr.toFixed(1)}tr`;
  }
  return `${Math.round(val / 1000)}k`;
};

const formatDurationHours = (minutes: number): string => {
  const hrs = minutes / 60;
  return Number.isInteger(hrs) ? `${hrs}.0 giờ` : `${hrs.toFixed(1)} giờ`;
};

const formatSessionDateTime = (iso?: string | null): string => {
  if (!iso) return 'Lịch linh hoạt theo yêu cầu';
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

const getInitials = (name?: string | null): string => {
  if (!name) return 'LC';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

export const WorkshopsPage: React.FC<WorkshopsPageProps> = ({
  initialSearch = '',
  initialVillageId = null,
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onSelectVillage,
  onSelectWorkshop,
  onNavigateToLogin,
  onNavigateToRegister,
  onNavigateToProfile,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [villages, setVillages] = useState<VillageDto[]>([]);
  const [totalCatalogCount, setTotalCatalogCount] = useState<number>(0);

  const [workshops, setWorkshops] = useState<WorkshopDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState<string>(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState<string>(initialSearch);
  const [selectedProvince, setSelectedProvince] = useState<string>('');
  const [provinceFilterQuery, setProvinceFilterQuery] = useState<string>('');
  const { provinces: vnProvinces } = useVnProvinces();
  const [selectedVillageId, setSelectedVillageId] = useState<number | null>(initialVillageId);
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [appliedMinPrice, setAppliedMinPrice] = useState<number>(0);
  const [appliedMaxPrice, setAppliedMaxPrice] = useState<number>(MAX_PRICE_BOUND);
  const [draftMinPrice, setDraftMinPrice] = useState<number>(0);
  const [draftMaxPrice, setDraftMaxPrice] = useState<number>(MAX_PRICE_BOUND);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortKey>('upcoming');

  // UI states
  const [openDropdown, setOpenDropdown] = useState<DropdownKey>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [favoritedIds, setFavoritedIds] = useState<Set<number>>(new Set());
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Booking Modal
  const [activeWorkshop, setActiveWorkshop] = useState<WorkshopDto | null>(null);
  const [isLoadingWorkshopDetail, setIsLoadingWorkshopDetail] = useState<boolean>(false);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [participantCount, setParticipantCount] = useState<number>(1);
  const [specialRequest, setSpecialRequest] = useState<string>('');
  const [isSubmittingBooking, setIsSubmittingBooking] = useState<boolean>(false);

  // Partner CTA Modal
  const [partnerModalOpen, setPartnerModalOpen] = useState<boolean>(false);

  const filterAreaRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3400);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (filterAreaRef.current && !filterAreaRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    Promise.all([
      discoveryApi.getCategories().catch(() => ({ success: false, data: [] as CategoryDto[] })),
      discoveryApi.getVillages().catch(() => ({ success: false, data: [] as VillageDto[] })),
      discoveryApi.getWorkshops().catch(() => ({ success: false, data: [] as WorkshopDto[] })),
    ]).then(([catRes, vilRes, allWsRes]) => {
      if (catRes.success && Array.isArray(catRes.data)) setCategories(catRes.data);
      if (vilRes.success && Array.isArray(vilRes.data)) setVillages(vilRes.data);
      if (allWsRes.success && Array.isArray(allWsRes.data)) setTotalCatalogCount(allWsRes.data.length);
    });

    if (getAccessToken()) {
      recommendationsApi
        .getFavorites()
        .then((res) => {
          if (res.success && Array.isArray(res.data)) {
            const ids = new Set<number>(
              res.data.filter((f) => f.target_type === 'WORKSHOP').map((f) => Number(f.target_id))
            );
            setFavoritedIds(ids);
          }
        })
        .catch(() => {});
    }
  }, [isLoggedIn]);

  const fetchWorkshops = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const params: Parameters<typeof discoveryApi.getWorkshops>[0] = { sort: sortBy };
      if (debouncedSearch) params.search = debouncedSearch;
      if (selectedProvince) params.province = selectedProvince;
      if (selectedVillageId) params.village_id = selectedVillageId;
      if (selectedCategory) params.category = selectedCategory;
      if (appliedMinPrice > 0) params.min_price = appliedMinPrice;
      if (appliedMaxPrice < MAX_PRICE_BOUND) params.max_price = appliedMaxPrice;
      if (selectedDate) params.date = selectedDate;

      const res = await discoveryApi.getWorkshops(params);
      if (res.success && Array.isArray(res.data)) {
        setWorkshops(res.data);
      } else {
        setWorkshops([]);
        setLoadError(res.message || 'Không thể tải danh sách workshop.');
      }
    } catch (err: any) {
      setWorkshops([]);
      setLoadError(err?.message || 'Đã có lỗi xảy ra khi tải danh sách workshop.');
    } finally {
      setIsLoading(false);
    }
  }, [
    debouncedSearch,
    selectedProvince,
    selectedVillageId,
    selectedCategory,
    appliedMinPrice,
    appliedMaxPrice,
    selectedDate,
    sortBy,
  ]);

  useEffect(() => {
    fetchWorkshops();
    setCurrentPage(1);
  }, [fetchWorkshops]);

  // Official 34 provinces/cities from OpenAdminData Vietnam API (fallback to backend villages)
  const provinceOptions = useMemo(() => {
    if (vnProvinces.length > 0) {
      return vnProvinces.map((p) => p.name_local);
    }
    const set = new Set<string>();
    villages.forEach((v) => {
      if (v.province) set.add(v.province);
    });
    return Array.from(set);
  }, [vnProvinces, villages]);

  const filteredProvinceOptions = useMemo(() => {
    const q = normalizeVnText(provinceFilterQuery);
    if (!q) return provinceOptions;
    return provinceOptions.filter((prov) => normalizeVnText(prov).includes(q));
  }, [provinceOptions, provinceFilterQuery]);

  const totalPages = Math.max(1, Math.ceil(workshops.length / PAGE_SIZE));
  const paginatedWorkshops = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return workshops.slice(start, start + PAGE_SIZE);
  }, [workshops, currentPage]);

  const startIndex = workshops.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(currentPage * PAGE_SIZE, workshops.length);

  const selectedCategoryObj = categories.find((c) => c.slug === selectedCategory);
  const selectedVillageObj = villages.find((v) => v.village_id === selectedVillageId);
  const hasPriceFilter = appliedMinPrice > 0 || appliedMaxPrice < MAX_PRICE_BOUND;

  const priceTriggerText = useMemo(() => {
    if (!hasPriceFilter) return 'Tất cả mức giá';
    if (appliedMinPrice > 0 && appliedMaxPrice < MAX_PRICE_BOUND) {
      return `${formatCompactPrice(appliedMinPrice)} – ${formatCompactPrice(appliedMaxPrice)}`;
    }
    if (appliedMinPrice > 0) return `Từ ${formatCompactPrice(appliedMinPrice)}`;
    return `Đến ${formatCompactPrice(appliedMaxPrice)}`;
  }, [hasPriceFilter, appliedMinPrice, appliedMaxPrice]);

  const activeFiltersCount =
    (selectedProvince ? 1 : 0) +
    (selectedVillageId ? 1 : 0) +
    (selectedCategory ? 1 : 0) +
    (hasPriceFilter ? 1 : 0) +
    (selectedDate ? 1 : 0) +
    (debouncedSearch ? 1 : 0);

  const handleClearAllFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setSelectedProvince('');
    setSelectedVillageId(null);
    setSelectedCategory('');
    setAppliedMinPrice(0);
    setAppliedMaxPrice(MAX_PRICE_BOUND);
    setDraftMinPrice(0);
    setDraftMaxPrice(MAX_PRICE_BOUND);
    setSelectedDate('');
    setSortBy('upcoming');
  };

  const handleApplyPrice = () => {
    const safeMin = Math.max(0, Math.min(draftMinPrice, MAX_PRICE_BOUND));
    const safeMax = Math.max(safeMin, Math.min(draftMaxPrice, MAX_PRICE_BOUND));
    setAppliedMinPrice(safeMin);
    setAppliedMaxPrice(safeMax);
    setDraftMinPrice(safeMin);
    setDraftMaxPrice(safeMax);
    setOpenDropdown(null);
  };

  const handleResetPrice = () => {
    setDraftMinPrice(0);
    setDraftMaxPrice(MAX_PRICE_BOUND);
    setAppliedMinPrice(0);
    setAppliedMaxPrice(MAX_PRICE_BOUND);
    setOpenDropdown(null);
  };

  const handleToggleFavorite = async (e: React.MouseEvent, workshopId: number) => {
    e.stopPropagation();
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để lưu workshop yêu thích.');
      onNavigateToLogin?.();
      return;
    }
    const alreadyFav = favoritedIds.has(workshopId);
    try {
      const res = await recommendationsApi.toggleFavorite('WORKSHOP', workshopId);
      if (res.success) {
        setFavoritedIds((prev) => {
          const next = new Set(prev);
          if (alreadyFav) next.delete(workshopId);
          else next.add(workshopId);
          return next;
        });
        showToast(alreadyFav ? 'Đã bỏ lưu workshop.' : 'Đã lưu workshop vào danh sách yêu thích.');
      }
    } catch {
      showToast('Không thể cập nhật yêu thích.');
    }
  };

  const handleOpenBookingModal = async (ws: WorkshopDto) => {
    if (onSelectWorkshop) {
      onSelectWorkshop(ws.slug || ws.workshop_id);
      return;
    }
    setActiveWorkshop(ws);
    setSelectedSessionId(null);
    setParticipantCount(ws.min_participants || 1);
    setSpecialRequest('');
    setIsLoadingWorkshopDetail(true);
    try {
      const res = await discoveryApi.getWorkshopDetail(ws.workshop_id);
      if (res.success && res.data) {
        setActiveWorkshop(res.data);
        const firstOpen = res.data.sessions?.find(
          (s) => s.status === 'OPEN' && s.remaining_seats > 0
        );
        if (firstOpen) setSelectedSessionId(firstOpen.session_id);
      }
    } catch {
      // keep preview data
    } finally {
      setIsLoadingWorkshopDetail(false);
    }
  };

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkshop) return;
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để đặt chỗ trải nghiệm workshop.');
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
        fetchWorkshops();
      } else {
        showToast(res.message || 'Không thể hoàn tất đặt chỗ.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Đã có lỗi khi đặt lịch workshop.');
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'workshops') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (section === 'villages') {
      onNavigateToVillages?.();
    } else if (section === 'products') {
      onNavigateToProducts?.();
    } else {
      onNavigateToExplore?.(section);
    }
  };

  const openSessions = useMemo(() => {
    if (!activeWorkshop?.sessions) return [];
    return activeWorkshop.sessions.filter((s) => s.status === 'OPEN');
  }, [activeWorkshop]);

  const selectedSession = openSessions.find((s) => s.session_id === selectedSessionId);
  const bookingUnitPrice = selectedSession
    ? Number(selectedSession.price_per_person)
    : Number(activeWorkshop?.price_per_person || 0);

  const sliderMinPercent = (draftMinPrice / MAX_PRICE_BOUND) * 100;
  const sliderMaxPercent = (draftMaxPrice / MAX_PRICE_BOUND) * 100;

  return (
    <div className="workshops-page">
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
        onOpenSearch={() => {
          const el = document.getElementById('workshops-search-input');
          el?.focus();
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
        onNavigateSection={handleNavbarSection}
      />

      <main className="workshops-main">
        {/* Unified Full-Bleed Hero Band with Filter Card Inside */}
        <section className="workshops-hero-section">
          <div className="workshops-hero-inner">
            <nav className="workshops-breadcrumb" aria-label="Breadcrumb">
              <button type="button" className="workshops-breadcrumb-link" onClick={onBackToHome}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 10.5L12 3l9 7.5" />
                  <path d="M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10" />
                </svg>
                Trang chủ
              </button>
              <span className="workshops-breadcrumb-sep">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
              <button
                type="button"
                className="workshops-breadcrumb-link"
                onClick={() => onNavigateToExplore?.('explore')}
              >
                Khám phá
              </button>
              <span className="workshops-breadcrumb-sep">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
              <span className="workshops-breadcrumb-current">Workshop</span>
            </nav>

            <div className="workshops-hero-row">
              <div className="workshops-hero-copy">
                <div className="workshops-eyebrow-pill">
                  <span className="workshops-eyebrow-dot" />
                  <span>KHÔNG GIAN TRẢI NGHIỆM BẢN ĐỊA</span>
                </div>
                <h1 className="workshops-hero-title">Trải nghiệm workshop</h1>
                <p className="workshops-hero-subtitle">
                  Tự tay sáng tạo và khám phá tinh hoa thủ công Việt Nam — học hỏi từ các nghệ nhân
                  bậc thầy và mang tác phẩm độc bản của chính bạn về nhà.
                </p>
              </div>

              <div className="workshops-hero-stats">
                <div className="workshops-stat-card">
                  <div className="workshops-stat-icon mint">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" />
                      <line x1="16" y1="2" x2="16" y2="6" />
                      <line x1="8" y1="2" x2="8" y2="6" />
                      <line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <span className="workshops-stat-num">
                      {totalCatalogCount > 0 ? `${totalCatalogCount}+` : '—'}
                    </span>
                    <span className="workshops-stat-label">Workshop đang mở</span>
                  </div>
                </div>

                <div className="workshops-stat-card">
                  <div className="workshops-stat-icon blush">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <span className="workshops-stat-num clay">100%</span>
                    <span className="workshops-stat-label">Nghệ nhân trực tiếp</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Filter Card inside Hero Section */}
            <div className="workshops-filter-card" ref={filterAreaRef}>
              <div className="workshops-filter-top-row">
                {/* Search */}
                <div className="workshops-search-box">
                  <span className="products-search-icon">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                  </span>
                  <input
                    id="workshops-search-input"
                    type="text"
                    className="products-search-input"
                    placeholder="Tìm tên workshop, Bát Tràng, Thủy Xuân, nghệ nhân..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                  />
                  {searchInput && (
                    <button
                      type="button"
                      className="products-search-clear"
                      onClick={() => {
                        setSearchInput('');
                        setDebouncedSearch('');
                      }}
                      aria-label="Xóa từ khóa"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* Location Dropdown */}
                <div className="workshops-dropdown-wrap">
                  <button
                    type="button"
                    className={`workshops-filter-trigger ${selectedProvince ? 'has-value' : ''} ${
                      openDropdown === 'location' ? 'is-open' : ''
                    }`}
                    onClick={() =>
                      setOpenDropdown((prev) => (prev === 'location' ? null : 'location'))
                    }
                  >
                    <span className="workshops-trigger-icon">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                    </span>
                    <span className="workshops-trigger-text">
                      <span className="workshops-trigger-label">Địa điểm</span>
                      <span className="workshops-trigger-value">
                        {selectedProvince || 'Tất cả tỉnh thành'}
                      </span>
                    </span>
                    <span className="products-trigger-chevron">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  {openDropdown === 'location' && (
                    <div className="products-popover">
                      <div className="vn-filter-search-wrap">
                        <input
                          type="text"
                          className="vn-filter-search-input"
                          placeholder="Tìm nhanh 34 tỉnh / thành phố..."
                          value={provinceFilterQuery}
                          onChange={(e) => setProvinceFilterQuery(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </div>
                      <div className="vn-filter-scroll-list">
                        <button
                          type="button"
                          className={`products-popover-option ${!selectedProvince ? 'selected' : ''}`}
                          onClick={() => {
                            setSelectedProvince('');
                            setProvinceFilterQuery('');
                            setOpenDropdown(null);
                          }}
                        >
                          <span>Tất cả tỉnh thành</span>
                          {!selectedProvince && <span>✓</span>}
                        </button>
                        {filteredProvinceOptions.length === 0 ? (
                          <div className="vn-select-empty">Không tìm thấy tỉnh / thành phố</div>
                        ) : (
                          filteredProvinceOptions.map((prov) => (
                            <button
                              key={prov}
                              type="button"
                              className={`products-popover-option ${
                                selectedProvince === prov ? 'selected' : ''
                              }`}
                              onClick={() => {
                                setSelectedProvince(prov);
                                setProvinceFilterQuery('');
                                setOpenDropdown(null);
                              }}
                            >
                              <span>{prov}</span>
                              {selectedProvince === prov && <span>✓</span>}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Craft Category Dropdown */}
                <div className="workshops-dropdown-wrap">
                  <button
                    type="button"
                    className={`workshops-filter-trigger ${selectedCategory ? 'has-value' : ''} ${
                      openDropdown === 'category' ? 'is-open' : ''
                    }`}
                    onClick={() =>
                      setOpenDropdown((prev) => (prev === 'category' ? null : 'category'))
                    }
                  >
                    <span className="workshops-trigger-icon">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <polygon points="12 2 2 7 12 12 22 7 12 2" />
                        <polyline points="2 17 12 22 22 17" />
                        <polyline points="2 12 12 17 22 12" />
                      </svg>
                    </span>
                    <span className="workshops-trigger-text">
                      <span className="workshops-trigger-label">Loại hình</span>
                      <span className="workshops-trigger-value">
                        {selectedCategoryObj ? selectedCategoryObj.category_name : 'Tất cả ngành nghề'}
                      </span>
                    </span>
                    <span className="products-trigger-chevron">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  {openDropdown === 'category' && (
                    <div className="products-popover">
                      <button
                        type="button"
                        className={`products-popover-option ${!selectedCategory ? 'selected' : ''}`}
                        onClick={() => {
                          setSelectedCategory('');
                          setOpenDropdown(null);
                        }}
                      >
                        <span>Tất cả ngành nghề</span>
                        {!selectedCategory && <span>✓</span>}
                      </button>
                      {categories.map((cat) => (
                        <button
                          key={cat.category_id}
                          type="button"
                          className={`products-popover-option ${
                            selectedCategory === cat.slug ? 'selected' : ''
                          }`}
                          onClick={() => {
                            setSelectedCategory(cat.slug);
                            setOpenDropdown(null);
                          }}
                        >
                          <span>{cat.category_name}</span>
                          {selectedCategory === cat.slug && <span>✓</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Dual-thumb Price Slider Dropdown */}
                <div className="workshops-dropdown-wrap">
                  <button
                    type="button"
                    className={`workshops-filter-trigger ${hasPriceFilter ? 'has-value' : ''} ${
                      openDropdown === 'price' ? 'is-open' : ''
                    }`}
                    onClick={() => {
                      if (openDropdown !== 'price') {
                        setDraftMinPrice(appliedMinPrice);
                        setDraftMaxPrice(appliedMaxPrice);
                        setOpenDropdown('price');
                      } else {
                        setOpenDropdown(null);
                      }
                    }}
                  >
                    <span className="workshops-trigger-icon">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M14.5 9.5a2.5 2.5 0 0 0-5 0c0 2 5 1.5 5 4a2.5 2.5 0 0 1-5 0" />
                        <line x1="12" y1="6" x2="12" y2="18" />
                      </svg>
                    </span>
                    <span className="workshops-trigger-text">
                      <span className="workshops-trigger-label">Mức giá</span>
                      <span className="workshops-trigger-value">{priceTriggerText}</span>
                    </span>
                    <span className="products-trigger-chevron">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  {openDropdown === 'price' && (
                    <div className="products-popover align-right products-price-popover">
                      <div className="products-price-header">
                        <span className="products-price-title">Ngân sách / người</span>
                        <span className="products-price-summary">
                          {formatCompactPrice(draftMinPrice)} – {formatCompactPrice(draftMaxPrice)}
                        </span>
                      </div>

                      <div className="products-slider-track-wrap">
                        <div className="products-slider-track">
                          <div
                            className="products-slider-fill"
                            style={{
                              left: `${sliderMinPercent}%`,
                              right: `${100 - sliderMaxPercent}%`,
                            }}
                          />
                        </div>
                        <input
                          type="range"
                          className="products-range-input"
                          min={0}
                          max={MAX_PRICE_BOUND}
                          step={PRICE_STEP}
                          value={draftMinPrice}
                          onChange={(e) =>
                            setDraftMinPrice(Math.min(Number(e.target.value), draftMaxPrice - PRICE_STEP))
                          }
                        />
                        <input
                          type="range"
                          className="products-range-input"
                          min={0}
                          max={MAX_PRICE_BOUND}
                          step={PRICE_STEP}
                          value={draftMaxPrice}
                          onChange={(e) =>
                            setDraftMaxPrice(Math.max(Number(e.target.value), draftMinPrice + PRICE_STEP))
                          }
                        />
                      </div>

                      <div className="products-price-inputs">
                        <div className="products-price-field">
                          <label htmlFor="ws-min-price">Tối thiểu (đ)</label>
                          <input
                            id="ws-min-price"
                            type="number"
                            min={0}
                            max={MAX_PRICE_BOUND}
                            step={PRICE_STEP}
                            value={draftMinPrice}
                            onChange={(e) => setDraftMinPrice(Math.max(0, Number(e.target.value) || 0))}
                          />
                        </div>
                        <span style={{ color: '#717976', paddingTop: 18 }}>–</span>
                        <div className="products-price-field">
                          <label htmlFor="ws-max-price">Tối đa (đ)</label>
                          <input
                            id="ws-max-price"
                            type="number"
                            min={0}
                            max={MAX_PRICE_BOUND}
                            step={PRICE_STEP}
                            value={draftMaxPrice}
                            onChange={(e) =>
                              setDraftMaxPrice(
                                Math.min(MAX_PRICE_BOUND, Math.max(0, Number(e.target.value) || 0))
                              )
                            }
                          />
                        </div>
                      </div>

                      <div className="products-price-presets">
                        {PRICE_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            className={`products-price-preset-btn ${
                              draftMinPrice === preset.min && draftMaxPrice === preset.max
                                ? 'active'
                                : ''
                            }`}
                            onClick={() => {
                              setDraftMinPrice(preset.min);
                              setDraftMaxPrice(preset.max);
                            }}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div className="products-price-actions">
                        <button
                          type="button"
                          className="products-price-reset"
                          onClick={handleResetPrice}
                        >
                          Đặt lại
                        </button>
                        <button
                          type="button"
                          className="products-price-apply"
                          onClick={handleApplyPrice}
                        >
                          Áp dụng
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Date Picker Dropdown */}
                <div className="workshops-dropdown-wrap">
                  <button
                    type="button"
                    className={`workshops-filter-trigger ${selectedDate ? 'has-value' : ''} ${
                      openDropdown === 'date' ? 'is-open' : ''
                    }`}
                    onClick={() => setOpenDropdown((prev) => (prev === 'date' ? null : 'date'))}
                  >
                    <span className="workshops-trigger-icon">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <rect x="3" y="4" width="18" height="18" rx="2" />
                        <line x1="16" y1="2" x2="16" y2="6" />
                        <line x1="8" y1="2" x2="8" y2="6" />
                        <line x1="3" y1="10" x2="21" y2="10" />
                      </svg>
                    </span>
                    <span className="workshops-trigger-text">
                      <span className="workshops-trigger-label">Lịch trải nghiệm</span>
                      <span className="workshops-trigger-value">
                        {selectedDate
                          ? new Date(`${selectedDate}T00:00:00`).toLocaleDateString('vi-VN')
                          : 'Chọn ngày'}
                      </span>
                    </span>
                    <span className="products-trigger-chevron">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  {openDropdown === 'date' && (
                    <div className="products-popover align-right workshops-date-popover">
                      <div className="products-price-header" style={{ marginBottom: 8 }}>
                        <span className="products-price-title">Tìm lịch từ ngày</span>
                      </div>
                      <input
                        type="date"
                        className="workshops-date-input"
                        min={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`}
                        value={selectedDate}
                        onChange={(e) => {
                          setSelectedDate(e.target.value);
                          setOpenDropdown(null);
                        }}
                      />
                      <div className="products-price-actions">
                        <button
                          type="button"
                          className="products-price-reset"
                          onClick={() => {
                            setSelectedDate('');
                            setOpenDropdown(null);
                          }}
                        >
                          Xóa ngày
                        </button>
                        <button
                          type="button"
                          className="products-price-apply"
                          onClick={() => {
                            const now = new Date();
                            const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                            setSelectedDate(today);
                            setOpenDropdown(null);
                          }}
                        >
                          Hôm nay
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Row: Active Chips + Sort + Grid/List Toggle */}
              <div className="workshops-filter-bottom-row">
                <div className="workshops-active-chips">
                  {activeFiltersCount > 0 ? (
                    <>
                      <span className="workshops-chips-label">Bộ lọc đang chọn:</span>
                      {selectedProvince && (
                        <span className="products-filter-chip">
                          Địa điểm: {selectedProvince}
                          <button
                            type="button"
                            className="products-chip-remove"
                            onClick={() => setSelectedProvince('')}
                          >
                            ×
                          </button>
                        </span>
                      )}
                      {selectedVillageObj && (
                        <span className="products-filter-chip">
                          Làng nghề: {selectedVillageObj.village_name}
                          <button
                            type="button"
                            className="products-chip-remove"
                            onClick={() => setSelectedVillageId(null)}
                          >
                            ×
                          </button>
                        </span>
                      )}
                      {selectedCategoryObj && (
                        <span className="products-filter-chip">
                          Loại hình: {selectedCategoryObj.category_name}
                          <button
                            type="button"
                            className="products-chip-remove"
                            onClick={() => setSelectedCategory('')}
                          >
                            ×
                          </button>
                        </span>
                      )}
                      {hasPriceFilter && (
                        <span className="products-filter-chip">
                          Giá: {formatCompactPrice(appliedMinPrice)} – {formatCompactPrice(appliedMaxPrice)}
                          <button
                            type="button"
                            className="products-chip-remove"
                            onClick={handleResetPrice}
                          >
                            ×
                          </button>
                        </span>
                      )}
                      {selectedDate && (
                        <span className="products-filter-chip">
                          Từ ngày: {new Date(`${selectedDate}T00:00:00`).toLocaleDateString('vi-VN')}
                          <button
                            type="button"
                            className="products-chip-remove"
                            onClick={() => setSelectedDate('')}
                          >
                            ×
                          </button>
                        </span>
                      )}
                      {debouncedSearch && (
                        <span className="products-filter-chip">
                          Từ khóa: “{debouncedSearch}”
                          <button
                            type="button"
                            className="products-chip-remove"
                            onClick={() => {
                              setSearchInput('');
                              setDebouncedSearch('');
                            }}
                          >
                            ×
                          </button>
                        </span>
                      )}
                      <button
                        type="button"
                        className="products-clear-all-btn"
                        onClick={handleClearAllFilters}
                      >
                        Xóa tất cả bộ lọc
                      </button>
                    </>
                  ) : (
                    <span className="workshops-chips-label">
                      Chọn địa điểm, loại hình, mức giá hoặc ngày mong muốn để lọc lịch workshop phù hợp.
                    </span>
                  )}
                </div>

                <div className="workshops-right-controls">
                  <div className="workshops-dropdown-wrap">
                    <button
                      type="button"
                      className={`products-sort-trigger ${openDropdown === 'sort' ? 'is-open' : ''}`}
                      onClick={() => setOpenDropdown((prev) => (prev === 'sort' ? null : 'sort'))}
                    >
                      <span>
                        Sắp xếp: {SORT_OPTIONS.find((s) => s.value === sortBy)?.label}
                      </span>
                      <span className="products-trigger-chevron">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </span>
                    </button>

                    {openDropdown === 'sort' && (
                      <div className="products-popover align-right" style={{ minWidth: 210 }}>
                        {SORT_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            className={`products-popover-option ${sortBy === opt.value ? 'selected' : ''}`}
                            onClick={() => {
                              setSortBy(opt.value);
                              setOpenDropdown(null);
                            }}
                          >
                            <span>{opt.label}</span>
                            {sortBy === opt.value && <span>✓</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="products-view-toggle" role="group" aria-label="Chế độ hiển thị">
                    <button
                      type="button"
                      className={`products-view-btn ${viewMode === 'grid' ? 'active' : ''}`}
                      onClick={() => setViewMode('grid')}
                      title="Dạng lưới"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <rect x="3" y="3" width="7" height="7" rx="1" />
                        <rect x="14" y="3" width="7" height="7" rx="1" />
                        <rect x="3" y="14" width="7" height="7" rx="1" />
                        <rect x="14" y="14" width="7" height="7" rx="1" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className={`products-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                      onClick={() => setViewMode('list')}
                      title="Dạng danh sách"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                        <line x1="8" y1="6" x2="21" y2="6" />
                        <line x1="8" y1="12" x2="21" y2="12" />
                        <line x1="8" y1="18" x2="21" y2="18" />
                        <circle cx="4" cy="6" r="1" fill="currentColor" />
                        <circle cx="4" cy="12" r="1" fill="currentColor" />
                        <circle cx="4" cy="18" r="1" fill="currentColor" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Main Content Container */}
        <div className="workshops-container">
          {/* Results Summary Bar */}
          <div className="workshops-results-bar">
            <div className="workshops-results-text">
              Hiển thị <strong>{workshops.length} workshop</strong> phù hợp với trải nghiệm di sản
              của bạn
            </div>
            <div className="workshops-commitment">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#984628" strokeWidth="2.2">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <polyline points="9 12 11 14 15 10" />
              </svg>
              <span>Cam kết bảo tồn bản sắc và hỗ trợ trực tiếp nghệ nhân</span>
            </div>
          </div>

          {/* Grid / Skeleton / Empty */}
          {isLoading ? (
            <div className="workshops-grid">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="product-skeleton-card">
                  <div className="product-skeleton-media" />
                  <div className="product-skeleton-body">
                    <div className="product-skeleton-line" style={{ width: '85%', height: 20 }} />
                    <div className="product-skeleton-line" style={{ width: '65%' }} />
                    <div className="product-skeleton-line" style={{ width: '72%' }} />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="products-empty-state">
              <h3 className="products-empty-title">Không thể tải danh sách workshop</h3>
              <p className="products-empty-desc">{loadError}</p>
              <button type="button" className="products-empty-reset-btn" onClick={fetchWorkshops}>
                Thử tải lại
              </button>
            </div>
          ) : paginatedWorkshops.length === 0 ? (
            <div className="products-empty-state">
              <h3 className="products-empty-title">Chưa tìm thấy workshop phù hợp</h3>
              <p className="products-empty-desc">
                Thử mở rộng khu vực, điều chỉnh ngân sách hoặc chọn ngày khác để khám phá thêm các
                lớp trải nghiệm nghệ nhân đang mở.
              </p>
              <button
                type="button"
                className="products-empty-reset-btn"
                onClick={handleClearAllFilters}
              >
                Xóa tất cả bộ lọc
              </button>
            </div>
          ) : (
            <div className={`workshops-grid ${viewMode === 'list' ? 'list-view' : ''}`}>
              {paginatedWorkshops.map((ws) => {
                const isFav = favoritedIds.has(ws.workshop_id);
                const imgSrc = ws.cover_image_url || FALLBACK_IMG;
                const villageShort = [ws.village_name.replace(/^Làng\s+/i, ''), ws.village_province]
                  .filter(Boolean)
                  .join(' · ');
                const ratingText = ws.average_rating ? ws.average_rating.toFixed(1) : 'Chưa có đánh giá';
                const reviewText = ws.review_count ? `(${ws.review_count})` : '';

                return (
                  <article key={ws.workshop_id} className="workshop-card">
                    <div
                      className="workshop-card-media"
                      onClick={() => handleOpenBookingModal(ws)}
                    >
                      <img
                        src={imgSrc}
                        alt={ws.workshop_name}
                        className="workshop-card-img"
                        loading="lazy"
                      />
                      <div className="workshop-card-gradient" />

                      <div className="workshop-card-top-badges">
                        <button
                          type="button"
                          className="workshop-village-pill"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectVillage?.(ws.village_slug || ws.village);
                          }}
                          title="Xem chi tiết làng nghề"
                        >
                          {villageShort}
                        </button>
                        {ws.category_name && (
                          <span className="workshop-cat-pill">{ws.category_name}</span>
                        )}
                      </div>

                      <button
                        type="button"
                        className={`product-card-fav-btn ${isFav ? 'active' : ''}`}
                        onClick={(e) => handleToggleFavorite(e, ws.workshop_id)}
                        aria-label="Lưu workshop yêu thích"
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill={isFav ? 'currentColor' : 'none'}
                          stroke="currentColor"
                          strokeWidth="2.1"
                        >
                          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                      </button>

                      <div className="workshop-card-bottom-overlay">
                        <div className="workshop-artisan-chip">
                          <span className="workshop-artisan-avatar">
                            {ws.artisan_avatar ? (
                              <img src={ws.artisan_avatar} alt={ws.artisan_name || 'Nghệ nhân'} />
                            ) : (
                              getInitials(ws.artisan_name || ws.village_name)
                            )}
                          </span>
                          <span className="workshop-artisan-name">
                            {ws.artisan_name || ws.village_name}
                          </span>
                        </div>

                        <span className="workshop-rating-badge">
                          ★ {ratingText} <span>{reviewText}</span>
                        </span>
                      </div>
                    </div>

                    <div className="workshop-card-body">
                      <h3
                        className="workshop-card-title"
                        onClick={() => handleOpenBookingModal(ws)}
                      >
                        {ws.workshop_name}
                      </h3>

                      <div className="workshop-meta-list">
                        <div className="workshop-meta-row">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle cx="12" cy="12" r="10" />
                            <polyline points="12 6 12 12 16 14" />
                          </svg>
                          <span>{formatDurationHours(ws.duration_minutes)} học tập và tạo tác</span>
                        </div>

                        <div className="workshop-meta-row">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                            <circle cx="9" cy="7" r="4" />
                            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                          </svg>
                          <span>
                            Nhóm nhỏ tối đa {ws.max_capacity || 10} người
                            {typeof ws.remaining_seats === 'number' && ws.remaining_seats > 0
                              ? ` (còn ${ws.remaining_seats} chỗ)`
                              : ''}
                          </span>
                        </div>

                        <div className="workshop-meta-row">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect x="3" y="4" width="18" height="18" rx="2" />
                            <line x1="16" y1="2" x2="16" y2="6" />
                            <line x1="8" y1="2" x2="8" y2="6" />
                            <line x1="3" y1="10" x2="21" y2="10" />
                          </svg>
                          <span>Suất gần nhất: {formatSessionDateTime(ws.next_session_at)}</span>
                        </div>
                      </div>

                      <div className="workshop-card-footer">
                        <div>
                          <div className="workshop-price-line">
                            <span className="workshop-price-num">
                              {formatVND(ws.price_per_person)}
                            </span>
                            <span className="workshop-price-unit">/ người</span>
                          </div>
                          <div className="workshop-include-note">
                            Đã bao gồm nguyên liệu &amp; thành phẩm mang về
                          </div>
                        </div>

                        <button
                          type="button"
                          className="workshop-book-btn"
                          onClick={() => handleOpenBookingModal(ws)}
                        >
                          <span>Đặt chỗ</span>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                            <line x1="5" y1="12" x2="19" y2="12" />
                            <polyline points="12 5 19 12 12 19" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {workshops.length > 0 && (
            <div className="products-pagination">
              <div className="products-pagination-info">
                Hiển thị <strong>{startIndex} - {endIndex}</strong> trong tổng số{' '}
                <strong>{workshops.length}</strong> workshop
              </div>

              <div className="products-pagination-controls">
                <button
                  type="button"
                  className="products-page-btn"
                  disabled={currentPage <= 1}
                  onClick={() => {
                    setCurrentPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 320, behavior: 'smooth' });
                  }}
                >
                  ‹ Trước
                </button>
                {Array.from({ length: totalPages }).map((_, idx) => {
                  const num = idx + 1;
                  return (
                    <button
                      key={num}
                      type="button"
                      className={`products-page-btn ${currentPage === num ? 'active' : ''}`}
                      onClick={() => {
                        setCurrentPage(num);
                        window.scrollTo({ top: 320, behavior: 'smooth' });
                      }}
                    >
                      {num}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="products-page-btn"
                  disabled={currentPage >= totalPages}
                  onClick={() => {
                    setCurrentPage((p) => Math.min(totalPages, p + 1));
                    window.scrollTo({ top: 320, behavior: 'smooth' });
                  }}
                >
                  Sau ›
                </button>
              </div>
            </div>
          )}

          {/* Bottom Mission CTA Banner */}
          <section className="workshops-mission-banner">
            <div className="products-banner-glow-1" />
            <div className="products-banner-glow-2" />
            <div className="workshops-mission-inner">
              <div className="workshops-mission-copy">
                <div className="workshops-mission-pill">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
                  </svg>
                  <span>SỨ MỆNH LOCALCRAFT</span>
                </div>
                <h2 className="workshops-mission-title">
                  Chạm tay vào di sản — Học nghề từ trái tim người thợ Việt
                </h2>
                <p className="workshops-mission-desc">
                  Mỗi buổi workshop không chỉ là giờ học kỹ năng, mà là hành trình đối thoại trực
                  tiếp giữa du khách và các bậc thầy thủ công, cùng gìn giữ tri thức bản địa trường
                  tồn theo năm tháng.
                </p>
              </div>

              <button
                type="button"
                className="workshops-mission-cta"
                onClick={() => setPartnerModalOpen(true)}
              >
                <span>Đăng ký mở workshop cho làng nghề</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </button>
            </div>
          </section>
        </div>
      </main>

      <Footer
        onBackToHome={onBackToHome}
        onNavigateSection={(sec) => {
          if (sec === 'workshops') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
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

      {/* Workshop Detail & Booking Modal */}
      <Modal
        isOpen={Boolean(activeWorkshop)}
        onClose={() => setActiveWorkshop(null)}
        title={activeWorkshop?.workshop_name || 'Đặt lịch trải nghiệm workshop'}
        maxWidth="680px"
      >
        {activeWorkshop && (
          <form className="pd-order-form" onSubmit={handleSubmitBooking}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
              <img
                src={activeWorkshop.cover_image_url || FALLBACK_IMG}
                alt={activeWorkshop.workshop_name}
                style={{ width: 112, height: 86, borderRadius: 12, objectFit: 'cover' }}
              />
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--color-clay)' }}>
                  {activeWorkshop.village_name} · {activeWorkshop.village_province}
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--color-text-muted)', marginTop: 4 }}>
                  {activeWorkshop.location_address}
                </div>
                <div style={{ fontSize: 13, color: 'var(--color-forest)', fontWeight: 600, marginTop: 4 }}>
                  Thời lượng: {formatDurationHours(activeWorkshop.duration_minutes)} · Nghệ nhân:{' '}
                  {activeWorkshop.artisan_name || activeWorkshop.village_name}
                </div>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: 14, color: 'var(--color-text-muted)', lineHeight: 1.6 }}>
              {activeWorkshop.description}
            </p>

            <div>
              <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--color-forest)', marginBottom: 8 }}>
                Chọn khung giờ trải nghiệm đang mở
              </div>
              {isLoadingWorkshopDetail ? (
                <p style={{ fontSize: 13, color: '#717976' }}>Đang tải lịch workshop...</p>
              ) : openSessions.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--color-clay)' }}>
                  Hiện chưa có suất mở cố định — bạn vẫn có thể gửi yêu cầu đặt lịch riêng.
                </p>
              ) : (
                <div className="workshop-session-list">
                  {openSessions.map((ses) => (
                    <button
                      key={ses.session_id}
                      type="button"
                      disabled={ses.remaining_seats <= 0}
                      className={`workshop-session-option ${
                        selectedSessionId === ses.session_id ? 'active' : ''
                      }`}
                      onClick={() => setSelectedSessionId(ses.session_id)}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--color-forest)' }}>
                          {formatSessionDateTime(ses.start_at)}
                        </div>
                        <div style={{ fontSize: 12, color: '#717976' }}>
                          Còn {ses.remaining_seats}/{ses.capacity} chỗ trống
                        </div>
                      </div>
                      <div style={{ fontWeight: 700, color: 'var(--color-clay)', fontSize: 14.5 }}>
                        {formatVND(ses.price_per_person)}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--color-forest)', marginBottom: 6 }}>
                  Số người tham gia
                </div>
                <div className="pd-qty-stepper">
                  <button
                    type="button"
                    className="pd-qty-btn"
                    onClick={() =>
                      setParticipantCount((c) => Math.max(activeWorkshop.min_participants || 1, c - 1))
                    }
                  >
                    −
                  </button>
                  <span className="pd-qty-val">{participantCount}</span>
                  <button
                    type="button"
                    className="pd-qty-btn"
                    onClick={() =>
                      setParticipantCount((c) =>
                        selectedSession
                          ? Math.min(selectedSession.remaining_seats, c + 1)
                          : c + 1
                      )
                    }
                  >
                    +
                  </button>
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 12, color: '#717976' }}>Tổng chi phí dự kiến</div>
                <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--color-clay)', fontFamily: 'var(--font-heading)' }}>
                  {formatVND(bookingUnitPrice * participantCount)}
                </div>
              </div>
            </div>

            <div className="pd-form-field">
              <label htmlFor="ws-special-req">Ghi chú cho nghệ nhân (tùy chọn)</label>
              <textarea
                id="ws-special-req"
                rows={2}
                value={specialRequest}
                onChange={(e) => setSpecialRequest(e.target.value)}
                placeholder="Ví dụ: Đi cùng trẻ em, cần hỗ trợ tiếng Anh..."
              />
            </div>

            <button
              type="submit"
              className="pd-btn-buy-now"
              disabled={isSubmittingBooking}
              style={{ width: '100%' }}
            >
              {isSubmittingBooking ? 'Đang gửi yêu cầu đặt chỗ...' : 'Xác nhận đặt chỗ workshop'}
            </button>
          </form>
        )}
      </Modal>

      {/* Register Craft Village Workshop Modal */}
      <Modal
        isOpen={partnerModalOpen}
        onClose={() => setPartnerModalOpen(false)}
        title="Đăng ký mở workshop cho làng nghề"
        maxWidth="560px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ margin: 0, color: 'var(--color-text-muted)', lineHeight: 1.65 }}>
            Mỗi Ban Quản lý làng nghề (`CRAFT_VILLAGE`) có thể quản lý hồ sơ nghệ nhân, mở lịch
            workshop theo khung giờ và tiếp nhận đặt chỗ trực tiếp từ du khách trên LocalCraft.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {isLoggedIn ? (
              <button
                type="button"
                className="pd-btn-buy-now"
                style={{ flex: 1 }}
                onClick={() => {
                  setPartnerModalOpen(false);
                  onNavigateToProfile?.();
                }}
              >
                Mở trang quản lý của tôi
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="pd-btn-buy-now"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setPartnerModalOpen(false);
                    onNavigateToRegister?.();
                  }}
                >
                  Đăng ký tài khoản Làng nghề
                </button>
                <button
                  type="button"
                  className="pd-btn-add-cart"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setPartnerModalOpen(false);
                    onNavigateToLogin?.();
                  }}
                >
                  Đăng nhập
                </button>
              </>
            )}
          </div>
        </div>
      </Modal>

      {toastMsg && <div className="pd-toast">{toastMsg}</div>}
    </div>
  );
};

export default WorkshopsPage;
