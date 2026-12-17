import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import Modal from '@/components/ui/Modal';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import VnAddressFields from '@/components/ui/VnAddressSelector';
import {
  matchProvinceName,
  normalizeVnText,
  useVnProvinces,
} from '@/services/api/vnAddress';
import {
  discoveryApi,
  recommendationsApi,
  authApi,
  getAccessToken,
  VillageDto,
  CategoryDto,
  ArtisanDto,
  ProductDto,
  WorkshopDto,
} from '@/services/api';

interface VillagesPageProps {
  initialSearch?: string;
  onBackToHome?: () => void;
  onNavigateToLogin?: () => void;
  onNavigateToRegister?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onSelectVillage?: (slugOrId: string | number) => void;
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

type SortKey = 'relevant' | 'workshops' | 'artisans' | 'name-asc' | 'newest';
type DropdownKey = 'region' | 'craft' | 'sort' | null;
type ViewMode = 'grid' | 'list';

const SORT_OPTIONS: Array<{ id: SortKey; label: string; sub: string }> = [
  { id: 'relevant', label: 'Liên quan nhất', sub: 'Ưu tiên làng nghề nhiều hoạt động' },
  { id: 'workshops', label: 'Nhiều workshop nhất', sub: 'Trải nghiệm thực hành phong phú' },
  { id: 'artisans', label: 'Nhiều nghệ nhân nhất', sub: 'Đội ngũ nghệ nhân đồng hành' },
  { id: 'name-asc', label: 'Tên làng nghề (A → Z)', sub: 'Sắp xếp theo bảng chữ cái' },
  { id: 'newest', label: 'Mới cập nhật', sub: 'Làng nghề mới gia nhập gần đây' },
];

const FALLBACK_VILLAGE_IMG =
  'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=900&q=80';

const PAGE_SIZE = 6;

const matchesRegionOption = (province: string | undefined, selectedRegion: string): boolean => {
  if (!selectedRegion || selectedRegion === 'all') return true;
  return matchProvinceName(province, selectedRegion);
};

const inferCraftTag = (v: VillageDto): string => {
  if (v.craft_categories && v.craft_categories.length > 0) {
    return v.craft_categories[0];
  }
  const combined = `${v.village_name} ${v.description || ''}`.toLowerCase();
  if (combined.includes('gốm')) return 'Gốm sứ & Men cổ';
  if (combined.includes('hương') || combined.includes('trầm')) return 'Làm hương trầm';
  if (combined.includes('lụa') || combined.includes('dệt')) return 'Lụa & Dệt thủ công';
  if (combined.includes('đá') || combined.includes('điêu khắc')) return 'Điêu khắc đá mỹ nghệ';
  if (combined.includes('chiếu') || combined.includes('cói')) return 'Dệt chiếu cói cổ truyền';
  if (combined.includes('sơn mài')) return 'Sơn mài mỹ nghệ';
  if (combined.includes('mây') || combined.includes('tre')) return 'Mây tre đan thủ công';
  return 'Thủ công truyền thống';
};

const slugifyVi = (input: string): string =>
  input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const formatVND = (val: string | number): string => {
  const num = Number(val);
  if (Number.isNaN(num)) return '0₫';
  return `${Math.round(num).toLocaleString('vi-VN')}₫`;
};

export const VillagesPage: React.FC<VillagesPageProps> = ({
  initialSearch = '',
  onBackToHome,
  onNavigateToLogin,
  onNavigateToRegister,
  onNavigateToProfile,
  onNavigateToExplore,
  onSelectVillage,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  // Backend datasets
  const [allVillages, setAllVillages] = useState<VillageDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [allArtisans, setAllArtisans] = useState<ArtisanDto[]>([]);
  const [favoriteVillageIds, setFavoriteVillageIds] = useState<Set<number>>(new Set());
  const [userRoles, setUserRoles] = useState<string[]>(currentUser?.roles || []);
  const [lastUpdatedTime, setLastUpdatedTime] = useState<string>('');

  // Loading & error states
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filter & display states
  const [searchInput, setSearchInput] = useState<string>(initialSearch);
  useEffect(() => {
    setSearchInput(initialSearch || '');
    setCurrentPage(1);
  }, [initialSearch]);
  const [selectedRegion, setSelectedRegion] = useState<string>('all');
  const [provinceFilterQuery, setProvinceFilterQuery] = useState<string>('');
  const { provinces: vnProvinces } = useVnProvinces();
  const [selectedCraft, setSelectedCraft] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('relevant');
  const [onlyWithWorkshop, setOnlyWithWorkshop] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [openDropdown, setOpenDropdown] = useState<DropdownKey>(null);

  // Detail modal state
  const [activeVillage, setActiveVillage] = useState<VillageDto | null>(null);
  const [villageProducts, setVillageProducts] = useState<ProductDto[]>([]);
  const [villageWorkshops, setVillageWorkshops] = useState<WorkshopDto[]>([]);
  const [villageArtisans, setVillageArtisans] = useState<ArtisanDto[]>([]);
  const [isLoadingVillageDetail, setIsLoadingVillageDetail] = useState<boolean>(false);

  // Register new village modal state
  const [registerModalOpen, setRegisterModalOpen] = useState<boolean>(false);
  const [isSubmittingVillage, setIsSubmittingVillage] = useState<boolean>(false);
  const [villageForm, setVillageForm] = useState({
    village_name: '',
    province: '',
    district: '',
    address: '',
    description: '',
    contact_phone: '',
  });

  // Toast feedback & refs
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const filterPanelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  }, []);

