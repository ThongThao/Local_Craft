import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import VietnamVillagesMap from '@/components/ui/VietnamVillagesMap';
import {
  matchProvinceName,
  normalizeVnText,
  useVnProvinces,
} from '@/services/api/vnAddress';
import {
  discoveryApi,
  recommendationsApi,
  ordersApi,
  bookingsApi,
  getAccessToken,
  VillageDto,
  ProductDto,
  WorkshopDto,
  CraftStoryDto,
  ArtisanDto,
  UserPreferencesDto,
  PersonalizedRecommendationsDto,
  RecommendedItemDto,
} from '@/services/api';

export type ExploreSectionTarget = FooterSectionKey;

interface ExplorePageProps {
  onBackToHome?: () => void;
  onNavigateToLogin?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectProduct?: (slugOrId: string | number) => void;
  onSelectWorkshop?: (slugOrId: string | number) => void;
  onLogout?: () => void;
  isLoggedIn?: boolean;
  currentUser?: {
    email?: string;
    fullName?: string;
    full_name?: string;
    avatarUrl?: string;
    avatar_url?: string;
  } | null;
  initialSection?: ExploreSectionTarget;
  initialSearch?: string;
  initialVillageId?: number | null;
  initialStoryId?: number | null;
}

type FilterType = 'all' | 'villages' | 'products' | 'workshops' | 'artisans';
type RecTab = 'all' | 'workshops' | 'products' | 'villages';
type DropdownKey = 'location' | 'type' | 'budget' | null;

const PRICE_MIN_BOUND = 0;
const PRICE_STEP = 50000;
const DEFAULT_PRICE_MAX = 5000000;

interface RegionConfig {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  provinces: string[];
  queryProvince: string;
}

const REGIONS: RegionConfig[] = [
  {
    id: 'north',
    title: 'Vùng Hà Nội & Bắc Bộ',
    subtitle: 'Đồng bằng sông Hồng',
    color: '#173D35',
    provinces: ['hà nội', 'bắc ninh', 'hải dương', 'ninh bình', 'nam định', 'thái bình', 'hưng yên'],
    queryProvince: 'Hà Nội',
  },
  {
    id: 'central',
    title: 'Cố đô Huế & Miền Trung',
    subtitle: 'Sông Hương & Xứ Trầm Hương',
    color: '#984628',
    provinces: ['huế', 'thừa thiên huế', 'quảng trị', 'quảng bình', 'nghệ an'],
    queryProvince: 'Huế',
  },
  {
    id: 'south-central',
    title: 'Đà Nẵng & Nam Trung Bộ',
    subtitle: 'Di sản đá & Thương cảng cổ',
    color: '#40655C',
    provinces: ['đà nẵng', 'quảng nam', 'hội an', 'bình định', 'khánh hòa', 'ninh thuận'],
    queryProvince: 'Đà Nẵng',
  },
  {
    id: 'south',
    title: 'Nam Bộ & Sông Cửu Long',
    subtitle: 'Đồng bằng & Xứ miệt vườn',
    color: '#2C3B29',
    provinces: ['đồng tháp', 'bình dương', 'hồ chí minh', 'bến tre', 'an giang', 'cần thơ', 'vĩnh long'],
    queryProvince: 'Đồng Tháp',
  },
];

const FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=900&q=80';

const formatVND = (amount: string | number): string => {
  const num = Number(amount);
  if (Number.isNaN(num)) return '0₫';
  return `${Math.round(num).toLocaleString('vi-VN')}₫`;
};

const formatDurationHours = (minutes: number): string => {
  const hrs = minutes / 60;
  return Number.isInteger(hrs) ? `${hrs}.0 Giờ` : `${hrs.toFixed(1)} Giờ`;
};

const formatSessionDate = (iso?: string | null): string => {
  if (!iso) return 'Mở lịch hàng tuần';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Mở lịch hàng tuần';
  return d.toLocaleDateString('vi-VN', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });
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

const estimateReadMinutes = (content?: string): number => {
  if (!content) return 3;
  const words = content.trim().split(/\s+/).length;
  return Math.max(2, Math.min(8, Math.ceil(words / 60)));
};

const matchesRegion = (province: string | undefined, regionId: string): boolean => {
  if (!regionId || regionId === 'all') return true;
  const normalized = (province || '').toLowerCase();
  const region = REGIONS.find((r) => r.id === regionId);
  if (region) {
    return region.provinces.some((p) => normalized.includes(p));
  }
  return matchProvinceName(province, regionId);
};

const formatCompactVND = (amount: number): string => {
  if (amount <= 0) return '0₫';
  if (amount >= 1000000) {
    const tr = amount / 1000000;
    return `${Number.isInteger(tr) ? tr : tr.toFixed(1).replace('.', ',')}tr`;
  }
  if (amount >= 1000) {
    return `${Math.round(amount / 1000)}k`;
  }
  return `${amount}₫`;
};

const matchesBudgetRange = (
  priceValue: string | number,
  minVal: number,
  maxVal: number,
  maxBound: number
): boolean => {
  const isUnfiltered = minVal <= PRICE_MIN_BOUND && maxVal >= maxBound;
  if (isUnfiltered) return true;
  const price = Number(priceValue);
  if (Number.isNaN(price)) return true;
  if (price < minVal) return false;
  if (maxVal < maxBound && price > maxVal) return false;
  return true;
};