  // Close custom dropdowns on click outside / Escape
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (filterPanelRef.current && !filterPanelRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDropdown(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  // Scroll top on mount
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Fetch real villages, categories, and artisans from backend
  const fetchVillagesDirectory = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [villagesRes, categoriesRes, artisansRes] = await Promise.all([
        discoveryApi.getVillages(),
        discoveryApi.getCategories(),
        discoveryApi.getArtisans(),
      ]);

      setAllVillages(villagesRes.success && Array.isArray(villagesRes.data) ? villagesRes.data : []);
      setCategories(categoriesRes.success && Array.isArray(categoriesRes.data) ? categoriesRes.data : []);
      setAllArtisans(artisansRes.success && Array.isArray(artisansRes.data) ? artisansRes.data : []);

      const now = new Date();
      setLastUpdatedTime(
        now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
      );
    } catch (err: any) {
      setLoadError(err?.message || 'Không thể tải danh sách làng nghề từ máy chủ.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVillagesDirectory();
  }, [fetchVillagesDirectory]);

  // Fetch favorites & user role if authenticated
  useEffect(() => {
    const token = getAccessToken();
    if (!isLoggedIn && !token) {
      setFavoriteVillageIds(new Set());
      setUserRoles([]);
      return;
    }

    Promise.allSettled([
      recommendationsApi.getFavorites('VILLAGE'),
      authApi.getMe(),
    ]).then(([favRes, meRes]) => {
      if (favRes.status === 'fulfilled' && favRes.value.success && Array.isArray(favRes.value.data)) {
        setFavoriteVillageIds(new Set(favRes.value.data.map((f) => f.target_id)));
      }
      if (meRes.status === 'fulfilled' && meRes.value.success && meRes.value.data) {
        setUserRoles(meRes.value.data.roles || []);
      }
    });
  }, [isLoggedIn]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchInput, selectedRegion, selectedCraft, sortBy, onlyWithWorkshop]);

  // Official 34 provinces/cities from OpenAdminData Vietnam API (fallback to backend villages)
  const provinceOptions = useMemo(() => {
    if (vnProvinces.length > 0) {
      return vnProvinces.map((p) => p.name_local);
    }
    const set = new Set<string>();
    allVillages.forEach((v) => {
      if (v.province) set.add(v.province);
    });
    return Array.from(set);
  }, [vnProvinces, allVillages]);

  const filteredProvinceOptions = useMemo(() => {
    const q = normalizeVnText(provinceFilterQuery);
    if (!q) return provinceOptions;
    return provinceOptions.filter((prov) => normalizeVnText(prov).includes(q));
  }, [provinceOptions, provinceFilterQuery]);

  const craftOptions = useMemo(() => {
    const set = new Set<string>();
    categories.forEach((c) => {
      if (c.category_name) set.add(c.category_name);
    });
    allVillages.forEach((v) => {
      set.add(inferCraftTag(v));
      (v.craft_categories || []).forEach((c) => set.add(c));
    });
    return Array.from(set);
  }, [categories, allVillages]);

  // Filtered & sorted villages
  const filteredVillages = useMemo(() => {
    const q = searchInput.trim().toLowerCase();

    const matched = allVillages.filter((v) => {
      if (!matchesRegionOption(v.province, selectedRegion)) return false;

      if (onlyWithWorkshop && !v.has_workshop) return false;

      if (selectedCraft !== 'all') {
        const targetCraft = selectedCraft.toLowerCase();
        const inferred = inferCraftTag(v).toLowerCase();
        const cats = (v.craft_categories || []).map((c) => c.toLowerCase());
        const matchesCraft =
          inferred.includes(targetCraft) ||
          cats.some((c) => c.includes(targetCraft) || targetCraft.includes(c));
        if (!matchesCraft) return false;
      }

      if (q) {
        const haystack = [
          v.village_name,
          v.province,
          v.district,
          v.address,
          v.description,
          inferCraftTag(v),
          ...(v.craft_categories || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...matched];
    if (sortBy === 'workshops') {
      sorted.sort((a, b) => (b.workshop_count || 0) - (a.workshop_count || 0));
    } else if (sortBy === 'artisans') {
      sorted.sort((a, b) => (b.artisan_count || 0) - (a.artisan_count || 0));
    } else if (sortBy === 'name-asc') {
      sorted.sort((a, b) => a.village_name.localeCompare(b.village_name, 'vi'));
    } else if (sortBy === 'newest') {
      sorted.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    } else {
      // Relevant: prioritize villages with workshops, products, artisans
      sorted.sort((a, b) => {
        const scoreA = (a.workshop_count || 0) * 3 + (a.product_count || 0) * 2 + (a.artisan_count || 0) * 2;
        const scoreB = (b.workshop_count || 0) * 3 + (b.product_count || 0) * 2 + (b.artisan_count || 0) * 2;
        return scoreB - scoreA;
      });
    }

    return sorted;
  }, [allVillages, searchInput, selectedRegion, selectedCraft, onlyWithWorkshop, sortBy]);

  // Pagination calculations
  const totalPages = Math.max(1, Math.ceil(filteredVillages.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedVillages = filteredVillages.slice(startIndex, startIndex + PAGE_SIZE);
  const displayStart = filteredVillages.length === 0 ? 0 : startIndex + 1;
  const displayEnd = Math.min(startIndex + PAGE_SIZE, filteredVillages.length);

  // Labels for triggers
  const selectedRegionLabel = useMemo(() => {
    if (selectedRegion === 'all') return 'Tất cả tỉnh / thành phố';
    return selectedRegion;
  }, [selectedRegion]);

  const selectedCraftLabel = selectedCraft === 'all' ? 'Tất cả ngành nghề' : selectedCraft;
  const selectedSortLabel = SORT_OPTIONS.find((s) => s.id === sortBy)?.label || 'Liên quan nhất';

  const hasActiveFilters =
    searchInput.trim() !== '' ||
    selectedRegion !== 'all' ||
    selectedCraft !== 'all' ||
    onlyWithWorkshop;

  const handleClearAllFilters = () => {
    setSearchInput('');
    setSelectedRegion('all');
    setSelectedCraft('all');
    setOnlyWithWorkshop(false);
    setSortBy('relevant');
    setOpenDropdown(null);
  };

  // Toggle village favorite via real backend API
  const handleToggleFavoriteVillage = async (e: React.MouseEvent, villageId: number) => {
    e.stopPropagation();
    if (!isLoggedIn && !getAccessToken()) {
      showToast('Vui lòng đăng nhập để lưu làng nghề vào danh sách yêu thích.');
      onNavigateToLogin?.();
      return;
    }

    try {
      const res = await recommendationsApi.toggleFavorite('VILLAGE', villageId);
      if (res.success && res.data) {
        setFavoriteVillageIds((prev) => {
          const next = new Set(prev);
          if (res.data.is_favorite) next.add(villageId);
          else next.delete(villageId);
          return next;
        });
        showToast(res.data.is_favorite ? 'Đã lưu làng nghề yêu thích.' : 'Đã bỏ lưu làng nghề.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể cập nhật mục yêu thích.');
    }
  };

  // Open Village Detail Modal & fetch live products, workshops, artisans belonging to this village
  const handleOpenVillageDetail = async (village: VillageDto) => {
    setActiveVillage(village);
    setVillageProducts([]);
    setVillageWorkshops([]);
    setVillageArtisans([]);
    setIsLoadingVillageDetail(true);

    try {
      const [prodRes, wsRes, artRes] = await Promise.all([
        discoveryApi.getProducts({ village_id: village.village_id }),
        discoveryApi.getWorkshops({ village_id: village.village_id }),
        discoveryApi.getArtisans({ village_id: village.village_id }),
      ]);
      setVillageProducts(prodRes.success && Array.isArray(prodRes.data) ? prodRes.data : []);
      setVillageWorkshops(wsRes.success && Array.isArray(wsRes.data) ? wsRes.data : []);
      setVillageArtisans(artRes.success && Array.isArray(artRes.data) ? artRes.data : []);
    } catch {
      // Non-blocking fallback
    } finally {
      setIsLoadingVillageDetail(false);
    }
  };

  // Handle Register New Village modal submission
  const canCreateVillageDirectly =
    userRoles.includes('ADMIN') || userRoles.includes('CRAFT_VILLAGE');

  const handleSubmitVillageForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!villageForm.village_name.trim() || !villageForm.province.trim()) {
      showToast('Vui lòng nhập tên làng nghề và tỉnh/thành phố.');
      return;
    }

    if (canCreateVillageDirectly) {
      setIsSubmittingVillage(true);
      try {
        const res = await discoveryApi.createVillage({
          village_name: villageForm.village_name.trim(),
          slug: slugifyVi(villageForm.village_name.trim()),
          province: villageForm.province.trim(),
          district: villageForm.district.trim() || undefined,
          address: villageForm.address.trim() || undefined,
          description: villageForm.description.trim() || undefined,
        });
        if (res.success) {
          const isAdminUser = userRoles.includes('ADMIN');
          showToast(
            isAdminUser
              ? `Tạo làng nghề "${villageForm.village_name}" thành công!`
              : `Đã gửi hồ sơ làng nghề "${villageForm.village_name}" tới Quản trị viên phê duyệt!`,
          );
          setRegisterModalOpen(false);
          setVillageForm({
            village_name: '',
            province: '',
            district: '',
            address: '',
            description: '',
            contact_phone: '',
          });
          fetchVillagesDirectory();
        } else {
          showToast(res.message || 'Không thể tạo làng nghề.');
        }
      } catch (err: any) {
        showToast(err?.message || 'Không thể tạo làng nghề mới.');
      } finally {
        setIsSubmittingVillage(false);
      }
      return;
    }

    // Guests or Tourist accounts: guide to register a CRAFT_VILLAGE account first (onboarding step follows)
    setRegisterModalOpen(false);
    if (!getAccessToken()) {
      showToast('Vui lòng đăng ký tài khoản vai trò Làng nghề để tạo hồ sơ làng nghề gửi Quản trị viên xét duyệt.');
    } else {
      showToast('Để đăng ký Làng nghề mới, vui lòng tạo tài khoản với vai trò Làng nghề và hoàn tất bước khởi tạo hồ sơ.');
    }
    onNavigateToRegister?.();
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'villages') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    onNavigateToExplore?.(section);
  };

  const handleFooterSection = (section: FooterSectionKey) => {
    if (section === 'villages') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    onNavigateToExplore?.(section);
  };

  return (
    <div className="villages-page">
      {/* Toast Notification */}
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
        onOpenSearch={() => {
          window.scrollTo({ top: 0, behavior: 'smooth' });
          setTimeout(() => searchInputRef.current?.focus(), 220);
        }}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />

      <main className="villages-main">
        {/* ================================================================
            1. UNIFIED HERO BAND, BREADCRUMB & LIVE BACKEND STATS
           ================================================================ */}
        <section className="villages-hero-section">
          <div className="villages-hero-inner">
            <nav className="villages-breadcrumb" aria-label="Breadcrumb">
              <button
                type="button"
                className="villages-breadcrumb-link"
                onClick={onBackToHome}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 10.5L12 3l9 7.5" />
                  <path d="M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10" />
                </svg>
                Trang chủ
              </button>
              <span className="villages-breadcrumb-sep">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
              <button
                type="button"
                className="villages-breadcrumb-link"
                onClick={() => onNavigateToExplore?.('explore')}
              >
                Khám phá
              </button>
              <span className="villages-breadcrumb-sep">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
              <span className="villages-breadcrumb-current">Danh sách làng nghề</span>
            </nav>

            <div className="villages-hero-row">
              <div className="villages-hero-copy">
                <div className="villages-eyebrow-pill">
                  <span className="villages-eyebrow-dot" />
                  <span>DI SẢN VĂN HOÁ BẢN ĐỊA</span>
                </div>
                <h1 className="villages-hero-title">Khám phá làng nghề</h1>
                <p className="villages-hero-subtitle">
                  Tìm về những nét đẹp thủ công truyền thống Việt Nam — nơi lưu giữ cốt cách ngàn năm, linh hồn đất mẹ và đôi bàn tay tinh hoa của các nghệ nhân đời trước.
                </p>
              </div>

              <div className="villages-stats-card">
                <div className="villages-stat-item">
                  <div className="villages-stat-icon clay">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <polyline points="9 12 11 14 15 10" />
                    </svg>
                  </div>
                  <div>
                    <div className="villages-stat-value">{allVillages.length} Làng nghề</div>
                    <div className="villages-stat-label">Đã được chứng nhận di sản</div>
                  </div>
                </div>

                <div className="villages-stat-divider" />

                <div className="villages-stat-item">
                  <div className="villages-stat-icon forest">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  </div>
                  <div>
                    <div className="villages-stat-value">{allArtisans.length} Nghệ nhân</div>
                    <div className="villages-stat-label">Trực tiếp đồng hành</div>
                  </div>
                </div>
              </div>
            </div>

          {/* ================================================================
              2. FILTER CARD WITH CUSTOM DROPDOWNS & ACTIVE FILTER CHIPS
             ================================================================ */}
          <div ref={filterPanelRef} className="villages-filter-panel" aria-label="Bộ lọc làng nghề">
            <div className="villages-filter-controls">
              {/* Search input */}
              <div className="villages-search-wrap">
                <svg className="explore-search-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  ref={searchInputRef}
                  type="text"
                  className="villages-search-input"
                  placeholder="Tìm tên làng nghề, địa điểm, ngành nghề..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
                {searchInput && (
                  <button
                    type="button"
                    className="explore-search-clear"
                    onClick={() => setSearchInput('')}
                    aria-label="Xóa từ khóa"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Custom Styled Dropdowns */}
              <div className="villages-filter-dropdowns">
                {/* Dropdown 1: Địa điểm */}
                <div className="explore-dropdown-wrap">
                  <button
                    type="button"
                    className={`explore-filter-trigger ${openDropdown === 'region' ? 'is-open' : ''} ${selectedRegion !== 'all' ? 'has-value' : ''}`}
                    onClick={() => setOpenDropdown((cur) => (cur === 'region' ? null : 'region'))}
                    aria-expanded={openDropdown === 'region'}
                    aria-haspopup="listbox"
                  >
                    <span className="explore-filter-box-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                    </span>
                    <span className="explore-filter-box-text">
                      <span className="explore-filter-label">Địa điểm</span>
                      <span className="explore-filter-value">{selectedRegionLabel}</span>
                    </span>
                    <svg className="explore-filter-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>

                  {openDropdown === 'region' && (
                    <div className="explore-dropdown-popover explore-dropdown-location" role="listbox">
                      <button
                        type="button"
                        className={`explore-dropdown-option ${selectedRegion === 'all' ? 'is-selected' : ''}`}
                        onClick={() => {
                          setSelectedRegion('all');
                          setProvinceFilterQuery('');
                          setOpenDropdown(null);
                        }}
                      >
                        <span className="explore-dropdown-option-main">
                          <span className="explore-dropdown-dot all" />
                          <span>
                            <span className="explore-dropdown-option-title">Tất cả tỉnh / thành phố</span>
                            <span className="explore-dropdown-option-sub">Toàn quốc ({allVillages.length} làng nghề)</span>
                          </span>
                        </span>
                        {selectedRegion === 'all' && (
                          <svg className="explore-dropdown-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        )}
                      </button>

                      {provinceOptions.length > 0 && (
                        <>
                          <div className="explore-dropdown-group-title">
                            34 tỉnh / thành phố
                          </div>
                          <div className="vn-filter-search-wrap">
                            <input
                              type="text"
                              className="vn-filter-search-input"
                              placeholder="Tìm nhanh tỉnh / thành phố..."
                              value={provinceFilterQuery}
                              onChange={(e) => setProvinceFilterQuery(e.target.value)}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </div>
                          <div className="explore-dropdown-province-grid vn-filter-scroll-list">
                            {filteredProvinceOptions.length === 0 ? (
                              <div className="vn-select-empty" style={{ gridColumn: '1 / -1' }}>
                                Không tìm thấy tỉnh / thành phố phù hợp
                              </div>
                            ) : (
                              filteredProvinceOptions.map((prov) => (
                                <button
                                  key={prov}
                                  type="button"
                                  className={`explore-dropdown-province-pill ${selectedRegion === prov ? 'is-selected' : ''}`}
                                  onClick={() => {
                                    setSelectedRegion(prov);
                                    setProvinceFilterQuery('');
                                    setOpenDropdown(null);
                                  }}
                                >
                                  {prov}
                                </button>
                              ))
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Dropdown 2: Ngành nghề */}
                <div className="explore-dropdown-wrap">
                  <button
                    type="button"
                    className={`explore-filter-trigger ${openDropdown === 'craft' ? 'is-open' : ''} ${selectedCraft !== 'all' ? 'has-value' : ''}`}
                    onClick={() => setOpenDropdown((cur) => (cur === 'craft' ? null : 'craft'))}
                    aria-expanded={openDropdown === 'craft'}
                    aria-haspopup="listbox"
                  >
                    <span className="explore-filter-box-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <polygon points="12 2 2 7 12 12 22 7 12 2" />
                        <polyline points="2 17 12 22 22 17" />
                        <polyline points="2 12 12 17 22 12" />
                      </svg>
                    </span>
                    <span className="explore-filter-box-text">
                      <span className="explore-filter-label">Ngành nghề</span>
                      <span className="explore-filter-value">{selectedCraftLabel}</span>
                    </span>
                    <svg className="explore-filter-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>

                  {openDropdown === 'craft' && (
                    <div className="explore-dropdown-popover explore-dropdown-type" role="listbox">
                      <div className="explore-dropdown-list">
                        <button
                          type="button"
                          className={`explore-dropdown-option ${selectedCraft === 'all' ? 'is-selected' : ''}`}
                          onClick={() => {
                            setSelectedCraft('all');
                            setOpenDropdown(null);
                          }}
                        >
                          <span className="explore-dropdown-option-main">
                            <span className={`explore-dropdown-type-icon ${selectedCraft === 'all' ? 'is-selected' : ''}`}>✦</span>
                            <span>
                              <span className="explore-dropdown-option-title">Tất cả ngành nghề</span>
                              <span className="explore-dropdown-option-sub">Toàn bộ dòng nghề thủ công</span>
                            </span>
                          </span>
                          {selectedCraft === 'all' && (
                            <svg className="explore-dropdown-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                        </button>

                        {craftOptions.map((craft) => {
                          const isSelected = selectedCraft === craft;
                          const matchingCount = allVillages.filter((v) => {
                            const cLow = craft.toLowerCase();
                            return (
                              inferCraftTag(v).toLowerCase().includes(cLow) ||
                              (v.craft_categories || []).some((c) => c.toLowerCase().includes(cLow))
                            );
                          }).length;
                          return (
                            <button
                              key={craft}
                              type="button"
                              className={`explore-dropdown-option ${isSelected ? 'is-selected' : ''}`}
                              onClick={() => {
                                setSelectedCraft(craft);
                                setOpenDropdown(null);
                              }}
                            >
                              <span className="explore-dropdown-option-main">
                                <span className={`explore-dropdown-type-icon ${isSelected ? 'is-selected' : ''}`}>🏺</span>
                                <span>
                                  <span className="explore-dropdown-option-title">{craft}</span>
                                </span>
                              </span>
                              <span className="explore-dropdown-option-right">
                                <span className="explore-dropdown-count">{matchingCount}</span>
                                {isSelected && (
                                  <svg className="explore-dropdown-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                                    <polyline points="20 6 9 17 4 12" />
                                  </svg>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Dropdown 3: Sắp xếp */}
                <div className="explore-dropdown-wrap">
                  <button
                    type="button"
                    className={`explore-filter-trigger ${openDropdown === 'sort' ? 'is-open' : ''} ${sortBy !== 'relevant' ? 'has-value' : ''}`}
                    onClick={() => setOpenDropdown((cur) => (cur === 'sort' ? null : 'sort'))}
                    aria-expanded={openDropdown === 'sort'}
                    aria-haspopup="listbox"
                  >
                    <span className="explore-filter-box-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <line x1="3" y1="6" x2="21" y2="6" />
                        <line x1="6" y1="12" x2="18" y2="12" />
                        <line x1="9" y1="18" x2="15" y2="18" />
                      </svg>
                    </span>
                    <span className="explore-filter-box-text">
                      <span className="explore-filter-label">Sắp xếp</span>
                      <span className="explore-filter-value">{selectedSortLabel}</span>
                    </span>
                    <svg className="explore-filter-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>

                  {openDropdown === 'sort' && (
                    <div className="explore-dropdown-popover explore-dropdown-type" style={{ left: 'auto', right: 0 }} role="listbox">
                      <div className="explore-dropdown-list">
                        {SORT_OPTIONS.map((opt) => {
                          const isSelected = sortBy === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              className={`explore-dropdown-option ${isSelected ? 'is-selected' : ''}`}
                              onClick={() => {
                                setSortBy(opt.id);
                                setOpenDropdown(null);
                              }}
                            >
                              <span className="explore-dropdown-option-main">
                                <span>
                                  <span className="explore-dropdown-option-title">{opt.label}</span>
                                  <span className="explore-dropdown-option-sub">{opt.sub}</span>
                                </span>
                              </span>
                              {isSelected && (
                                <svg className="explore-dropdown-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Toggle Pill: Có Workshop */}
                <button
                  type="button"
                  className={`villages-workshop-toggle ${onlyWithWorkshop ? 'is-active' : ''}`}
                  onClick={() => setOnlyWithWorkshop((prev) => !prev)}
                  aria-pressed={onlyWithWorkshop}
                >
                  <span className="villages-checkbox-box">
                    {onlyWithWorkshop && (
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </span>
                  <span>Có Workshop</span>
                </button>
              </div>
            </div>

            {/* Active Filter Chips & Updated Timestamp */}
            <div className="villages-active-filters-row">
              <div className="villages-active-chips">
                <span className="villages-active-label">
                  {hasActiveFilters ? 'Bộ lọc đang chọn:' : 'Trạng thái:'}
                </span>

                {!hasActiveFilters && (
                  <span style={{ fontSize: 13, color: '#717976', fontFamily: 'var(--font-body)' }}>
                    Đang hiển thị toàn bộ danh mục làng nghề di sản
                  </span>
                )}

                {selectedRegion !== 'all' && (
                  <button
                    type="button"
                    className="villages-filter-pill"
                    onClick={() => setSelectedRegion('all')}
                  >
                    <span>
                      Địa điểm: <strong>{selectedRegionLabel}</strong>
                    </span>
                    <span className="villages-filter-pill-x">✕</span>
                  </button>
                )}

                {selectedCraft !== 'all' && (
                  <button
                    type="button"
                    className="villages-filter-pill"
                    onClick={() => setSelectedCraft('all')}
                  >
                    <span>
                      Ngành nghề: <strong>{selectedCraftLabel}</strong>
                    </span>
                    <span className="villages-filter-pill-x">✕</span>
                  </button>
                )}

                {onlyWithWorkshop && (
                  <button
                    type="button"
                    className="villages-filter-pill workshop-pill"
                    onClick={() => setOnlyWithWorkshop(false)}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Có workshop trải nghiệm</span>
                    <span className="villages-filter-pill-x">✕</span>
                  </button>
                )}

                {searchInput.trim() !== '' && (
                  <button
                    type="button"
                    className="villages-filter-pill"
                    onClick={() => setSearchInput('')}
                  >
                    <span>
                      Từ khóa: <strong>“{searchInput.trim()}”</strong>
                    </span>
                    <span className="villages-filter-pill-x">✕</span>
                  </button>
                )}

                {hasActiveFilters && (
                  <button
                    type="button"
                    className="villages-clear-all-btn"
                    onClick={handleClearAllFilters}
                  >
                    Xóa tất cả bộ lọc
                  </button>
                )}
              </div>

              <span className="villages-updated-text">
                {lastUpdatedTime ? `Cập nhật lúc ${lastUpdatedTime} hôm nay` : 'Đồng bộ trực tiếp từ hệ thống'}
              </span>
            </div>
          </div>
          </div>
        </section>

        <div className="villages-container">
          {/* ================================================================
              3. RESULTS SUMMARY & GRID/LIST VIEW SWITCHER
             ================================================================ */}
          <div className="villages-results-bar">
            <div className="villages-results-count-group">
              <span className="villages-results-count">{filteredVillages.length} làng nghề</span>
              <span className="villages-results-suffix">phù hợp với tiêu chí tìm kiếm</span>
            </div>

            <div className="villages-view-toggle" role="group" aria-label="Chế độ hiển thị">
              <button
                type="button"
                className={`villages-view-btn ${viewMode === 'grid' ? 'active' : ''}`}
                onClick={() => setViewMode('grid')}
                title="Hiển thị dạng lưới"
                aria-label="Hiển thị dạng lưới"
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
                className={`villages-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                onClick={() => setViewMode('list')}
                title="Hiển thị dạng danh sách"
                aria-label="Hiển thị dạng danh sách"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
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

          {/* ================================================================
              4. VILLAGES DIRECTORY GRID / LIST
             ================================================================ */}
          {loadError ? (
            <div className="explore-empty-box">
              <h3 className="explore-empty-title">Không thể tải dữ liệu làng nghề</h3>
              <p className="explore-empty-desc">{loadError}</p>
              <button type="button" className="explore-btn-primary" onClick={fetchVillagesDirectory}>
                Thử tải lại
              </button>
            </div>
          ) : isLoading ? (
            <div className="villages-grid">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="explore-skeleton-card">
                  <div className="explore-skeleton-block" style={{ height: 268, width: '100%' }} />
                  <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="explore-skeleton-block" style={{ height: 12, width: '48%', borderRadius: 6 }} />
                    <div className="explore-skeleton-block" style={{ height: 20, width: '82%', borderRadius: 6 }} />
                    <div className="explore-skeleton-block" style={{ height: 34, width: '100%', borderRadius: 6 }} />
                  </div>
                </div>
              ))}
            </div>
          ) : paginatedVillages.length === 0 ? (
            <div className="explore-empty-box">
              <h3 className="explore-empty-title">Chưa tìm thấy làng nghề phù hợp</h3>
              <p className="explore-empty-desc">
                Hãy thử bỏ bớt bộ lọc ngành nghề, địa điểm hoặc tắt tùy chọn "Có Workshop" để khám phá thêm các làng nghề di sản.
              </p>
              <button type="button" className="explore-btn-primary" onClick={handleClearAllFilters}>
                Xóa tất cả bộ lọc
              </button>
            </div>
          ) : (
            <div className={viewMode === 'grid' ? 'villages-grid' : 'villages-list'}>
              {paginatedVillages.map((village) => {
                const isFav = favoriteVillageIds.has(village.village_id);
                const craftTag = inferCraftTag(village);
                const workshopCount = village.workshop_count || 0;
                const productCount = village.product_count || 0;
                const artisanCount = village.artisan_count || 0;
                const storyCount = village.story_count || 0;
                const locationText = [village.district, village.province].filter(Boolean).join(', ');

                return (
                  <article
                    key={village.village_id}
                    className={`village-dir-card ${viewMode === 'list' ? 'list-mode' : ''}`}
                  >
                    <div className="village-dir-media">
                      <img
                        src={village.cover_image_url || FALLBACK_VILLAGE_IMG}
                        alt={village.village_name}
                        loading="lazy"
                      />
                      <div className="village-dir-media-gradient" />

                      <div className="village-dir-badges">
                        <span className="village-dir-badge-age">Di sản xác thực</span>
                        {village.has_workshop ? (
                          <span className="village-dir-badge-workshop">
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                            </svg>
                            <span>Có workshop</span>
                          </span>
                        ) : (
                          <span className="village-dir-badge-heritage">Di sản văn hóa</span>
                        )}
                      </div>

                      <button
                        type="button"
                        className={`explore-fav-btn ${isFav ? 'is-favorited' : ''}`}
                        onClick={(e) => handleToggleFavoriteVillage(e, village.village_id)}
                        title={isFav ? 'Bỏ lưu làng nghề' : 'Lưu làng nghề yêu thích'}
                        aria-label="Lưu làng nghề yêu thích"
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill={isFav ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.1">
                          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                      </button>

                      <div className="village-dir-location-overlay">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                        <span>{locationText}</span>
                      </div>
                    </div>

                    <div className="village-dir-content">
                      <div className="village-dir-body">
                        <div className="village-dir-meta-row">
                          <span className="village-dir-craft-tag">{craftTag}</span>
                          <span className="village-dir-rating">
                            {village.average_rating
                              ? `★ ${village.average_rating.toFixed(1)}${village.review_count ? ` (${village.review_count})` : ''}`
                              : 'Chưa có đánh giá'}
                          </span>
                        </div>

                        <h2 className="village-dir-title">{village.village_name}</h2>
                        <p className="village-dir-desc">{village.description}</p>

                        {viewMode === 'list' && (
                          <div className="village-dir-list-stats">
                            <span className="village-dir-mini-chip">🏺 {productCount} tác phẩm</span>
                            <span className="village-dir-mini-chip">🎨 {workshopCount} workshop</span>
                            <span className="village-dir-mini-chip">👨‍🎨 {artisanCount} nghệ nhân</span>
                            <span className="village-dir-mini-chip">📖 {storyCount} ký sự</span>
                          </div>
                        )}
                      </div>

                      <div className="village-dir-footer">
                        <span className="village-dir-footer-stat">
                          {artisanCount > 0
                            ? `${artisanCount} nghệ nhân hướng dẫn`
                            : workshopCount > 0
                            ? `${workshopCount} workshop đang mở`
                            : productCount > 0
                            ? `${productCount} tác phẩm di sản`
                            : 'Mở cửa tham quan'}
                        </span>

                        <button
                          type="button"
                          className="village-dir-cta"
                          onClick={() => {
                            if (onSelectVillage) {
                              onSelectVillage(village.slug || village.village_id);
                            } else {
                              handleOpenVillageDetail(village);
                            }
                          }}
                        >
                          <span>Khám phá làng nghề</span>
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

          {/* ================================================================
              5. PAGINATION BAR
             ================================================================ */}
          {!isLoading && filteredVillages.length > 0 && (
            <div className="villages-pagination-bar">
              <div className="villages-pagination-info">
                Hiển thị <strong>{displayStart} – {displayEnd}</strong> trong tổng số{' '}
                <strong>{filteredVillages.length}</strong> làng nghề
              </div>

              <div className="villages-pagination-controls">
                <button
                  type="button"
                  className="villages-page-nav-btn"
                  disabled={safePage <= 1}
                  onClick={() => {
                    setCurrentPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 180, behavior: 'smooth' });
                  }}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                  <span>Trước</span>
                </button>

                {Array.from({ length: totalPages }).map((_, i) => {
                  const pageNum = i + 1;
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      className={`villages-page-num-btn ${safePage === pageNum ? 'active' : ''}`}
                      onClick={() => {
                        setCurrentPage(pageNum);
                        window.scrollTo({ top: 180, behavior: 'smooth' });
                      }}
                    >
                      {pageNum}
                    </button>
                  );
                })}

                <button
                  type="button"
                  className="villages-page-nav-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => {
                    setCurrentPage((p) => Math.min(totalPages, p + 1));
                    window.scrollTo({ top: 180, behavior: 'smooth' });
                  }}
                >
                  <span>Sau</span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              </div>
            </div>
          )}

          {/* ================================================================
              6. HERITAGE COMMITMENT & REGISTER VILLAGE BANNER
             ================================================================ */}
          <section className="villages-cta-banner" aria-label="Cam kết bảo tồn di sản">
            <div className="villages-cta-decor" />
            <div className="villages-cta-left">
              <div className="villages-cta-emblem">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
              </div>
              <div>
                <p className="villages-cta-quote">
                  “Bảo tồn làng nghề qua trải nghiệm chân thực và sự kết nối trực tiếp cùng nghệ nhân bản địa.”
                </p>
                <p className="villages-cta-tagline">
                  LOCALCRAFT • CAM KẾT GÌN GIỮ VĂN HÓA SỐNG
                </p>
              </div>
            </div>

            <button
              type="button"
              className="villages-cta-btn"
              onClick={() => setRegisterModalOpen(true)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                <path d="M3 21h18M5 21V7l7-4 7 4v14" />
                <line x1="12" y1="11" x2="12" y2="17" />
                <line x1="9" y1="14" x2="15" y2="14" />
              </svg>
              <span>Đăng ký làng nghề mới</span>
            </button>
          </section>
        </div>
      </main>

      {/* Synchronized Shared Footer */}
      <Footer
        onBackToHome={onBackToHome}
        onNavigateSection={handleFooterSection}
      />

      {/* Synchronized Floating Action Bubbles */}
      <FloatingActionBubbles />

      {/* ================================================================
          VILLAGE DETAIL MODAL (LIVE PRODUCTS, WORKSHOPS & ARTISANS)
         ================================================================ */}
      <Modal
        isOpen={!!activeVillage}
        onClose={() => setActiveVillage(null)}
        title={activeVillage?.village_name || 'Thông tin làng nghề'}
        subtitle={
          activeVillage
            ? [activeVillage.district, activeVillage.province].filter(Boolean).join(', ')
            : ''
        }
        maxWidth="680px"
      >
        {activeVillage && (
          <div>
            <img
              src={activeVillage.cover_image_url || FALLBACK_VILLAGE_IMG}
              alt={activeVillage.village_name}
              className="explore-modal-hero-img"
            />

            <div className="explore-modal-meta-chips">
              <span className="explore-modal-chip">📍 {activeVillage.address || activeVillage.province}</span>
              <span className="explore-modal-chip">🏺 {inferCraftTag(activeVillage)}</span>
              <span className="explore-modal-chip">
                👨‍🎨 {activeVillage.artisan_count ?? villageArtisans.length} Nghệ nhân
              </span>
              <span className="explore-modal-chip">
                🎨 {activeVillage.workshop_count ?? villageWorkshops.length} Workshop
              </span>
            </div>

            <p className="explore-modal-desc">{activeVillage.description}</p>

            {isLoadingVillageDetail ? (
              <p style={{ fontSize: 13, color: '#717976', marginBottom: 16 }}>
                Đang tải nghệ nhân, tác phẩm và workshop thuộc làng nghề...
              </p>
            ) : (
              <>
                {villageArtisans.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <span className="explore-modal-section-label">Nghệ nhân tiêu biểu tại làng:</span>
                    <div className="explore-variant-list">
                      {villageArtisans.map((art) => (
                        <div key={art.artisan_id} className="explore-option-btn" style={{ cursor: 'default' }}>
                          <span>
                            <strong>{art.display_name}</strong> · {art.experience_years} năm kinh nghiệm
                          </span>
                          <span style={{ color: '#40655C', fontWeight: 700, fontSize: 12 }}>Đã xác thực</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {villageWorkshops.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <span className="explore-modal-section-label">Workshop trải nghiệm đang mở:</span>
                    <div className="explore-variant-list">
                      {villageWorkshops.slice(0, 3).map((ws) => (
                        <div key={ws.workshop_id} className="explore-option-btn" style={{ cursor: 'default' }}>
                          <span>
                            <strong>{ws.workshop_name}</strong>
                          </span>
                          <strong style={{ color: '#984628', whiteSpace: 'nowrap' }}>
                            {formatVND(ws.price_per_person)}/người
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {villageProducts.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <span className="explore-modal-section-label">Tác phẩm thủ công tiêu biểu:</span>
                    <div className="explore-variant-list">
                      {villageProducts.slice(0, 3).map((prod) => (
                        <div key={prod.product_id} className="explore-option-btn" style={{ cursor: 'default' }}>
                          <span>
                            <strong>{prod.product_name}</strong>
                          </span>
                          <strong style={{ color: '#002720', whiteSpace: 'nowrap' }}>
                            {formatVND(prod.base_price)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="explore-modal-actions">
              <button
                type="button"
                className="explore-btn-soft"
                onClick={(e) => handleToggleFavoriteVillage(e, activeVillage.village_id)}
              >
                {favoriteVillageIds.has(activeVillage.village_id) ? '♥ Đã lưu yêu thích' : '♡ Lưu làng nghề'}
              </button>
              <button
                type="button"
                className="explore-btn-primary"
                onClick={() => {
                  const vid = activeVillage.village_id;
                  setActiveVillage(null);
                  onNavigateToExplore?.('explore', '', vid);
                }}
              >
                Xem tác phẩm &amp; đặt workshop →
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ================================================================
          REGISTER NEW CRAFT VILLAGE MODAL
         ================================================================ */}
      <Modal
        isOpen={registerModalOpen}
        onClose={() => setRegisterModalOpen(false)}
        title="Đăng ký làng nghề mới trên LocalCraft"
        subtitle={
          canCreateVillageDirectly
            ? 'Tài khoản quản lý làng nghề / Quản trị viên có thể khởi tạo trực tiếp hồ sơ làng nghề.'
            : 'Gửi hồ sơ giới thiệu làng nghề hoặc tạo tài khoản Đại diện Làng nghề (CRAFT_VILLAGE).'
        }
        maxWidth="600px"
      >
        <form onSubmit={handleSubmitVillageForm} className="villages-modal-form">
          <div className="villages-modal-field">
            <label htmlFor="v-name">Tên làng nghề truyền thống *</label>
            <input
              id="v-name"
              type="text"
              required
              placeholder="Ví dụ: Làng Sơn Mài Hạ Thái"
              value={villageForm.village_name}
              onChange={(e) => setVillageForm({ ...villageForm, village_name: e.target.value })}
            />
          </div>

          <div className="villages-modal-field">
            <VnAddressFields
              idPrefix="v-reg"
              province={villageForm.province}
              ward={villageForm.district}
              detail={villageForm.address}
              onProvinceChange={(nextProv) =>
                setVillageForm((prev) => ({
                  ...prev,
                  province: nextProv,
                  district: nextProv !== prev.province ? '' : prev.district,
                }))
              }
              onWardChange={(nextWard) =>
                setVillageForm((prev) => ({ ...prev, district: nextWard }))
              }
              onDetailChange={(nextAddr) =>
                setVillageForm((prev) => ({ ...prev, address: nextAddr }))
              }
              requiredProvince
              detailLabel="Địa chỉ chi tiết (Thôn, xóm, số nhà)"
              detailPlaceholder="VD: Thôn 1, Làng gốm cổ truyền..."
            />
          </div>

          <div className="villages-modal-field">
            <label htmlFor="v-desc">Giới thiệu dòng nghề &amp; di sản nổi bật</label>
            <textarea
              id="v-desc"
              rows={3}
              placeholder="Mô tả ngắn gọn lịch sử hình thành, kỹ nghệ thủ công đặc sắc và hoạt động trải nghiệm..."
              value={villageForm.description}
              onChange={(e) => setVillageForm({ ...villageForm, description: e.target.value })}
            />
          </div>

          <div style={{ background: '#F6F3ED', padding: '12px 14px', borderRadius: 10, fontSize: 12.5, color: '#414846', lineHeight: 1.55 }}>
            🛡️ Mỗi làng nghề được quản lý bởi đúng <strong>01 tài khoản Quản lý làng nghề (`CRAFT_VILLAGE`)</strong> đại diện để quản trị hồ sơ nghệ nhân, tác phẩm và lịch workshop minh bạch.
          </div>

          <div className="explore-modal-actions">
            {!canCreateVillageDirectly && onNavigateToRegister && (
              <button
                type="button"
                className="explore-btn-soft"
                onClick={() => {
                  setRegisterModalOpen(false);
                  onNavigateToRegister();
                }}
              >
                Tạo tài khoản Làng nghề
              </button>
            )}
            <button
              type="submit"
              className="explore-btn-clay"
              disabled={isSubmittingVillage}
            >
              {isSubmittingVillage
                ? 'Đang gửi...'
                : canCreateVillageDirectly
                ? 'Khởi tạo làng nghề'
                : 'Gửi đề xuất làng nghề'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default VillagesPage;