export const ExplorePage: React.FC<ExplorePageProps> = ({
  onBackToHome,
  onNavigateToLogin,
  onNavigateToProfile,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onSelectVillage,
  onSelectProduct,
  onSelectWorkshop,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
  initialSection = 'explore',
  initialSearch = '',
  initialVillageId = null,
  initialStoryId = null,
}) => {
  // Backend datasets
  const [allVillages, setAllVillages] = useState<VillageDto[]>([]);
  const [allProducts, setAllProducts] = useState<ProductDto[]>([]);
  const [allWorkshops, setAllWorkshops] = useState<WorkshopDto[]>([]);
  const [allStories, setAllStories] = useState<CraftStoryDto[]>([]);
  const [allArtisans, setAllArtisans] = useState<ArtisanDto[]>([]);
  const [userPrefs, setUserPrefs] = useState<UserPreferencesDto | null>(null);
  const [favoriteKeys, setFavoriteKeys] = useState<Set<string>>(new Set());

  // Loading & error states
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filter & search states
  const [searchInput, setSearchInput] = useState<string>(initialSearch);
  const [appliedSearch, setAppliedSearch] = useState<string>(initialSearch);
  const [selectedLocation, setSelectedLocation] = useState<string>('all');
  const [provinceFilterQuery, setProvinceFilterQuery] = useState<string>('');
  const { provinces: vnProvinces } = useVnProvinces();
  const [selectedType, setSelectedType] = useState<FilterType>('all');
  const [minPrice, setMinPrice] = useState<number>(PRICE_MIN_BOUND);
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [openDropdown, setOpenDropdown] = useState<DropdownKey>(null);
  const [selectedVillageFilter, setSelectedVillageFilter] = useState<number | null>(initialVillageId);
  const [activeRecTab, setActiveRecTab] = useState<RecTab>('all');
  const [recData, setRecData] = useState<PersonalizedRecommendationsDto | null>(null);
  const [isLoadingRecs, setIsLoadingRecs] = useState<boolean>(false);
  const [recShowAll, setRecShowAll] = useState<boolean>(false);
  const [dismissedRecKeys, setDismissedRecKeys] = useState<Set<string>>(new Set());

  // Expanded view toggles & section pagination
  const [showAllVillages, setShowAllVillages] = useState<boolean>(false);
  const [showAllProducts, setShowAllProducts] = useState<boolean>(false);
  const [showAllWorkshops, setShowAllWorkshops] = useState<boolean>(false);
  const [artisansPage, setArtisansPage] = useState<number>(1);
  const [storiesPage, setStoriesPage] = useState<number>(1);

  // Active nav indicator
  const [activeNav, setActiveNav] = useState<NavbarSectionKey>('explore');

  // Detail modal states
  const [selectedVillage, setSelectedVillage] = useState<VillageDto | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<ProductDto | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [productQty, setProductQty] = useState<number>(1);
  const [isLoadingProductDetail, setIsLoadingProductDetail] = useState<boolean>(false);
  const [isAddingToCart, setIsAddingToCart] = useState<boolean>(false);

  const [selectedWorkshop, setSelectedWorkshop] = useState<WorkshopDto | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [participantCount, setParticipantCount] = useState<number>(1);
  const [specialRequest, setSpecialRequest] = useState<string>('');
  const [isLoadingWorkshopDetail, setIsLoadingWorkshopDetail] = useState<boolean>(false);
  const [isSubmittingBooking, setIsSubmittingBooking] = useState<boolean>(false);

  const [selectedStory, setSelectedStory] = useState<CraftStoryDto | null>(null);

  // Toast feedback & refs
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const filterBarRef = useRef<HTMLDivElement>(null);

  // Close custom filter dropdowns on click outside or Escape
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (filterBarRef.current && !filterBarRef.current.contains(e.target as Node)) {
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

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  }, []);

  // Fetch all real datasets from backend
  const fetchExploreData = useCallback(async (searchTerm = '') => {
    setIsLoading(true);
    setLoadError(null);
    const trimmed = searchTerm.trim();

    try {
      const [villagesRes, productsRes, workshopsRes, storiesRes, artisansRes] = await Promise.all([
        discoveryApi.getVillages(trimmed ? { search: trimmed } : undefined),
        discoveryApi.getProducts(trimmed ? { search: trimmed } : undefined),
        discoveryApi.getWorkshops(trimmed ? { search: trimmed } : undefined),
        discoveryApi.getStories(),
        discoveryApi.getArtisans(trimmed ? { search: trimmed } : undefined),
      ]);

      setAllVillages(villagesRes.success && Array.isArray(villagesRes.data) ? villagesRes.data : []);
      setAllProducts(productsRes.success && Array.isArray(productsRes.data) ? productsRes.data : []);
      setAllWorkshops(workshopsRes.success && Array.isArray(workshopsRes.data) ? workshopsRes.data : []);
      setAllStories(storiesRes.success && Array.isArray(storiesRes.data) ? storiesRes.data : []);
      setAllArtisans(artisansRes.success && Array.isArray(artisansRes.data) ? artisansRes.data : []);
    } catch (err: any) {
      setLoadError(err?.message || 'Không thể kết nối đến máy chủ dữ liệu di sản.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchExploreData(appliedSearch);
  }, [fetchExploreData, appliedSearch]);

  // Auto-open a specific Story modal when navigated directly from Profile Favorites (/explore?story=<id>)
  const openedInitialStoryRef = useRef<number | null>(null);
  useEffect(() => {
    if (!initialStoryId || allStories.length === 0) return;
    if (openedInitialStoryRef.current === initialStoryId) return;
    const found = allStories.find((s) => s.story_id === initialStoryId);
    if (found) {
      openedInitialStoryRef.current = initialStoryId;
      setSelectedStory(found);
      setTimeout(() => {
        document.getElementById('ky-su')?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    }
  }, [initialStoryId, allStories]);

  // Fetch user favorites & personalization preferences if authenticated
  useEffect(() => {
    const token = getAccessToken();
    if (!isLoggedIn && !token) {
      setFavoriteKeys(new Set());
      setUserPrefs(null);
      return;
    }

    Promise.allSettled([
      recommendationsApi.getFavorites(),
      recommendationsApi.getUserPreferences(),
    ]).then(([favRes, prefRes]) => {
      if (favRes.status === 'fulfilled' && favRes.value.success && Array.isArray(favRes.value.data)) {
        const nextSet = new Set<string>();
        favRes.value.data.forEach((f) => nextSet.add(`${f.target_type}:${f.target_id}`));
        setFavoriteKeys(nextSet);
      }
      if (prefRes.status === 'fulfilled' && prefRes.value.success && prefRes.value.data) {
        setUserPrefs(prefRes.value.data);
      }
    });
  }, [isLoggedIn]);

  // Scroll to target section cleanly
  const scrollToSection = useCallback((section: ExploreSectionTarget) => {
    if (section === 'villages' && onNavigateToVillages) {
      onNavigateToVillages();
      return;
    }
    if (section === 'products' && onNavigateToProducts) {
      onNavigateToProducts();
      return;
    }
    if (section === 'workshops' && onNavigateToWorkshops) {
      onNavigateToWorkshops();
      return;
    }

    if (section === 'explore') {
      setActiveNav('explore');
      setSelectedType('all');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (section === 'villages') {
      setActiveNav('villages');
      setSelectedType('all');
    } else if (section === 'products') {
      setActiveNav('products');
      setSelectedType('all');
    } else if (section === 'workshops') {
      setActiveNav('workshops');
      setSelectedType('all');
    } else if (section === 'artisans') {
      setActiveNav('explore');
      setSelectedType('artisans');
    } else if (section === 'stories') {
      setActiveNav('explore');
      setSelectedType('all');
    }

    const idMap: Record<ExploreSectionTarget, string> = {
      explore: 'kham-pha',
      villages: 'lang-nghe',
      products: 'san-pham',
      workshops: 'trai-nghiem',
      stories: 'ky-su',
      artisans: 'nghe-nhan',
    };

    setTimeout(() => {
      const target = document.getElementById(idMap[section]);
      if (target) {
        const y = target.getBoundingClientRect().top + window.scrollY - 92;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      }
    }, 60);
  }, []);

  useEffect(() => {
    if (initialSection && initialSection !== 'explore') {
      scrollToSection(initialSection);
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [initialSection, scrollToSection]);

  // Build village province lookup for items whose province isn't already attached
  const villageProvinceMap = useMemo(() => {
    const map = new Map<number, string>();
    allVillages.forEach((v) => map.set(v.village_id, v.province));
    return map;
  }, [allVillages]);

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

  // Dynamic upper price bound derived from backend products & workshops
  const priceMaxBound = useMemo(() => {
    const prices = [
      ...allProducts.map((p) => Number(p.base_price) || 0),
      ...allWorkshops.map((w) => Number(w.price_per_person) || 0),
    ];
    const highest = prices.length > 0 ? Math.max(...prices) : 3000000;
    return Math.max(DEFAULT_PRICE_MAX, Math.ceil(highest / 500000) * 500000);
  }, [allProducts, allWorkshops]);

  const effectiveMaxPrice = maxPrice === null ? priceMaxBound : Math.min(maxPrice, priceMaxBound);
  const isBudgetFiltered = minPrice > PRICE_MIN_BOUND || effectiveMaxPrice < priceMaxBound;

  // Filtered datasets
  const filteredVillages = useMemo(() => {
    return allVillages.filter((v) => {
      if (selectedVillageFilter && v.village_id !== selectedVillageFilter) return false;
      if (!matchesRegion(v.province, selectedLocation)) return false;
      return true;
    });
  }, [allVillages, selectedLocation, selectedVillageFilter]);

  const filteredProducts = useMemo(() => {
    return allProducts.filter((p) => {
      if (selectedVillageFilter && p.village !== selectedVillageFilter) return false;
      const prov = p.village_province || villageProvinceMap.get(p.village) || '';
      if (!matchesRegion(prov, selectedLocation)) return false;
      if (!matchesBudgetRange(p.base_price, minPrice, effectiveMaxPrice, priceMaxBound)) return false;
      return true;
    });
  }, [allProducts, selectedLocation, minPrice, effectiveMaxPrice, priceMaxBound, selectedVillageFilter, villageProvinceMap]);

  const filteredWorkshops = useMemo(() => {
    return allWorkshops.filter((w) => {
      if (selectedVillageFilter && w.village !== selectedVillageFilter) return false;
      const prov = w.village_province || villageProvinceMap.get(w.village) || w.location_address || '';
      if (!matchesRegion(prov, selectedLocation)) return false;
      if (!matchesBudgetRange(w.price_per_person, minPrice, effectiveMaxPrice, priceMaxBound)) return false;
      return true;
    });
  }, [allWorkshops, selectedLocation, minPrice, effectiveMaxPrice, priceMaxBound, selectedVillageFilter, villageProvinceMap]);

  const filteredArtisans = useMemo(() => {
    return allArtisans.filter((a) => {
      if (selectedVillageFilter && a.village !== selectedVillageFilter) return false;
      const prov = a.village_province || villageProvinceMap.get(a.village) || '';
      if (!matchesRegion(prov, selectedLocation)) return false;
      return true;
    });
  }, [allArtisans, selectedLocation, selectedVillageFilter, villageProvinceMap]);

  const filteredStories = useMemo(() => {
    return allStories.filter((s) => {
      if (selectedVillageFilter && s.village !== selectedVillageFilter) return false;
      const prov = villageProvinceMap.get(s.village) || '';
      if (!matchesRegion(prov, selectedLocation)) return false;
      if (appliedSearch.trim()) {
        const q = appliedSearch.toLowerCase();
        return (
          (s.title || '').toLowerCase().includes(q) ||
          (s.summary || '').toLowerCase().includes(q) ||
          (s.village_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allStories, selectedLocation, selectedVillageFilter, appliedSearch, villageProvinceMap]);

  // Curated recommendations feed combining real products & workshops
  // Fetch Hybrid AI Recommendations from Backend (ZERO client-side scoring!)
  const fetchPersonalizedRecs = useCallback(
    async (refresh = false) => {
      setIsLoadingRecs(true);
      try {
        const res = await recommendationsApi.getPersonalized({
          limit: 8,
          refresh,
        });
        if (res.success && res.data) {
          setRecData(res.data);
          if (refresh) {
            setDismissedRecKeys(new Set());
            showToast('Đã làm mới danh sách gợi ý cá nhân hóa!');
          }
        }
      } catch {
        // Keep previous recommendations on transient failure
      } finally {
        setIsLoadingRecs(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchPersonalizedRecs(false);
  }, [fetchPersonalizedRecs, isLoggedIn, userPrefs]);

  // Track SEARCH behavior when authenticated user searches
  useEffect(() => {
    const q = appliedSearch.trim();
    if (q.length >= 2 && getAccessToken()) {
      recommendationsApi.trackInteraction({
        target_type: 'PRODUCT',
        target_id: 0,
        action_type: 'SEARCH',
        metadata: { query: q },
      });
    }
  }, [appliedSearch]);

  const handleDismissRecommendation = async (
    e: React.MouseEvent,
    item: RecommendedItemDto
  ) => {
    e.stopPropagation();
    const key = `${item.target_type}:${item.id}`;
    setDismissedRecKeys((prev) => new Set(prev).add(key));
    if (getAccessToken()) {
      try {
        await recommendationsApi.submitFeedback({
          target_type: item.target_type,
          target_id: item.id,
          feedback_type: 'NOT_INTERESTED',
        });
      } catch {
        // Ignore
      }
    }
    showToast('Đã ẩn mục này khỏi danh sách gợi ý của bạn.');
  };

  const handleOpenRecommendedItem = (item: RecommendedItemDto) => {
    if (getAccessToken()) {
      recommendationsApi
        .submitFeedback({
          target_type: item.target_type,
          target_id: item.id,
          feedback_type: 'CLICKED',
        })
        .catch(() => {});
    }
    if (item.target_type === 'PRODUCT') {
      if (onSelectProduct) {
        onSelectProduct(item.slug || item.id);
      } else {
        const found = allProducts.find((p) => p.product_id === item.id);
        if (found) handleOpenProductModal(found);
      }
    } else if (item.target_type === 'WORKSHOP') {
      if (onSelectWorkshop) {
        onSelectWorkshop(item.slug || item.id);
      } else {
        const found = allWorkshops.find((w) => w.workshop_id === item.id);
        if (found) handleOpenWorkshopModal(found);
      }
    } else if (item.target_type === 'VILLAGE') {
      if (onSelectVillage) {
        onSelectVillage(item.slug || item.id);
      } else {
        onNavigateToVillages?.();
      }
    }
  };

  const visibleRecommendationItems = useMemo<RecommendedItemDto[]>(() => {
    if (!recData) return [];
    const source =
      activeRecTab === 'workshops'
        ? recData.workshops
        : activeRecTab === 'products'
          ? recData.products
          : activeRecTab === 'villages'
            ? recData.villages
            : recData.for_you;
    const filtered = (source || []).filter(
      (item) => !dismissedRecKeys.has(`${item.target_type}:${item.id}`)
    );
    return filtered.slice(0, recShowAll ? 8 : 4);
  }, [recData, activeRecTab, dismissedRecKeys, recShowAll]);

  const totalTabRecCount = useMemo(() => {
    if (!recData) return 0;
    const source =
      activeRecTab === 'workshops'
        ? recData.workshops
        : activeRecTab === 'products'
          ? recData.products
          : activeRecTab === 'villages'
            ? recData.villages
            : recData.for_you;
    return (source || []).filter(
      (item) => !dismissedRecKeys.has(`${item.target_type}:${item.id}`)
    ).length;
  }, [recData, activeRecTab, dismissedRecKeys]);

  // Dynamic regional stats derived from backend data
  const regionStats = useMemo(() => {
    return REGIONS.map((reg) => {
      const matchingVillages = allVillages.filter((v) => matchesRegion(v.province, reg.id));
      const matchingVillageIds = new Set(matchingVillages.map((v) => v.village_id));
      const artisanTotal = allArtisans.filter((a) => matchingVillageIds.has(a.village)).length;
      const productTotal = allProducts.filter((p) => matchingVillageIds.has(p.village)).length;
      return {
        ...reg,
        villageCount: matchingVillages.length,
        artisanCount: artisanTotal,
        productCount: productTotal,
      };
    });
  }, [allVillages, allArtisans, allProducts]);

  // Active filter helpers
  const hasActiveFilters =
    appliedSearch.trim() !== '' ||
    selectedLocation !== 'all' ||
    selectedType !== 'all' ||
    isBudgetFiltered ||
    selectedVillageFilter !== null;

  const selectedVillageName = useMemo(() => {
    if (!selectedVillageFilter) return null;
    return allVillages.find((v) => v.village_id === selectedVillageFilter)?.village_name || null;
  }, [selectedVillageFilter, allVillages]);

  const selectedLocationLabel = useMemo(() => {
    if (selectedLocation === 'all') return 'Tất cả tỉnh / thành phố';
    const foundRegion = REGIONS.find((r) => r.id === selectedLocation);
    return foundRegion ? foundRegion.title : selectedLocation;
  }, [selectedLocation]);

  const selectedTypeLabel = useMemo(() => {
    const labels: Record<FilterType, string> = {
      all: 'Trải nghiệm & SP',
      villages: 'Làng nghề truyền thống',
      products: 'Sản phẩm thủ công',
      workshops: 'Workshop thực hành',
      artisans: 'Nghệ nhân ưu tú',
    };
    return labels[selectedType];
  }, [selectedType]);

  const selectedBudgetLabel = useMemo(() => {
    if (!isBudgetFiltered) return 'Mọi mức giá';
    if (minPrice <= PRICE_MIN_BOUND && effectiveMaxPrice < priceMaxBound) {
      return `≤ ${formatCompactVND(effectiveMaxPrice)}`;
    }
    if (minPrice > PRICE_MIN_BOUND && effectiveMaxPrice >= priceMaxBound) {
      return `Từ ${formatCompactVND(minPrice)}`;
    }
    return `${formatCompactVND(minPrice)} – ${formatCompactVND(effectiveMaxPrice)}`;
  }, [isBudgetFiltered, minPrice, effectiveMaxPrice, priceMaxBound]);

  const handleMinSliderChange = (rawValue: number) => {
    const clamped = Math.max(PRICE_MIN_BOUND, Math.min(rawValue, effectiveMaxPrice - PRICE_STEP));
    setMinPrice(clamped);
  };

  const handleMaxSliderChange = (rawValue: number) => {
    const clamped = Math.min(priceMaxBound, Math.max(rawValue, minPrice + PRICE_STEP));
    setMaxPrice(clamped >= priceMaxBound ? null : clamped);
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setSelectedLocation('all');
    setSelectedType('all');
    setMinPrice(PRICE_MIN_BOUND);
    setMaxPrice(null);
    setSelectedVillageFilter(null);
    setActiveRecTab('all');
    setOpenDropdown(null);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOpenDropdown(null);
    setAppliedSearch(searchInput.trim());
    const target = document.getElementById('explore-results-anchor');
    if (target) {
      const y = target.getBoundingClientRect().top + window.scrollY - 96;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }
  };

  // Toggle favorite with real backend API
  const handleToggleFavorite = async (
    e: React.MouseEvent,
    targetType: 'PRODUCT' | 'WORKSHOP' | 'VILLAGE' | 'STORY',
    targetId: number
  ) => {
    e.stopPropagation();
    if (!isLoggedIn && !getAccessToken()) {
      showToast('Vui lòng đăng nhập để lưu vào bộ sưu tập yêu thích.');
      onNavigateToLogin?.();
      return;
    }

    const key = `${targetType}:${targetId}`;
    try {
      const res = await recommendationsApi.toggleFavorite(targetType, targetId);
      if (res.success && res.data) {
        setFavoriteKeys((prev) => {
          const next = new Set(prev);
          if (res.data.is_favorite) next.add(key);
          else next.delete(key);
          return next;
        });
        showToast(res.data.is_favorite ? 'Đã lưu vào danh sách yêu thích.' : 'Đã bỏ khỏi danh sách yêu thích.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể cập nhật mục yêu thích.');
    }
  };

  // Open Product Detail Modal (fetch variants & inventory from backend)
  const handleOpenProductModal = async (product: ProductDto) => {
    if (onSelectProduct) {
      onSelectProduct(product.slug || product.product_id);
      return;
    }
    setSelectedProduct(product);
    setSelectedVariantId(null);
    setProductQty(1);
    setIsLoadingProductDetail(true);
    try {
      const res = await discoveryApi.getProductDetail(product.product_id);
      if (res.success && res.data) {
        setSelectedProduct(res.data);
        if (res.data.variants && res.data.variants.length > 0) {
          setSelectedVariantId(res.data.variants[0].variant_id);
        }
      }
    } catch {
      // Keep list preview data if detail fetch fails
    } finally {
      setIsLoadingProductDetail(false);
    }
  };

  // Add Product to Cart via real backend API
  const handleAddToCart = async () => {
    if (!selectedProduct) return;
    if (!isLoggedIn && !getAccessToken()) {
      showToast('Vui lòng đăng nhập để thêm tác phẩm vào giỏ hàng.');
      setSelectedProduct(null);
      onNavigateToLogin?.();
      return;
    }

    setIsAddingToCart(true);
    try {
      const res = await ordersApi.addToCart({
        variant_id: selectedVariantId || undefined,
        product_id: selectedProduct.product_id,
        quantity: productQty,
      });
      if (res.success) {
        window.dispatchEvent(new CustomEvent('lc:cart-updated'));
        showToast(`Đã thêm "${selectedProduct.product_name}" vào giỏ hàng!`);
        setSelectedProduct(null);
      } else {
        showToast(res.message || 'Không thể thêm sản phẩm vào giỏ hàng.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể thêm sản phẩm vào giỏ hàng.');
    } finally {
      setIsAddingToCart(false);
    }
  };

  // Open Workshop Detail Modal (fetch real sessions from backend)
  const handleOpenWorkshopModal = async (workshop: WorkshopDto) => {
    if (onSelectWorkshop) {
      onSelectWorkshop(workshop.slug || workshop.workshop_id);
      return;
    }
    setSelectedWorkshop(workshop);
    setSelectedSessionId(null);
    setParticipantCount(workshop.min_participants || 1);
    setSpecialRequest('');
    setIsLoadingWorkshopDetail(true);
    try {
      const res = await discoveryApi.getWorkshopDetail(workshop.workshop_id);
      if (res.success && res.data) {
        setSelectedWorkshop(res.data);
        const openSession = res.data.sessions?.find((s) => s.status === 'OPEN' && s.remaining_seats > 0);
        if (openSession) {
          setSelectedSessionId(openSession.session_id);
        }
      }
    } catch {
      // Keep list preview data if detail fetch fails
    } finally {
      setIsLoadingWorkshopDetail(false);
    }
  };

  // Book Workshop via real backend API
  const handleBookWorkshop = async () => {
    if (!selectedWorkshop) return;
    if (!isLoggedIn && !getAccessToken()) {
      showToast('Vui lòng đăng nhập để đặt chỗ trải nghiệm workshop.');
      setSelectedWorkshop(null);
      onNavigateToLogin?.();
      return;
    }

    setIsSubmittingBooking(true);
    try {
      const res = await bookingsApi.createBooking({
        workshop_id: selectedWorkshop.workshop_id,
        session_id: selectedSessionId || undefined,
        participant_count: participantCount,
        special_request: specialRequest.trim() || undefined,
      });
      if (res.success) {
        showToast(`Đặt chỗ thành công cho "${selectedWorkshop.workshop_name}"!`);
        setSelectedWorkshop(null);
      } else {
        showToast(res.message || 'Không thể đặt lịch workshop.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể đặt lịch workshop.');
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const displayUserName =
    currentUser?.fullName || currentUser?.full_name || 'Khách trải nghiệm';

  const visibleVillages = showAllVillages || selectedType === 'villages'
    ? filteredVillages
    : filteredVillages.slice(0, 4);

  const visibleProducts = showAllProducts || selectedType === 'products'
    ? filteredProducts
    : filteredProducts.slice(0, 4);

  const visibleWorkshops = showAllWorkshops || selectedType === 'workshops'
    ? filteredWorkshops
    : filteredWorkshops.slice(0, 3);

  const showRecommendations = selectedType === 'all' && !selectedVillageFilter;
  const showVillagesSection = selectedType === 'all' || selectedType === 'villages';
  const showProductsSection = selectedType === 'all' || selectedType === 'products';
  const showWorkshopsSection = selectedType === 'all' || selectedType === 'workshops';
  const showArtisansSection = selectedType === 'artisans' || Boolean(selectedVillageFilter);
  const showStoriesSection = selectedType === 'all' || selectedType === 'villages';

  const renderSkeletonGrid = (count: number, colsClass: string) => (
    <div className={colsClass}>
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="explore-skeleton-card">
          <div className="explore-skeleton-block" style={{ height: 210, width: '100%' }} />
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="explore-skeleton-block" style={{ height: 12, width: '55%', borderRadius: 6 }} />
            <div className="explore-skeleton-block" style={{ height: 18, width: '90%', borderRadius: 6 }} />
            <div className="explore-skeleton-block" style={{ height: 14, width: '40%', borderRadius: 6, marginTop: 8 }} />
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="explore-page" id="kham-pha">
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
        activeNav={activeNav}
        onBackToHome={onBackToHome}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={onNavigateToProfile}
        onLogout={onLogout}
        onOpenExplore={() => scrollToSection('explore')}
        onNavigateSection={(section) => scrollToSection(section)}
        onOpenSearch={() => {
          window.scrollTo({ top: 0, behavior: 'smooth' });
          setTimeout(() => searchInputRef.current?.focus(), 250);
        }}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />

      <main className="explore-main">
        {/* ================================================================
            SECTION 1: HERO & UNIFIED SEARCH / FILTER BAR
           ================================================================ */}
        <section className="explore-hero-section">
          <div className="explore-container explore-hero-inner">
            <nav className="explore-breadcrumb" aria-label="Breadcrumb">
              <button
                type="button"
                className="explore-breadcrumb-link"
                onClick={onBackToHome}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 10.5L12 3l9 7.5" />
                  <path d="M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10" />
                </svg>
                Trang chủ
              </button>
              <span className="explore-breadcrumb-sep">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
              <span className="explore-breadcrumb-current">Khám phá</span>
            </nav>

            <div className="explore-hero-header">
              <div className="explore-hero-copy">
                <div className="explore-eyebrow">
                  <span className="explore-eyebrow-dot" />
                  <span>KHÁM PHÁ DI SẢN THỦ CÔNG</span>
                </div>
                <h1 className="explore-hero-title">
                  Khám phá làng nghề &amp; trải nghiệm thủ công
                </h1>
                <p className="explore-hero-subtitle">
                  Tìm những nét văn hóa địa phương độc đáo, gặp gỡ nghệ nhân và lựa chọn trải nghiệm phù hợp với hành trình của bạn.
                </p>
              </div>

              <div className="explore-trust-badge">
                <span className="explore-trust-badge-icon">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <polyline points="9 12 11 14 15 10" />
                  </svg>
                </span>
                <div className="explore-trust-badge-text">
                  <span className="explore-trust-badge-title">
                    {allVillages.length > 0 ? `${allVillages.length} Làng nghề` : 'Làng nghề di sản'}
                  </span>
                  <span className="explore-trust-badge-sub">Đã được chứng nhận nguồn gốc</span>
                </div>
              </div>
            </div>

            {/* Unified White Search & Multi-Facet Filter Bar */}
            <form onSubmit={handleSearchSubmit} className="explore-search-bar">
              <div className="explore-search-input-wrap">
                <svg className="explore-search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  ref={searchInputRef}
                  type="text"
                  className="explore-search-input"
                  placeholder="Tìm làng nghề, sản phẩm, workshop hoặc nghệ nhân..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
                {searchInput && (
                  <button
                    type="button"
                    className="explore-search-clear"
                    onClick={() => {
                      setSearchInput('');
                      setAppliedSearch('');
                    }}
                    aria-label="Xóa từ khóa"
                  >
                    ✕
                  </button>
                )}
              </div>

              <div ref={filterBarRef} className="explore-filter-selects">
                {/* Custom Dropdown 1: Địa điểm */}
                <div className="explore-dropdown-wrap">
                  <button
                    type="button"
                    className={`explore-filter-trigger ${openDropdown === 'location' ? 'is-open' : ''} ${selectedLocation !== 'all' ? 'has-value' : ''}`}
                    onClick={() => setOpenDropdown((cur) => (cur === 'location' ? null : 'location'))}
                    aria-expanded={openDropdown === 'location'}
                    aria-haspopup="listbox"
                  >
                    <span className="explore-filter-box-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                    </span>
                    <span className="explore-filter-box-text">
                      <span className="explore-filter-label">Địa điểm</span>
                      <span className="explore-filter-value">{selectedLocationLabel}</span>
                    </span>
                    <svg className="explore-filter-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>

                  {openDropdown === 'location' && (
                    <div className="explore-dropdown-popover explore-dropdown-location" role="listbox" aria-label="Chọn địa điểm">
                      <button
                        type="button"
                        className={`explore-dropdown-option ${selectedLocation === 'all' ? 'is-selected' : ''}`}
                        onClick={() => {
                          setSelectedLocation('all');
                          setSelectedVillageFilter(null);
                          setProvinceFilterQuery('');
                          setOpenDropdown(null);
                        }}
                      >
                        <span className="explore-dropdown-option-main">
                          <span className="explore-dropdown-dot all" />
                          <span>
                            <span className="explore-dropdown-option-title">Tất cả tỉnh / thành phố</span>
                            <span className="explore-dropdown-option-sub">Toàn bộ mạng lưới di sản Việt Nam</span>
                          </span>
                        </span>
                        {selectedLocation === 'all' && (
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
                              filteredProvinceOptions.map((prov) => {
                                const isSelected = selectedLocation === prov;
                                return (
                                  <button
                                    key={prov}
                                    type="button"
                                    className={`explore-dropdown-province-pill ${isSelected ? 'is-selected' : ''}`}
                                    onClick={() => {
                                      setSelectedLocation(prov);
                                      setSelectedVillageFilter(null);
                                      setProvinceFilterQuery('');
                                      setOpenDropdown(null);
                                    }}
                                  >
                                    <span>{prov}</span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Custom Dropdown 2: Loại hình */}
                <div className="explore-dropdown-wrap">
                  <button
                    type="button"
                    className={`explore-filter-trigger ${openDropdown === 'type' ? 'is-open' : ''} ${selectedType !== 'all' ? 'has-value' : ''}`}
                    onClick={() => setOpenDropdown((cur) => (cur === 'type' ? null : 'type'))}
                    aria-expanded={openDropdown === 'type'}
                    aria-haspopup="listbox"
                  >
                    <span className="explore-filter-box-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="12 2 2 7 12 12 22 7 12 2" />
                        <polyline points="2 17 12 22 22 17" />
                        <polyline points="2 12 12 17 22 12" />
                      </svg>
                    </span>
                    <span className="explore-filter-box-text">
                      <span className="explore-filter-label">Loại hình</span>
                      <span className="explore-filter-value">{selectedTypeLabel}</span>
                    </span>
                    <svg className="explore-filter-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>

                  {openDropdown === 'type' && (
                    <div className="explore-dropdown-popover explore-dropdown-type" role="listbox" aria-label="Chọn loại hình">
                      <div className="explore-dropdown-list">
                        {[
                          {
                            id: 'all' as FilterType,
                            title: 'Trải nghiệm & SP',
                            sub: 'Hiển thị trọn bộ di sản thủ công',
                            count: allVillages.length + allProducts.length + allWorkshops.length,
                          },
                          {
                            id: 'villages' as FilterType,
                            title: 'Làng nghề truyền thống',
                            sub: 'Điểm đến và cái nôi văn hóa cổ truyền',
                            count: allVillages.length,
                          },
                          {
                            id: 'products' as FilterType,
                            title: 'Sản phẩm thủ công',
                            sub: 'Tác phẩm độc bản chế tác tinh xảo',
                            count: allProducts.length,
                          },
                          {
                            id: 'workshops' as FilterType,
                            title: 'Workshop thực hành',
                            sub: 'Tự tay sáng tạo trực tiếp tại xưởng',
                            count: allWorkshops.length,
                          },
                          {
                            id: 'artisans' as FilterType,
                            title: 'Nghệ nhân ưu tú',
                            sub: 'Hồ sơ những người giữ lửa di sản',
                            count: allArtisans.length,
                          },
                        ].map((opt) => {
                          const isSelected = selectedType === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              className={`explore-dropdown-option ${isSelected ? 'is-selected' : ''}`}
                              onClick={() => {
                                setSelectedType(opt.id);
                                setOpenDropdown(null);
                              }}
                            >
                              <span className="explore-dropdown-option-main">
                                <span className={`explore-dropdown-type-icon ${isSelected ? 'is-selected' : ''}`}>
                                  {opt.id === 'all' && '✦'}
                                  {opt.id === 'villages' && '🏡'}
                                  {opt.id === 'products' && '🏺'}
                                  {opt.id === 'workshops' && '🎨'}
                                  {opt.id === 'artisans' && '★'}
                                </span>
                                <span>
                                  <span className="explore-dropdown-option-title">{opt.title}</span>
                                  <span className="explore-dropdown-option-sub">{opt.sub}</span>
                                </span>
                              </span>
                              <span className="explore-dropdown-option-right">
                                <span className="explore-dropdown-count">{opt.count}</span>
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

                {/* Custom Dropdown 3: Ngân sách (Interactive Dual-Thumb Price Slider) */}
                <div className="explore-dropdown-wrap">
                  <button
                    type="button"
                    className={`explore-filter-trigger ${openDropdown === 'budget' ? 'is-open' : ''} ${isBudgetFiltered ? 'has-value' : ''}`}
                    onClick={() => setOpenDropdown((cur) => (cur === 'budget' ? null : 'budget'))}
                    aria-expanded={openDropdown === 'budget'}
                    aria-haspopup="dialog"
                  >
                    <span className="explore-filter-box-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="2" y="5" width="20" height="14" rx="2" />
                        <line x1="2" y1="10" x2="22" y2="10" />
                      </svg>
                    </span>
                    <span className="explore-filter-box-text">
                      <span className="explore-filter-label">Ngân sách</span>
                      <span className="explore-filter-value">{selectedBudgetLabel}</span>
                    </span>
                    <svg className="explore-filter-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>

                  {openDropdown === 'budget' && (
                    <div className="explore-dropdown-popover explore-dropdown-budget" role="dialog" aria-label="Điều chỉnh khoảng ngân sách">
                      <div className="explore-budget-header">
                        <span className="explore-budget-title">Khoảng ngân sách</span>
                        <span className="explore-budget-live-pill">
                          {formatVND(minPrice)} – {effectiveMaxPrice >= priceMaxBound ? `${formatVND(priceMaxBound)}+` : formatVND(effectiveMaxPrice)}
                        </span>
                      </div>

                      {/* Dual-Thumb Interactive Range Slider */}
                      <div className="explore-range-slider-wrap">
                        <div className="explore-range-track-bg" />
                        <div
                          className="explore-range-track-active"
                          style={{
                            left: `${(minPrice / priceMaxBound) * 100}%`,
                            right: `${100 - (effectiveMaxPrice / priceMaxBound) * 100}%`,
                          }}
                        />
                        <input
                          type="range"
                          min={PRICE_MIN_BOUND}
                          max={priceMaxBound}
                          step={PRICE_STEP}
                          value={minPrice}
                          onChange={(e) => handleMinSliderChange(Number(e.target.value))}
                          className={`explore-range-input ${minPrice > priceMaxBound - PRICE_STEP * 4 ? 'thumb-top' : ''}`}
                          aria-label="Giá tối thiểu"
                        />
                        <input
                          type="range"
                          min={PRICE_MIN_BOUND}
                          max={priceMaxBound}
                          step={PRICE_STEP}
                          value={effectiveMaxPrice}
                          onChange={(e) => handleMaxSliderChange(Number(e.target.value))}
                          className="explore-range-input"
                          aria-label="Giá tối đa"
                        />
                      </div>

                      <div className="explore-range-scale">
                        <span>0₫</span>
                        <span>{formatCompactVND(priceMaxBound / 2)}</span>
                        <span>{formatCompactVND(priceMaxBound)}+</span>
                      </div>

                      {/* Direct Manual Numeric Inputs */}
                      <div className="explore-budget-inputs">
                        <label className="explore-budget-input-box">
                          <span>Từ</span>
                          <div className="explore-budget-input-row">
                            <input
                              type="number"
                              min={PRICE_MIN_BOUND}
                              max={effectiveMaxPrice - PRICE_STEP}
                              step={PRICE_STEP}
                              value={minPrice}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (!Number.isNaN(val)) handleMinSliderChange(val);
                              }}
                            />
                            <span className="explore-budget-currency">₫</span>
                          </div>
                        </label>
                        <span className="explore-budget-dash">—</span>
                        <label className="explore-budget-input-box">
                          <span>Đến</span>
                          <div className="explore-budget-input-row">
                            <input
                              type="number"
                              min={minPrice + PRICE_STEP}
                              max={priceMaxBound}
                              step={PRICE_STEP}
                              value={effectiveMaxPrice}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (!Number.isNaN(val)) handleMaxSliderChange(val);
                              }}
                            />
                            <span className="explore-budget-currency">₫</span>
                          </div>
                        </label>
                      </div>

                      {/* Optional Quick Presets */}
                      <div className="explore-budget-presets">
                        {[
                          { label: 'Mọi mức giá', min: 0, max: null as number | null },
                          { label: '≤ 500k', min: 0, max: 500000 },
                          { label: '500k – 1,5tr', min: 500000, max: 1500000 },
                          { label: '≥ 1,5tr', min: 1500000, max: null as number | null },
                        ].map((preset) => {
                          const isPresetActive =
                            minPrice === preset.min &&
                            (preset.max === null
                              ? effectiveMaxPrice >= priceMaxBound
                              : effectiveMaxPrice === preset.max);
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              className={`explore-budget-preset-chip ${isPresetActive ? 'is-selected' : ''}`}
                              onClick={() => {
                                setMinPrice(preset.min);
                                setMaxPrice(preset.max);
                              }}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="explore-budget-actions">
                        <button
                          type="button"
                          className="explore-budget-reset"
                          onClick={() => {
                            setMinPrice(PRICE_MIN_BOUND);
                            setMaxPrice(null);
                          }}
                        >
                          Đặt lại
                        </button>
                        <button
                          type="button"
                          className="explore-budget-apply"
                          onClick={() => setOpenDropdown(null)}
                        >
                          Áp dụng
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <button type="submit" className="explore-search-submit">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="4" y1="21" x2="4" y2="14" />
                  <line x1="4" y1="10" x2="4" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12" y2="3" />
                  <line x1="20" y1="21" x2="20" y2="16" />
                  <line x1="20" y1="12" x2="20" y2="3" />
                </svg>
                <span>Tìm kiếm</span>
              </button>
            </form>

            {/* Quick Filter Chips */}
            <div className="explore-quick-filters">
              <div className="explore-chips-group">
                <span className="explore-chips-label">Bộ lọc nhanh:</span>
                <button
                  type="button"
                  className={`explore-chip ${selectedType === 'all' && !selectedVillageFilter ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedType('all');
                    setSelectedVillageFilter(null);
                  }}
                >
                  Tất cả
                </button>
                <button
                  type="button"
                  className={`explore-chip ${selectedType === 'villages' ? 'active' : ''}`}
                  onClick={() => setSelectedType('villages')}
                >
                  Làng nghề truyền thống ({allVillages.length})
                </button>
                <button
                  type="button"
                  className={`explore-chip ${selectedType === 'products' ? 'active' : ''}`}
                  onClick={() => setSelectedType('products')}
                >
                  Sản phẩm độc bản ({allProducts.length})
                </button>
                <button
                  type="button"
                  className={`explore-chip ${selectedType === 'workshops' ? 'active' : ''}`}
                  onClick={() => setSelectedType('workshops')}
                >
                  Workshop thực hành ({allWorkshops.length})
                </button>
                <button
                  type="button"
                  className={`explore-chip ${selectedType === 'artisans' ? 'active' : ''}`}
                  onClick={() => setSelectedType('artisans')}
                >
                  <svg className="explore-chip-star" width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                  <span>Nghệ nhân ưu tú ({allArtisans.length})</span>
                </button>
              </div>

              {hasActiveFilters && (
                <button type="button" className="explore-reset-btn" onClick={handleResetFilters}>
                  <span>✕</span>
                  <span>
                    {selectedVillageName ? `Lọc: ${selectedVillageName} · Xóa` : 'Xóa bộ lọc'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </section>

        <div id="explore-results-anchor" />

        {/* Backend connection error banner if any */}
        {loadError && (
          <section className="explore-section explore-section-cream">
            <div className="explore-container">
              <div className="explore-empty-box">
                <h3 className="explore-empty-title">Không thể tải dữ liệu từ máy chủ</h3>
                <p className="explore-empty-desc">{loadError}</p>
                <button
                  type="button"
                  className="explore-btn-primary"
                  onClick={() => fetchExploreData(appliedSearch)}
                >
                  Thử kết nối lại
                </button>
              </div>
            </div>
          </section>
        )}

        {/* ================================================================
            SECTION 2: GỢI Ý DÀNH CHO BẠN (SMART RECOMMENDATIONS)
           ================================================================ */}
        {showRecommendations && (
          <section className="explore-section explore-section-cream">
            <div className="explore-container">
              <div className="explore-section-header">
                <div className="explore-section-heading-group">
                  <div className="explore-section-eyebrow-row">
                    <span className="explore-eyebrow">
                      {recData?.meta?.mode === 'hybrid'
                        ? 'HỆ THỐNG GỢI Ý AI HYBRID · SỞ THÍCH + HÀNH VI'
                        : recData?.meta?.mode === 'initial_only' || recData?.meta?.mode === 'initial_only_privacy'
                          ? 'HỆ THỐNG GỢI Ý AI · DỰA TRÊN SỞ THÍCH CỦA BẠN'
                          : recData?.meta?.mode === 'behavior_only'
                            ? 'HỆ THỐNG GỢI Ý AI · DỰA TRÊN HÀNH VI TRẢI NGHIỆM'
                            : 'HỆ THỐNG GỢI Ý AI · TINH HOA NỔI BẬT'}
                    </span>
                    <span className="explore-profile-pill-dot" />
                    <span className="explore-profile-pill-name">{displayUserName}</span>
                  </div>
                  <h2 className="explore-section-title">Gợi ý dành cho bạn</h2>
                  <p className="explore-section-subtitle">
                    Đề xuất cá nhân hóa Workshop, Sản phẩm thủ công và Làng nghề phù hợp nhất với bạn.
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div className="explore-pill-tabs" role="tablist" aria-label="Lọc gợi ý">
                    {[
                      { id: 'all' as RecTab, label: 'Dành cho bạn' },
                      { id: 'workshops' as RecTab, label: 'Workshop gợi ý' },
                      { id: 'products' as RecTab, label: 'Sản phẩm hợp gu' },
                      { id: 'villages' as RecTab, label: 'Khám phá Làng nghề' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={activeRecTab === tab.id}
                        className={`explore-pill-tab ${activeRecTab === tab.id ? 'active' : ''}`}
                        onClick={() => {
                          setActiveRecTab(tab.id);
                          setRecShowAll(false);
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="explore-btn-soft"
                    onClick={() => fetchPersonalizedRecs(true)}
                    disabled={isLoadingRecs}
                    title="Làm mới danh sách gợi ý AI"
                    style={{ padding: '7px 13px', fontSize: 12.5 }}
                  >
                    {isLoadingRecs ? 'Đang làm mới...' : '↻ Làm mới'}
                  </button>
                </div>
              </div>

              {isLoadingRecs && visibleRecommendationItems.length === 0 ? (
                renderSkeletonGrid(4, 'explore-grid-4')
              ) : visibleRecommendationItems.length === 0 ? (
                <div className="explore-empty-box">
                  <h3 className="explore-empty-title">Chưa có gợi ý phù hợp trong mục này</h3>
                  <p className="explore-empty-desc">
                    Hãy bấm Làm mới hoặc cập nhật sở thích trong Hồ sơ cá nhân để nhận đề xuất mới nhất.
                  </p>
                  <button
                    type="button"
                    className="explore-btn-soft"
                    onClick={() => fetchPersonalizedRecs(true)}
                  >
                    Làm mới gợi ý
                  </button>
                </div>
              ) : (
                <>
                  <div className="explore-grid-4">
                    {visibleRecommendationItems.map((item) => {
                      const isFav = favoriteKeys.has(`${item.target_type}:${item.id}`);
                      const isWorkshop = item.target_type === 'WORKSHOP';
                      const isVillage = item.target_type === 'VILLAGE';
                      const badgeLabel = isWorkshop
                        ? item.remaining_seats
                          ? `Workshop · Còn ${item.remaining_seats} chỗ`
                          : 'Workshop trải nghiệm'
                        : isVillage
                          ? `Làng nghề · ${item.location || 'Việt Nam'}`
                          : `Sản phẩm · ${item.category_name || 'Thủ công'}`;

                      return (
                        <article
                          key={`rec-${item.target_type}-${item.id}`}
                          className="explore-card"
                        >
                          <div className="explore-card-media">
                            <img
                              src={item.image_url || FALLBACK_IMAGE}
                              alt={item.title}
                              loading="lazy"
                            />
                            <span
                              className={`explore-card-badge ${isWorkshop ? 'clay' : 'forest'}`}
                            >
                              {badgeLabel}
                            </span>
                            <button
                              type="button"
                              className={`explore-fav-btn ${isFav ? 'is-favorited' : ''}`}
                              onClick={(e) =>
                                handleToggleFavorite(e, item.target_type, item.id)
                              }
                              title={isFav ? 'Bỏ lưu' : 'Lưu vào yêu thích'}
                              aria-label="Lưu yêu thích"
                            >
                              <svg
                                width="15"
                                height="15"
                                viewBox="0 0 24 24"
                                fill={isFav ? 'currentColor' : 'none'}
                                stroke="currentColor"
                                strokeWidth="2.1"
                              >
                                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                              </svg>
                            </button>
                          </div>

                          <div className="explore-card-body">
                            <div>
                              <div className="explore-card-meta-row">
                                <span className="explore-card-meta-label">
                                  {item.village_name || item.subtitle || 'LocalCraft'}
                                  {item.location && !isVillage ? ` · ${item.location}` : ''}
                                </span>
                                {item.average_rating ? (
                                  <span className="explore-card-rating">
                                    ★ {item.average_rating.toFixed(1)}
                                  </span>
                                ) : isWorkshop && item.duration_minutes ? (
                                  <span className="explore-card-duration-tag">
                                    {formatDurationHours(item.duration_minutes)}
                                  </span>
                                ) : null}
                              </div>
                              <h3 className="explore-card-title">{item.title}</h3>
                              <p
                                style={{
                                  margin: '6px 0 0',
                                  fontSize: 12,
                                  color: '#5a6662',
                                  lineHeight: 1.45,
                                  background: '#faf7f1',
                                  padding: '6px 8px',
                                  borderRadius: 8,
                                  border: '1px solid #efe7da',
                                }}
                              >
                                {item.reason}
                              </p>
                            </div>

                            <div className="explore-card-footer" style={{ marginTop: 10 }}>
                              <div className="explore-price-block">
                                {isVillage ? (
                                  <>
                                    <span className="explore-price-caption">Di sản làng nghề</span>
                                    <span className="explore-price-value" style={{ fontSize: 13 }}>
                                      {item.product_count ?? 0} SP · {item.workshop_count ?? 0} WS
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className="explore-price-caption">
                                      {isWorkshop ? 'Học phí' : 'Giá tác phẩm'}
                                    </span>
                                    <span className="explore-price-value">
                                      {formatVND(item.price || 0)}
                                      {isWorkshop && (
                                        <span className="explore-price-unit">/người</span>
                                      )}
                                    </span>
                                  </>
                                )}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <button
                                  type="button"
                                  onClick={(e) => handleDismissRecommendation(e, item)}
                                  title="Không quan tâm mục này"
                                  style={{
                                    border: '1px solid #e2d8c7',
                                    background: '#ffffff',
                                    color: '#6b7672',
                                    borderRadius: 8,
                                    padding: '6px 8px',
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Ẩn
                                </button>
                                <button
                                  type="button"
                                  className="explore-btn-soft"
                                  onClick={() => handleOpenRecommendedItem(item)}
                                >
                                  Xem chi tiết
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {totalTabRecCount > 4 && (
                    <div style={{ textAlign: 'center', marginTop: 18 }}>
                      <button
                        type="button"
                        className="explore-btn-soft"
                        onClick={() => setRecShowAll((prev) => !prev)}
                      >
                        {recShowAll ? 'Thu gọn gợi ý' : `Xem thêm (${totalTabRecCount - 4} gợi ý)`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {/* ================================================================
            SECTION 3: LÀNG NGHỀ NỔI BẬT
           ================================================================ */}
        {showVillagesSection && (
          <section className="explore-section explore-section-sand" id="lang-nghe">
            <div className="explore-container">
              <div className="explore-section-header">
                <div className="explore-section-heading-group">
                  <span className="explore-eyebrow">CÁI NÔI VĂN HÓA &amp; DI SẢN NGÀN ĐỜI</span>
                  <h2 className="explore-section-title">Làng nghề nổi bật</h2>
                  <p className="explore-section-subtitle">
                    Khám phá những điểm đến lưu giữ tinh hoa thủ công Việt Nam.
                  </p>
                </div>

                {(onNavigateToVillages || (filteredVillages.length > 4 && selectedType !== 'villages')) && (
                  <button
                    type="button"
                    className="explore-section-link"
                    onClick={() => {
                      if (onNavigateToVillages) {
                        onNavigateToVillages();
                      } else {
                        setShowAllVillages((prev) => !prev);
                      }
                    }}
                  >
                    <span>
                      {onNavigateToVillages
                        ? `Xem tất cả ${allVillages.length} làng nghề`
                        : showAllVillages
                        ? 'Thu gọn danh sách'
                        : `Xem tất cả ${filteredVillages.length} làng nghề`}
                    </span>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </button>
                )}
              </div>

              {isLoading ? (
                renderSkeletonGrid(4, 'explore-grid-4')
              ) : visibleVillages.length === 0 ? (
                <div className="explore-empty-box">
                  <h3 className="explore-empty-title">Không tìm thấy làng nghề phù hợp</h3>
                  <p className="explore-empty-desc">
                    Thử tìm với từ khóa khác hoặc chọn "Tất cả vùng" để xem toàn bộ mạng lưới làng nghề.
                  </p>
                  <button type="button" className="explore-btn-soft" onClick={handleResetFilters}>
                    Hiển thị tất cả làng nghề
                  </button>
                </div>
              ) : (
                <div className="explore-grid-4">
                  {visibleVillages.map((v) => (
                    <article key={v.village_id} className="explore-card">
                      <div className="explore-village-media">
                        <img
                          src={v.cover_image_url || FALLBACK_IMAGE}
                          alt={v.village_name}
                          loading="lazy"
                        />
                        <div className="explore-village-gradient" />
                        <span className="explore-village-tag">
                          {v.status === 'ACTIVE' ? 'Di sản xác thực' : 'Làng nghề cổ'}
                        </span>
                        <div className="explore-village-overlay-text">
                          <span className="explore-village-location">
                            {[v.district, v.province].filter(Boolean).join(', ')}
                          </span>
                          <h3 className="explore-village-name">{v.village_name}</h3>
                        </div>
                      </div>

                      <div className="explore-card-body">
                        <p className="explore-village-desc">{v.description}</p>
                        <div className="explore-village-footer">
                          <span className="explore-village-stat">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                              <circle cx="9" cy="7" r="4" />
                              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                            </svg>
                            <span>
                              {(v.artisan_count ?? 0) > 0
                                ? `${v.artisan_count} Nghệ nhân`
                                : `${v.story_count ?? 0} Ký sự`}
                            </span>
                          </span>
                          <button
                            type="button"
                            className="explore-village-cta"
                            onClick={() => {
                              if (onSelectVillage) {
                                onSelectVillage(v.slug || v.village_id);
                              } else {
                                setSelectedVillage(v);
                              }
                            }}
                          >
                            <span>Khám phá làng nghề</span>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                              <polyline points="9 18 15 12 9 6" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ================================================================
            SECTION 4: SẢN PHẨM THỦ CÔNG NỔI BẬT
           ================================================================ */}
        {showProductsSection && (
          <section className="explore-section explore-section-cream" id="san-pham">
            <div className="explore-container">
              <div className="explore-section-header">
                <div className="explore-section-heading-group">
                  <span className="explore-eyebrow">TUYỂN TẬP TÁC PHẨM ĐỘC BẢN</span>
                  <h2 className="explore-section-title">Sản phẩm thủ công nổi bật</h2>
                  <p className="explore-section-subtitle">
                    Những tác phẩm mang dấu ấn, tâm huyết và chữ ký của nghệ nhân.
                  </p>
                </div>

                {filteredProducts.length > 4 && selectedType !== 'products' && (
                  <button
                    type="button"
                    className="explore-section-link"
                    onClick={() => setShowAllProducts((prev) => !prev)}
                  >
                    <span>
                      {showAllProducts ? 'Thu gọn sản phẩm' : `Xem tất cả ${filteredProducts.length} sản phẩm`}
                    </span>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </button>
                )}
              </div>

              {isLoading ? (
                renderSkeletonGrid(4, 'explore-grid-4')
              ) : visibleProducts.length === 0 ? (
                <div className="explore-empty-box">
                  <h3 className="explore-empty-title">Chưa có tác phẩm phù hợp tiêu chí lọc</h3>
                  <p className="explore-empty-desc">
                    Hãy điều chỉnh khoảng ngân sách hoặc khu vực địa lý để khám phá thêm tác phẩm thủ công.
                  </p>
                  <button type="button" className="explore-btn-soft" onClick={handleResetFilters}>
                    Xem tất cả sản phẩm
                  </button>
                </div>
              ) : (
                <div className="explore-grid-4">
                  {visibleProducts.map((p, idx) => {
                    const isFav = favoriteKeys.has(`PRODUCT:${p.product_id}`);
                    const badgeTones: Array<'sage' | 'stone' | 'peach'> = ['sage', 'stone', 'peach', 'stone'];
                    const badgeTone = badgeTones[idx % badgeTones.length];
                    return (
                      <article key={p.product_id} className="explore-card">
                        <div className="explore-card-media explore-card-media-tall">
                          <img
                            src={p.cover_image_url || FALLBACK_IMAGE}
                            alt={p.product_name}
                            loading="lazy"
                          />
                          <span className={`explore-card-badge ${badgeTone}`}>
                            {p.category_name || 'Thủ công 100%'}
                          </span>
                          <button
                            type="button"
                            className={`explore-fav-btn ${isFav ? 'is-favorited' : ''}`}
                            onClick={(e) => handleToggleFavorite(e, 'PRODUCT', p.product_id)}
                            title={isFav ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
                            aria-label="Yêu thích sản phẩm"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill={isFav ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.1">
                              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                            </svg>
                          </button>
                        </div>

                        <div className="explore-card-body">
                          <div>
                            <div className="explore-card-meta-row">
                              <span className="explore-card-meta-label">
                                {p.artisan_name ? `${p.artisan_name} · ` : ''}
                                {p.village_name}
                              </span>
                              <span className="explore-card-rating">
                                {p.average_rating ? `★ ${p.average_rating.toFixed(1)}` : 'Chưa có đánh giá'}
                              </span>
                            </div>
                            <h3 className="explore-card-title">{p.product_name}</h3>
                          </div>

                          <div className="explore-card-footer">
                            <span className="explore-price-value">{formatVND(p.base_price)}</span>
                            <button
                              type="button"
                              className="explore-btn-primary"
                              onClick={() => handleOpenProductModal(p)}
                            >
                              Xem sản phẩm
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
        )}

        {/* ================================================================
            SECTION 5: TRẢI NGHIỆM ĐƯỢC YÊU THÍCH (WORKSHOPS)
           ================================================================ */}
        {showWorkshopsSection && (
          <section className="explore-section explore-section-sand" id="trai-nghiem">
            <div className="explore-container">
              <div className="explore-section-header">
                <div className="explore-section-heading-group">
                  <span className="explore-eyebrow">TƯƠNG TÁC TRỰC TIẾP CÙNG NGHỆ NHÂN</span>
                  <h2 className="explore-section-title">Trải nghiệm được yêu thích</h2>
                  <p className="explore-section-subtitle">
                    Tự tay sáng tạo và khám phá văn hóa cùng những nghệ nhân địa phương.
                  </p>
                </div>

                {filteredWorkshops.length > 3 && selectedType !== 'workshops' && (
                  <button
                    type="button"
                    className="explore-section-link"
                    onClick={() => setShowAllWorkshops((prev) => !prev)}
                  >
                    <span>
                      {showAllWorkshops ? 'Thu gọn workshop' : `Xem tất cả ${filteredWorkshops.length} workshop`}
                    </span>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </button>
                )}
              </div>

              {isLoading ? (
                renderSkeletonGrid(3, 'explore-grid-3')
              ) : visibleWorkshops.length === 0 ? (
                <div className="explore-empty-box">
                  <h3 className="explore-empty-title">Chưa có workshop phù hợp tiêu chí lọc</h3>
                  <p className="explore-empty-desc">
                    Thử mở rộng khu vực hoặc ngân sách để xem lịch các lớp thực hành thủ công mới nhất.
                  </p>
                  <button type="button" className="explore-btn-soft" onClick={handleResetFilters}>
                    Xem tất cả workshop
                  </button>
                </div>
              ) : (
                <div className="explore-grid-3">
                  {visibleWorkshops.map((w, idx) => {
                    const seats = w.remaining_seats ?? 0;
                    const avatarTone = idx % 3 === 1 ? 'clay' : idx % 3 === 2 ? 'sage' : '';
                    const instructorName = w.artisan_name || `Nghệ nhân ${w.village_name}`;
                    return (
                      <article key={w.workshop_id} className="explore-card explore-workshop-card">
                        {w.cover_image_url && (
                          <div className="explore-workshop-thumb">
                            <img src={w.cover_image_url} alt={w.workshop_name} loading="lazy" />
                          </div>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
                          <div className="explore-workshop-top">
                            <span className={`explore-workshop-seat-pill ${seats > 0 && seats <= 6 ? 'limited' : ''}`}>
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <circle cx="12" cy="12" r="10" />
                                <polyline points="12 6 12 12 16 14" />
                              </svg>
                              {seats > 0 ? `Còn ${seats} chỗ` : 'Mở đặt chỗ hằng tuần'}
                            </span>
                            <span className="explore-workshop-location">
                              {w.village_name}
                              {w.village_province ? `, ${w.village_province}` : ''}
                            </span>
                          </div>

                          <h3 className="explore-workshop-title">{w.workshop_name}</h3>

                          <div className="explore-instructor-row">
                            <span className={`explore-instructor-avatar ${avatarTone}`}>
                              {instructorName.charAt(0).toUpperCase()}
                            </span>
                            <span className="explore-instructor-text">
                              Hướng dẫn: <strong>{instructorName}</strong>
                            </span>
                          </div>

                          <div className="explore-workshop-pills">
                            <div className="explore-workshop-info-pill time">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                <circle cx="12" cy="12" r="10" />
                                <polyline points="12 6 12 12 16 14" />
                              </svg>
                              <span>{formatDurationHours(w.duration_minutes)} thực hành</span>
                            </div>
                            <div className="explore-workshop-info-pill date">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                <rect x="3" y="4" width="18" height="18" rx="2" />
                                <line x1="16" y1="2" x2="16" y2="6" />
                                <line x1="8" y1="2" x2="8" y2="6" />
                                <line x1="3" y1="10" x2="21" y2="10" />
                              </svg>
                              <span>{formatSessionDate(w.next_session_at)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="explore-card-footer">
                          <div className="explore-price-block">
                            <span className="explore-price-caption">Học phí</span>
                            <span className="explore-price-value">
                              {formatVND(w.price_per_person)}
                              <span className="explore-price-unit">/người</span>
                            </span>
                          </div>
                          <button
                            type="button"
                            className="explore-btn-clay"
                            onClick={() => handleOpenWorkshopModal(w)}
                          >
                            Xem trải nghiệm
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ================================================================
            SECTION 5B: NGHỆ NHÂN ƯU TÚ (NON-LOGIN CULTURAL PROFILES)
           ================================================================ */}
        {showArtisansSection && (
          <section className="explore-section explore-section-cream" id="nghe-nhan">
            <div className="explore-container">
              <div className="explore-section-header">
                <div className="explore-section-heading-group">
                  <span className="explore-eyebrow">HỒ SƠ VĂN HÓA NGHỆ NHÂN LÀNG NGHỀ</span>
                  <h2 className="explore-section-title">Nghệ nhân ưu tú giữ lửa di sản</h2>
                  <p className="explore-section-subtitle">
                    Gặp gỡ các nghệ nhân tiêu biểu thuộc các làng nghề truyền thống Việt Nam.
                  </p>
                </div>
              </div>

              {isLoading ? (
                renderSkeletonGrid(3, 'explore-grid-3')
              ) : filteredArtisans.length === 0 ? (
                <div className="explore-empty-box">
                  <h3 className="explore-empty-title">Chưa có hồ sơ nghệ nhân phù hợp</h3>
                  <p className="explore-empty-desc">
                    Vui lòng thử chọn tất cả vùng để xem đầy đủ hồ sơ các nghệ nhân di sản.
                  </p>
                  <button type="button" className="explore-btn-soft" onClick={handleResetFilters}>
                    Xem tất cả
                  </button>
                </div>
              ) : (() => {
                const ARTISAN_PAGE_SIZE = 6;
                const totalArtisanPages = Math.max(1, Math.ceil(filteredArtisans.length / ARTISAN_PAGE_SIZE));
                const safeArtisanPage = Math.min(artisansPage, totalArtisanPages);
                const pagedArtisans = filteredArtisans.slice(
                  (safeArtisanPage - 1) * ARTISAN_PAGE_SIZE,
                  safeArtisanPage * ARTISAN_PAGE_SIZE
                );
                return (
                <>
                <div className="explore-grid-3">
                  {pagedArtisans.map((artisan) => (
                    <article key={artisan.artisan_id} className="explore-card explore-artisan-card">
                      <div className="explore-artisan-header">
                        {artisan.avatar_url ? (
                          <img
                            src={artisan.avatar_url}
                            alt={artisan.display_name}
                            className="explore-artisan-avatar"
                            loading="lazy"
                          />
                        ) : (
                          <div className="explore-artisan-avatar">
                            {artisan.display_name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <h3 className="explore-artisan-name">{artisan.display_name}</h3>
                          <p className="explore-artisan-village">
                            {artisan.village_name}
                            {artisan.village_province ? ` · ${artisan.village_province}` : ''}
                          </p>
                        </div>
                      </div>
                      <p className="explore-artisan-bio">{artisan.bio}</p>
                      <div className="explore-card-footer">
                        <span className="explore-card-meta-label">
                          {artisan.experience_years} năm kinh nghiệm · {artisan.product_count ?? 0} tác phẩm
                        </span>
                        <button
                          type="button"
                          className="explore-btn-soft"
                          onClick={() => {
                            if (onSelectVillage) {
                              onSelectVillage(artisan.village);
                            } else {
                              setSelectedVillageFilter(artisan.village);
                              setSelectedType('all');
                              const el = document.getElementById('san-pham');
                              el?.scrollIntoView({ behavior: 'smooth' });
                            }
                          }}
                        >
                          Xem làng nghề
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
                <Pagination
                  currentPage={safeArtisanPage}
                  totalItems={filteredArtisans.length}
                  pageSize={ARTISAN_PAGE_SIZE}
                  itemLabel="nghệ nhân"
                  onPageChange={(page) => {
                    setArtisansPage(page);
                    document.getElementById('nghe-nhan')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                />
                </>
                );
              })()}
            </div>
          </section>
        )}

        {/* ================================================================
            SECTION 6: ĐẰNG SAU MỖI SẢN PHẨM LÀ MỘT CÂU CHUYỆN (STORIES)
           ================================================================ */}
        {showStoriesSection && (
          <section className="explore-section explore-section-cream" id="ky-su">
            <div className="explore-container">
              <div className="explore-section-header">
                <div className="explore-section-heading-group">
                  <span className="explore-eyebrow">GÓC NHÌN NHÂN VĂN &amp; KÝ ỨC LÀNG NGHỀ</span>
                  <h2 className="explore-section-title">Đằng sau mỗi sản phẩm là một câu chuyện</h2>
                </div>
                <p className="explore-section-subtitle">
                  Gặp gỡ những con người giữ lửa văn hóa qua nhiều biến thiên thời gian.
                </p>
              </div>

              {isLoading ? (
                renderSkeletonGrid(2, 'explore-grid-2')
              ) : filteredStories.length === 0 ? (
                <div className="explore-empty-box">
                  <h3 className="explore-empty-title">Chưa có ký sự phù hợp bộ lọc hiện tại</h3>
                  <p className="explore-empty-desc">
                    Xóa bộ lọc để đọc trọn bộ ký sự văn hóa từ các làng nghề truyền thống.
                  </p>
                </div>
              ) : (() => {
                const STORY_PAGE_SIZE = 4;
                const totalStoryPages = Math.max(1, Math.ceil(filteredStories.length / STORY_PAGE_SIZE));
                const safeStoryPage = Math.min(storiesPage, totalStoryPages);
                const pagedStories = filteredStories.slice(
                  (safeStoryPage - 1) * STORY_PAGE_SIZE,
                  safeStoryPage * STORY_PAGE_SIZE
                );
                return (
                <>
                <div className="explore-grid-2">
                  {pagedStories.map((story) => (
                    <article key={story.story_id} className="explore-card explore-story-card">
                      <div className="explore-story-media" style={{ position: 'relative' }}>
                        <img
                          src={story.cover_image_url || FALLBACK_IMAGE}
                          alt={story.title}
                          loading="lazy"
                        />
                        <div className="explore-story-media-overlay" />
                        <button
                          type="button"
                          aria-label="Lưu câu chuyện yêu thích"
                          onClick={(e) => handleToggleFavorite(e, 'STORY', story.story_id)}
                          style={{
                            position: 'absolute',
                            top: 12,
                            right: 12,
                            width: 34,
                            height: 34,
                            borderRadius: '50%',
                            border: 'none',
                            background: 'rgba(255,255,255,0.92)',
                            color: favoriteKeys.has(`STORY:${story.story_id}`) ? '#C93B2B' : '#414846',
                            fontSize: 16,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
                          }}
                        >
                          {favoriteKeys.has(`STORY:${story.story_id}`) ? '♥' : '♡'}
                        </button>
                      </div>
                      <div className="explore-story-content">
                        <div>
                          <div className="explore-story-kicker">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                            </svg>
                            <span>
                              {story.village_name} · {estimateReadMinutes(story.content)} phút đọc
                            </span>
                          </div>
                          <h3 className="explore-story-title">{story.title}</h3>
                          <p className="explore-story-summary">{story.summary}</p>
                        </div>

                        <button
                          type="button"
                          className="explore-story-read-btn"
                          onClick={() => setSelectedStory(story)}
                        >
                          <span>Đọc câu chuyện</span>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                            <line x1="5" y1="12" x2="19" y2="12" />
                            <polyline points="12 5 19 12 12 19" />
                          </svg>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
                <Pagination
                  currentPage={safeStoryPage}
                  totalItems={filteredStories.length}
                  pageSize={STORY_PAGE_SIZE}
                  itemLabel="câu chuyện"
                  onPageChange={(page) => {
                    setStoriesPage(page);
                    document.getElementById('ky-su')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                />
                </>
                );
              })()}
            </div>
          </section>
        )}

        {/* ================================================================
            SECTION 7: KHÁM PHÁ THEO ĐỊA ĐIỂM (REGIONAL MAP)
           ================================================================ */}
        <section className="explore-section explore-section-sand">
          <div className="explore-container">
            <div className="explore-section-header">
              <div className="explore-section-heading-group">
                <span className="explore-eyebrow">BẢN ĐỒ LÀNG NGHỀ VIỆT NAM</span>
                <h2 className="explore-section-title">Khám phá theo địa điểm</h2>
                <p className="explore-section-subtitle">
                  Lựa chọn hành trình theo các vùng kinh đô và cái nôi thủ công Việt Nam.
                </p>
              </div>
            </div>

            {/* Interactive Leaflet Multi-Pin Vietnam Craft Villages Map */}
            <VietnamVillagesMap
              villages={
                selectedLocation === 'all'
                  ? allVillages
                  : allVillages.filter((v) => matchesRegion(v.province, selectedLocation))
              }
              selectedRegion={selectedLocation}
              onSelectVillage={(slugOrId) => onSelectVillage?.(slugOrId)}
              onFilterByVillage={(v) => {
                setSelectedVillageFilter(v.village_id);
                setSelectedType('all');
                const anchor =
                  document.getElementById('lang-nghe') ||
                  document.getElementById('explore-results-anchor');
                if (anchor) {
                  const y = anchor.getBoundingClientRect().top + window.scrollY - 92;
                  window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
                }
                showToast(`Đang lọc sản phẩm & workshop của ${v.village_name}`);
              }}
              onResetRegion={() => {
                setSelectedLocation('all');
                setSelectedVillageFilter(null);
                showToast('Đã hiển thị toàn bộ làng nghề trên bản đồ Việt Nam.');
              }}
            />

            <div className="explore-grid-4">
              {regionStats.map((reg, idx) => {
                const isSelected = selectedLocation === reg.id;
                return (
                  <button
                    key={reg.id}
                    type="button"
                    className={`explore-region-card ${isSelected ? 'active' : ''}`}
                    onClick={() => {
                      const nextLoc = isSelected ? 'all' : reg.id;
                      setSelectedLocation(nextLoc);
                      setSelectedVillageFilter(null);
                      setSelectedType('all');
                      showToast(
                        nextLoc === 'all'
                          ? 'Đã hiển thị tất cả vùng di sản trên bản đồ.'
                          : `Đang hiển thị các làng nghề thuộc ${reg.title} trên bản đồ.`
                      );
                    }}
                  >
                    <div className="explore-region-decor" />
                    <div>
                      <div
                        className="explore-region-icon-box"
                        style={{ backgroundColor: reg.color }}
                      >
                        {idx === 0 && (
                          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                            <path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" />
                          </svg>
                        )}
                        {idx === 1 && (
                          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                          </svg>
                        )}
                        {idx === 2 && (
                          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                            <circle cx="12" cy="12" r="9" />
                            <path d="M12 3v18M3 12h18" />
                          </svg>
                        )}
                        {idx === 3 && (
                          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                            <path d="M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
                          </svg>
                        )}
                      </div>
                      <h3 className="explore-region-title">{reg.title}</h3>
                      <p className="explore-region-subtitle">{reg.subtitle}</p>
                    </div>

                    <div className="explore-region-footer">
                      <span className="explore-region-count">
                        {reg.villageCount} Làng nghề · {reg.productCount} Sản phẩm
                      </span>
                      <svg className="explore-region-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Synchronized Shared Footer */}
      <Footer
        onBackToHome={onBackToHome}
        onNavigateSection={(section) => scrollToSection(section)}
      />

      {/* Synchronized Floating Action Bubbles */}
      <FloatingActionBubbles />

      {/* ================================================================
          INTERACTIVE DETAIL MODALS (VILLAGE, PRODUCT, WORKSHOP, STORY)
         ================================================================ */}

      {/* Village Detail Modal */}
      <Modal
        isOpen={!!selectedVillage}
        onClose={() => setSelectedVillage(null)}
        title={selectedVillage?.village_name || 'Làng nghề di sản'}
        subtitle={
          selectedVillage
            ? [selectedVillage.district, selectedVillage.province].filter(Boolean).join(', ')
            : ''
        }
        maxWidth="620px"
      >
        {selectedVillage && (
          <div>
            <img
              src={selectedVillage.cover_image_url || FALLBACK_IMAGE}
              alt={selectedVillage.village_name}
              className="explore-modal-hero-img"
            />
            <div className="explore-modal-meta-chips">
              <span className="explore-modal-chip">📍 {selectedVillage.address || selectedVillage.province}</span>
              <span className="explore-modal-chip">
                👨‍🎨 {selectedVillage.artisan_count ?? 0} Nghệ nhân
              </span>
              <span className="explore-modal-chip">
                📖 {selectedVillage.story_count ?? 0} Ký sự di sản
              </span>
            </div>
            <p className="explore-modal-desc">{selectedVillage.description}</p>
            <div className="explore-modal-actions">
              <button
                type="button"
                className="explore-btn-soft"
                onClick={() => setSelectedVillage(null)}
              >
                Đóng
              </button>
              <button
                type="button"
                className="explore-btn-primary"
                onClick={() => {
                  const vid = selectedVillage.village_id;
                  const vname = selectedVillage.village_name;
                  setSelectedVillage(null);
                  setSelectedVillageFilter(vid);
                  setSelectedType('all');
                  showToast(`Đang hiển thị sản phẩm, workshop và nghệ nhân của ${vname}`);
                  setTimeout(() => {
                    const el = document.getElementById('san-pham');
                    el?.scrollIntoView({ behavior: 'smooth' });
                  }, 100);
                }}
              >
                Xem tác phẩm &amp; workshop làng này →
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Product Detail & Add-to-Cart Modal */}
      <Modal
        isOpen={!!selectedProduct}
        onClose={() => setSelectedProduct(null)}
        title={selectedProduct?.product_name || 'Chi tiết tác phẩm'}
        subtitle={
          selectedProduct
            ? `${selectedProduct.village_name}${selectedProduct.artisan_name ? ` · ${selectedProduct.artisan_name}` : ''}`
            : ''
        }
        maxWidth="620px"
      >
        {selectedProduct && (
          <div>
            <img
              src={selectedProduct.cover_image_url || FALLBACK_IMAGE}
              alt={selectedProduct.product_name}
              className="explore-modal-hero-img"
            />
            <div className="explore-modal-meta-chips">
              <span className="explore-modal-chip">🏺 {selectedProduct.category_name}</span>
              <span className="explore-modal-chip">🏡 {selectedProduct.village_name}</span>
              <span className="explore-modal-chip">
                {selectedProduct.average_rating
                  ? `⭐ ${selectedProduct.average_rating.toFixed(1)}`
                  : '⭐ Chưa có đánh giá'}
              </span>
            </div>
            <p className="explore-modal-desc">{selectedProduct.description}</p>

            {isLoadingProductDetail ? (
              <p style={{ fontSize: 13, color: '#717976' }}>Đang tải phiên bản &amp; tồn kho...</p>
            ) : selectedProduct.variants && selectedProduct.variants.length > 0 ? (
              <div>
                <span className="explore-modal-section-label">Chọn phiên bản tác phẩm:</span>
                <div className="explore-variant-list">
                  {selectedProduct.variants.map((variant) => (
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
                      selectedProduct.variants?.find((v) => v.variant_id === selectedVariantId)?.price ||
                        selectedProduct.base_price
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
                  onClick={() => {
                    const activeVar = selectedProduct.variants?.find(
                      (v) => v.variant_id === selectedVariantId
                    );
                    const maxStock = activeVar?.sellable_quantity ?? 99;
                    setProductQty((q) => (maxStock > 0 ? Math.min(maxStock, q + 1) : 1));
                  }}
                >
                  +
                </button>
              </div>
            </div>

            <div className="explore-modal-actions">
              <button
                type="button"
                className="explore-btn-soft"
                onClick={(e) => handleToggleFavorite(e, 'PRODUCT', selectedProduct.product_id)}
              >
                {favoriteKeys.has(`PRODUCT:${selectedProduct.product_id}`) ? '♥ Đã yêu thích' : '♡ Lưu yêu thích'}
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
        isOpen={!!selectedWorkshop}
        onClose={() => setSelectedWorkshop(null)}
        title={selectedWorkshop?.workshop_name || 'Chi tiết trải nghiệm'}
        subtitle={
          selectedWorkshop
            ? `${selectedWorkshop.village_name} · ${formatDurationHours(selectedWorkshop.duration_minutes)}`
            : ''
        }
        maxWidth="640px"
      >
        {selectedWorkshop && (
          <div>
            <img
              src={selectedWorkshop.cover_image_url || FALLBACK_IMAGE}
              alt={selectedWorkshop.workshop_name}
              className="explore-modal-hero-img"
            />
            <div className="explore-modal-meta-chips">
              <span className="explore-modal-chip">📍 {selectedWorkshop.location_address}</span>
              <span className="explore-modal-chip">
                ⏱ {formatDurationHours(selectedWorkshop.duration_minutes)}
              </span>
              {selectedWorkshop.artisan_name && (
                <span className="explore-modal-chip">👨‍🎨 {selectedWorkshop.artisan_name}</span>
              )}
            </div>
            <p className="explore-modal-desc">{selectedWorkshop.description}</p>

            {isLoadingWorkshopDetail ? (
              <p style={{ fontSize: 13, color: '#717976' }}>Đang tải lịch trải nghiệm mở đăng ký...</p>
            ) : selectedWorkshop.sessions && selectedWorkshop.sessions.length > 0 ? (
              <div>
                <span className="explore-modal-section-label">Chọn khung giờ trải nghiệm:</span>
                <div className="explore-session-list">
                  {selectedWorkshop.sessions.slice(0, 4).map((sess) => (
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
                <div className="explore-price-caption">Tổng học phí ({participantCount} người)</div>
                <div className="explore-price-value">
                  {formatVND((Number(selectedWorkshop.price_per_person) || 0) * participantCount)}
                </div>
              </div>
              <div className="explore-qty-controls">
                <button
                  type="button"
                  className="explore-qty-btn"
                  onClick={() =>
                    setParticipantCount((c) => Math.max(selectedWorkshop.min_participants || 1, c - 1))
                  }
                >
                  −
                </button>
                <strong style={{ minWidth: 22, textAlign: 'center' }}>{participantCount}</strong>
                <button
                  type="button"
                  className="explore-qty-btn"
                  onClick={() => {
                    const activeSess = selectedWorkshop.sessions?.find(
                      (s) => s.session_id === selectedSessionId
                    );
                    const maxSeats = activeSess?.remaining_seats ?? selectedWorkshop.max_capacity ?? 20;
                    setParticipantCount((c) => (maxSeats > 0 ? Math.min(maxSeats, c + 1) : c));
                  }}
                >
                  +
                </button>
              </div>
            </div>

            <div style={{ marginBottom: 14 }}>
              <label className="explore-modal-section-label">Ghi chú cho làng nghề (tùy chọn):</label>
              <input
                type="text"
                value={specialRequest}
                onChange={(e) => setSpecialRequest(e.target.value)}
                placeholder="Ví dụ: Đi cùng trẻ nhỏ, cần chuẩn bị thêm dụng cụ..."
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
                onClick={(e) => handleToggleFavorite(e, 'WORKSHOP', selectedWorkshop.workshop_id)}
              >
                {favoriteKeys.has(`WORKSHOP:${selectedWorkshop.workshop_id}`) ? '♥ Đã lưu' : '♡ Lưu trải nghiệm'}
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

      {/* Craft Story Reader Modal */}
      <Modal
        isOpen={!!selectedStory}
        onClose={() => setSelectedStory(null)}
        title={selectedStory?.title || 'Ký sự di sản'}
        subtitle={
          selectedStory
            ? `${selectedStory.village_name}${selectedStory.artisan_name ? ` · ${selectedStory.artisan_name}` : ''}`
            : ''
        }
        maxWidth="680px"
      >
        {selectedStory && (
          <div>
            <img
              src={selectedStory.cover_image_url || FALLBACK_IMAGE}
              alt={selectedStory.title}
              className="explore-modal-hero-img"
            />
            <div className="explore-modal-meta-chips">
              <span className="explore-modal-chip">🏡 {selectedStory.village_name}</span>
              <span className="explore-modal-chip">
                📖 {estimateReadMinutes(selectedStory.content)} phút đọc
              </span>
            </div>
            <p className="explore-modal-desc" style={{ fontWeight: 600, color: 'var(--color-forest)' }}>
              {selectedStory.summary}
            </p>
            <p className="explore-modal-desc">{selectedStory.content}</p>
            <div className="explore-modal-actions">
              <button
                type="button"
                className="explore-btn-soft"
                onClick={(e) => handleToggleFavorite(e, 'STORY', selectedStory.story_id)}
              >
                {favoriteKeys.has(`STORY:${selectedStory.story_id}`) ? '♥ Đã lưu yêu thích' : '♡ Lưu câu chuyện'}
              </button>
              <button
                type="button"
                className="explore-btn-primary"
                onClick={() => {
                  const vid = selectedStory.village;
                  setSelectedStory(null);
                  setSelectedVillageFilter(vid);
                  setSelectedType('all');
                  const el = document.getElementById('san-pham');
                  el?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                Khám phá tác phẩm của {selectedStory.village_name} →
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default ExplorePage;
