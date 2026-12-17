import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import Modal from '@/components/ui/Modal';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import {
  discoveryApi,
  recommendationsApi,
  ordersApi,
  getAccessToken,
  ProductDto,
  CategoryDto,
  VillageDto,
} from '@/services/api';

interface ProductsPageProps {
  initialSearch?: string;
  initialVillageId?: number | null;
  initialCategory?: string;
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectProduct?: (slugOrId: string | number) => void;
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

type SortKey = 'relevance' | '-created_at' | 'base_price' | '-base_price' | '-rating' | 'product_name';
type DropdownKey = 'category' | 'village' | 'price' | 'sort' | null;

const MAX_PRICE_BOUND = 20000000;
const PRICE_STEP = 100000;
const PAGE_SIZE = 8;

const FALLBACK_IMG =
  'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=900&q=80';

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: 'relevance', label: 'Liên quan nhất' },
  { value: '-created_at', label: 'Mới nhất' },
  { value: 'base_price', label: 'Giá thấp đến cao' },
  { value: '-base_price', label: 'Giá cao đến thấp' },
  { value: '-rating', label: 'Đánh giá cao nhất' },
  { value: 'product_name', label: 'Tên A – Z' },
];

const PRICE_PRESETS: Array<{ label: string; min: number; max: number }> = [
  { label: 'Dưới 500k', min: 0, max: 500000 },
  { label: '500k – 1tr', min: 500000, max: 1000000 },
  { label: '1tr – 2tr', min: 1000000, max: 2000000 },
  { label: 'Trên 2tr', min: 2000000, max: MAX_PRICE_BOUND },
];

const formatVND = (amount: string | number): string => {
  const num = Number(amount);
  if (Number.isNaN(num)) return '0₫';
  return `${Math.round(num).toLocaleString('vi-VN')}₫`;
};

const formatCompactPrice = (val: number): string => {
  if (val === 0) return '0đ';
  if (val >= 1000000) {
    const tr = val / 1000000;
    return `${Number.isInteger(tr) ? tr : tr.toFixed(1)}tr`;
  }
  return `${Math.round(val / 1000)}k`;
};

export const ProductsPage: React.FC<ProductsPageProps> = ({
  initialSearch = '',
  initialVillageId = null,
  initialCategory = '',
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onSelectVillage,
  onSelectProduct,
  onNavigateToLogin,
  onNavigateToProfile,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  // Reference lists
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [villages, setVillages] = useState<VillageDto[]>([]);
  const [totalCatalogCount, setTotalCatalogCount] = useState<number>(0);

  // Products state
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filter states
  const [searchInput, setSearchInput] = useState<string>(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState<string>(initialSearch);
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [selectedVillageId, setSelectedVillageId] = useState<number | null>(initialVillageId);
  const [appliedMinPrice, setAppliedMinPrice] = useState<number>(0);
  const [appliedMaxPrice, setAppliedMaxPrice] = useState<number>(MAX_PRICE_BOUND);
  const [draftMinPrice, setDraftMinPrice] = useState<number>(0);
  const [draftMaxPrice, setDraftMaxPrice] = useState<number>(MAX_PRICE_BOUND);
  const [inStockOnly, setInStockOnly] = useState<boolean>(false);
  const [uniqueOnly, setUniqueOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<SortKey>('relevance');

  // UI states
  const [openDropdown, setOpenDropdown] = useState<DropdownKey>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [favoritedIds, setFavoritedIds] = useState<Set<number>>(new Set());
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Modals
  const [activeProduct, setActiveProduct] = useState<ProductDto | null>(null);
  const [activeImageUrl, setActiveImageUrl] = useState<string>('');
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [productQty, setProductQty] = useState<number>(1);
  const [isLoadingDetail, setIsLoadingDetail] = useState<boolean>(false);
  const [isAddingToCart, setIsAddingToCart] = useState<boolean>(false);
  const [certModalOpen, setCertModalOpen] = useState<boolean>(false);

  const filterAreaRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (filterAreaRef.current && !filterAreaRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Load initial reference data (categories, villages, total product count, favorites)
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    Promise.all([
      discoveryApi.getCategories().catch(() => ({ success: false, data: [] as CategoryDto[] })),
      discoveryApi.getVillages().catch(() => ({ success: false, data: [] as VillageDto[] })),
      discoveryApi.getProducts().catch(() => ({ success: false, data: [] as ProductDto[] })),
    ]).then(([catRes, vilRes, allProdRes]) => {
      if (catRes.success && Array.isArray(catRes.data)) {
        setCategories(catRes.data);
      }
      if (vilRes.success && Array.isArray(vilRes.data)) {
        setVillages(vilRes.data);
      }
      if (allProdRes.success && Array.isArray(allProdRes.data)) {
        setTotalCatalogCount(allProdRes.data.length);
      }
    });
  }, []);

  useEffect(() => {
    if (!isLoggedIn || !getAccessToken()) {
      setFavoritedIds(new Set());
      return;
    }
    recommendationsApi
      .getFavorites()
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          const ids = new Set<number>(
            res.data
              .filter((f) => f.target_type === 'PRODUCT')
              .map((f) => Number(f.target_id))
          );
          setFavoritedIds(ids);
        }
      })
      .catch(() => {});
  }, [isLoggedIn]);

  // Fetch filtered products from backend
  const fetchProducts = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const params: Parameters<typeof discoveryApi.getProducts>[0] = {};
      if (debouncedSearch) params.search = debouncedSearch;
      if (selectedCategory) params.category = selectedCategory;
      if (selectedVillageId) params.village_id = selectedVillageId;
      if (appliedMinPrice > 0) params.min_price = appliedMinPrice;
      if (appliedMaxPrice < MAX_PRICE_BOUND) params.max_price = appliedMaxPrice;
      if (inStockOnly) params.in_stock = 'true';
      if (uniqueOnly) params.unique_only = 'true';
      if (sortBy !== 'relevance') params.sort = sortBy;

      const res = await discoveryApi.getProducts(params);
      if (res.success && Array.isArray(res.data)) {
        setProducts(res.data);
      } else {
        setProducts([]);
        setLoadError(res.message || 'Không thể tải danh sách sản phẩm.');
      }
    } catch (err: any) {
      setProducts([]);
      setLoadError(err?.message || 'Đã có lỗi xảy ra khi tải danh sách sản phẩm.');
    } finally {
      setIsLoading(false);
    }
  }, [
    debouncedSearch,
    selectedCategory,
    selectedVillageId,
    appliedMinPrice,
    appliedMaxPrice,
    inStockOnly,
    uniqueOnly,
    sortBy,
  ]);

  useEffect(() => {
    fetchProducts();
    setCurrentPage(1);
  }, [fetchProducts]);

  // Pagination slice
  const totalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return products.slice(start, start + PAGE_SIZE);
  }, [products, currentPage]);

  const startIndex = products.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(currentPage * PAGE_SIZE, products.length);

  // Derived labels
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
    (selectedCategory ? 1 : 0) +
    (selectedVillageId ? 1 : 0) +
    (hasPriceFilter ? 1 : 0) +
    (inStockOnly ? 1 : 0) +
    (uniqueOnly ? 1 : 0) +
    (debouncedSearch ? 1 : 0);

  const handleClearAllFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setSelectedCategory('');
    setSelectedVillageId(null);
    setAppliedMinPrice(0);
    setAppliedMaxPrice(MAX_PRICE_BOUND);
    setDraftMinPrice(0);
    setDraftMaxPrice(MAX_PRICE_BOUND);
    setInStockOnly(false);
    setUniqueOnly(false);
    setSortBy('relevance');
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

  const handleToggleFavorite = async (e: React.MouseEvent, productId: number) => {
    e.stopPropagation();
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
          if (alreadyFav) {
            next.delete(productId);
          } else {
            next.add(productId);
          }
          return next;
        });
        showToast(
          alreadyFav
            ? 'Đã bỏ lưu khỏi danh sách yêu thích.'
            : 'Đã lưu sản phẩm vào danh sách yêu thích.'
        );
      }
    } catch {
      showToast('Không thể cập nhật trạng thái yêu thích.');
    }
  };

  const handleOpenProductModal = async (product: ProductDto) => {
    if (onSelectProduct) {
      onSelectProduct(product.slug || product.product_id);
      return;
    }
    setActiveProduct(product);
    setActiveImageUrl(product.cover_image_url || product.images?.[0]?.image_url || FALLBACK_IMG);
    setSelectedVariantId(null);
    setProductQty(1);
    setIsLoadingDetail(true);
    try {
      const res = await discoveryApi.getProductDetail(product.product_id);
      if (res.success && res.data) {
        setActiveProduct(res.data);
        const firstImg =
          res.data.cover_image_url || res.data.images?.[0]?.image_url || FALLBACK_IMG;
        setActiveImageUrl(firstImg);
        const firstActiveVariant = res.data.variants?.find((v) => v.sellable_quantity > 0) || res.data.variants?.[0];
        if (firstActiveVariant) {
          setSelectedVariantId(firstActiveVariant.variant_id);
        }
      }
    } catch {
      // Keep summary data if detail request fails
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleAddToCart = async () => {
    if (!activeProduct) return;
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.');
      setActiveProduct(null);
      onNavigateToLogin?.();
      return;
    }
    if (!selectedVariantId) {
      showToast('Vui lòng chọn phiên bản sản phẩm.');
      return;
    }
    setIsAddingToCart(true);
    try {
      const res = await ordersApi.addToCart({
        variant_id: selectedVariantId,
        product_id: activeProduct.product_id,
        quantity: productQty,
      });
      if (res.success) {
        window.dispatchEvent(new CustomEvent('lc:cart-updated'));
        showToast(`Đã thêm "${activeProduct.product_name}" vào giỏ hàng!`);
        setActiveProduct(null);
      } else {
        showToast(res.message || 'Không thể thêm vào giỏ hàng.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể thêm vào giỏ hàng.');
    } finally {
      setIsAddingToCart(false);
    }
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'products') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (section === 'villages') {
      onNavigateToVillages?.();
    } else {
      onNavigateToExplore?.(section);
    }
  };

  const selectedVariantObj = activeProduct?.variants?.find((v) => v.variant_id === selectedVariantId);
  const displayModalPrice = selectedVariantObj ? selectedVariantObj.price : activeProduct?.base_price || 0;
  const maxStockForVariant = selectedVariantObj ? selectedVariantObj.sellable_quantity : activeProduct?.total_stock || 0;

  const sliderMinPercent = (draftMinPrice / MAX_PRICE_BOUND) * 100;
  const sliderMaxPercent = (draftMaxPrice / MAX_PRICE_BOUND) * 100;

  return (
    <div className="products-page">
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
        onOpenSearch={() => {
          const el = document.getElementById('products-search-input');
          el?.focus();
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
        onNavigateSection={handleNavbarSection}
      />

      <main className="products-main">
        {/* Hero Header */}
        <section className="products-hero-section">
          <div className="products-hero-inner">
            {/* Breadcrumb */}
            <nav className="products-breadcrumb" aria-label="Breadcrumb">
              <button
                type="button"
                className="products-breadcrumb-link"
                onClick={onBackToHome}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 10.5L12 3l9 7.5" />
                  <path d="M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10" />
                </svg>
                Trang chủ
              </button>
              <span className="products-breadcrumb-sep">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
              <button
                type="button"
                className="products-breadcrumb-link"
                onClick={() => onNavigateToExplore?.('explore')}
              >
                Khám phá
              </button>
              <span className="products-breadcrumb-sep">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
              <span className="products-breadcrumb-current">Sản phẩm thủ công</span>
            </nav>

            {/* Title + Stat Cards */}
            <div className="products-hero-row">
              <div className="products-hero-copy">
                <div className="products-eyebrow-pill">
                  <span className="products-eyebrow-dot" />
                  <span>KHO BÁU BẢN ĐỊA VIỆT NAM</span>
                </div>
                <h1 className="products-hero-title">Sản phẩm thủ công</h1>
                <p className="products-hero-subtitle">
                  Những tác phẩm mang dấu ấn và tâm huyết của nghệ nhân Việt — kết tinh từ chất
                  liệu tự nhiên, kỹ thuật cổ truyền và nét văn hóa ngàn năm.
                </p>
              </div>

              <div className="products-hero-stats">
                <div className="products-stat-card">
                  <div className="products-stat-icon forest">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                      <path d="M3 6h18" />
                      <path d="M16 10a4 4 0 0 1-8 0" />
                    </svg>
                  </div>
                  <div className="products-stat-text">
                    <span className="products-stat-num">
                      {totalCatalogCount > 0 ? `${totalCatalogCount}+` : '—'}
                    </span>
                    <span className="products-stat-label">Tác phẩm tuyển chọn</span>
                  </div>
                </div>

                <div className="products-stat-card">
                  <div className="products-stat-icon clay">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 21h18" />
                      <path d="M5 21V7l8-4v18" />
                      <path d="M19 21V11l-6-4" />
                    </svg>
                  </div>
                  <div className="products-stat-text">
                    <span className="products-stat-num clay">
                      {villages.length > 0 ? villages.length : '—'}
                    </span>
                    <span className="products-stat-label">Làng nghề di sản</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Filter Card inside Hero Section */}
            <div className="products-filter-card" ref={filterAreaRef}>
            {/* Row 1: Search + 3 Dropdowns */}
            <div className="products-filter-top-row">
              <div className="products-search-box">
                <span className="products-search-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </span>
                <input
                  id="products-search-input"
                  type="text"
                  className="products-search-input"
                  placeholder="Tìm sản phẩm thủ công, gốm Bát Tràng, lụa tơ tằm, trầm hương..."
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

              <div className="products-dropdown-group">
                {/* Category Dropdown */}
                <div className="products-dropdown-wrap">
                  <button
                    type="button"
                    className={`products-filter-trigger ${selectedCategory ? 'has-value' : ''} ${
                      openDropdown === 'category' ? 'is-open' : ''
                    }`}
                    onClick={() =>
                      setOpenDropdown((prev) => (prev === 'category' ? null : 'category'))
                    }
                  >
                    <span className="products-trigger-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <rect x="3" y="3" width="7" height="7" rx="1.5" />
                        <rect x="14" y="3" width="7" height="7" rx="1.5" />
                        <rect x="3" y="14" width="7" height="7" rx="1.5" />
                        <rect x="14" y="14" width="7" height="7" rx="1.5" />
                      </svg>
                    </span>
                    <span className="products-trigger-text">
                      <span className="products-trigger-label">Danh mục</span>
                      <span className="products-trigger-value">
                        {selectedCategoryObj ? selectedCategoryObj.category_name : 'Tất cả danh mục'}
                      </span>
                    </span>
                    <span className="products-trigger-chevron">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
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
                        <span>Tất cả danh mục</span>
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

                {/* Village Dropdown */}
                <div className="products-dropdown-wrap">
                  <button
                    type="button"
                    className={`products-filter-trigger ${selectedVillageId ? 'has-value' : ''} ${
                      openDropdown === 'village' ? 'is-open' : ''
                    }`}
                    onClick={() =>
                      setOpenDropdown((prev) => (prev === 'village' ? null : 'village'))
                    }
                  >
                    <span className="products-trigger-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                    </span>
                    <span className="products-trigger-text">
                      <span className="products-trigger-label">Làng nghề</span>
                      <span className="products-trigger-value">
                        {selectedVillageObj ? selectedVillageObj.village_name : 'Tất cả làng nghề'}
                      </span>
                    </span>
                    <span className="products-trigger-chevron">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  {openDropdown === 'village' && (
                    <div className="products-popover">
                      <button
                        type="button"
                        className={`products-popover-option ${!selectedVillageId ? 'selected' : ''}`}
                        onClick={() => {
                          setSelectedVillageId(null);
                          setOpenDropdown(null);
                        }}
                      >
                        <span>Tất cả làng nghề</span>
                        {!selectedVillageId && <span>✓</span>}
                      </button>
                      {villages.map((vil) => (
                        <button
                          key={vil.village_id}
                          type="button"
                          className={`products-popover-option ${
                            selectedVillageId === vil.village_id ? 'selected' : ''
                          }`}
                          onClick={() => {
                            setSelectedVillageId(vil.village_id);
                            setOpenDropdown(null);
                          }}
                        >
                          <span>{vil.village_name}</span>
                          <span className="products-popover-sub">{vil.province}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Interactive Price Range Dropdown */}
                <div className="products-dropdown-wrap">
                  <button
                    type="button"
                    className={`products-filter-trigger ${hasPriceFilter ? 'has-value' : ''} ${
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
                    <span className="products-trigger-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M14.5 9.5a2.5 2.5 0 0 0-5 0c0 2 5 1.5 5 4a2.5 2.5 0 0 1-5 0" />
                        <line x1="12" y1="6" x2="12" y2="18" />
                      </svg>
                    </span>
                    <span className="products-trigger-text">
                      <span className="products-trigger-label">Khoảng giá</span>
                      <span className="products-trigger-value">{priceTriggerText}</span>
                    </span>
                    <span className="products-trigger-chevron">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  {openDropdown === 'price' && (
                    <div className="products-popover align-right products-price-popover">
                      <div className="products-price-header">
                        <span className="products-price-title">Tùy chỉnh khoảng giá</span>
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
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            setDraftMinPrice(Math.min(next, draftMaxPrice - PRICE_STEP));
                          }}
                        />
                        <input
                          type="range"
                          className="products-range-input"
                          min={0}
                          max={MAX_PRICE_BOUND}
                          step={PRICE_STEP}
                          value={draftMaxPrice}
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            setDraftMaxPrice(Math.max(next, draftMinPrice + PRICE_STEP));
                          }}
                        />
                      </div>

                      <div className="products-price-inputs">
                        <div className="products-price-field">
                          <label htmlFor="prod-min-price">Tối thiểu (₫)</label>
                          <input
                            id="prod-min-price"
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
                          <label htmlFor="prod-max-price">Tối đa (₫)</label>
                          <input
                            id="prod-max-price"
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
                        {PRICE_PRESETS.map((preset) => {
                          const isMatch =
                            draftMinPrice === preset.min && draftMaxPrice === preset.max;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              className={`products-price-preset-btn ${isMatch ? 'active' : ''}`}
                              onClick={() => {
                                setDraftMinPrice(preset.min);
                                setDraftMaxPrice(preset.max);
                              }}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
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
              </div>
            </div>

            {/* Row 2: Checkboxes + Sort Dropdown */}
            <div className="products-filter-mid-row">
              <div className="products-checkbox-group">
                <div
                  role="checkbox"
                  aria-checked={inStockOnly}
                  tabIndex={0}
                  className={`products-checkbox-label ${inStockOnly ? 'checked' : ''}`}
                  onClick={() => setInStockOnly((v) => !v)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setInStockOnly((v) => !v);
                    }
                  }}
                >
                  <span className="products-checkbox-box">
                    {inStockOnly && (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </span>
                  <span>Chỉ hiện sản phẩm còn hàng</span>
                </div>

                <div
                  role="checkbox"
                  aria-checked={uniqueOnly}
                  tabIndex={0}
                  className={`products-checkbox-label ${uniqueOnly ? 'checked' : ''}`}
                  onClick={() => setUniqueOnly((v) => !v)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setUniqueOnly((v) => !v);
                    }
                  }}
                >
                  <span className="products-checkbox-box">
                    {uniqueOnly && (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </span>
                  <span>Tác phẩm độc bản</span>
                </div>
              </div>

              <div className="products-sort-wrap">
                <span className="products-sort-label">SẮP XẾP:</span>
                <div className="products-dropdown-wrap">
                  <button
                    type="button"
                    className={`products-sort-trigger ${openDropdown === 'sort' ? 'is-open' : ''}`}
                    onClick={() => setOpenDropdown((prev) => (prev === 'sort' ? null : 'sort'))}
                  >
                    <span>{SORT_OPTIONS.find((s) => s.value === sortBy)?.label}</span>
                    <span className="products-trigger-chevron">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  {openDropdown === 'sort' && (
                    <div className="products-popover align-right" style={{ minWidth: 200 }}>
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
              </div>
            </div>

            {/* Row 3: Active Filter Chips */}
            {activeFiltersCount > 0 && (
              <div className="products-active-filters">
                <span className="products-active-label">ĐANG LỌC:</span>

                {selectedCategoryObj && (
                  <span className="products-filter-chip">
                    Danh mục: {selectedCategoryObj.category_name}
                    <button
                      type="button"
                      className="products-chip-remove"
                      onClick={() => setSelectedCategory('')}
                      aria-label="Xóa lọc danh mục"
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
                      aria-label="Xóa lọc làng nghề"
                    >
                      ×
                    </button>
                  </span>
                )}

                {hasPriceFilter && (
                  <span className="products-filter-chip">
                    Khoảng giá: {formatVND(appliedMinPrice)} – {formatVND(appliedMaxPrice)}
                    <button
                      type="button"
                      className="products-chip-remove"
                      onClick={handleResetPrice}
                      aria-label="Xóa lọc khoảng giá"
                    >
                      ×
                    </button>
                  </span>
                )}

                {inStockOnly && (
                  <span className="products-filter-chip">
                    Còn hàng
                    <button
                      type="button"
                      className="products-chip-remove"
                      onClick={() => setInStockOnly(false)}
                      aria-label="Xóa lọc còn hàng"
                    >
                      ×
                    </button>
                  </span>
                )}

                {uniqueOnly && (
                  <span className="products-filter-chip">
                    Tác phẩm độc bản
                    <button
                      type="button"
                      className="products-chip-remove"
                      onClick={() => setUniqueOnly(false)}
                      aria-label="Xóa lọc độc bản"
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
                      aria-label="Xóa từ khóa"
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
              </div>
            )}
            </div>
          </div>
        </section>

        {/* Main Content Container */}
        <div className="products-container">
          {/* Results Count + View Switcher */}
          <div className="products-results-bar">
            <div className="products-results-count">
              <span className="products-results-dot" />
              <span>
                Hiển thị <span className="products-results-num">{products.length}</span> sản phẩm phù hợp
              </span>
            </div>

            <div className="products-view-toggle" role="group" aria-label="Chế độ hiển thị">
              <button
                type="button"
                className={`products-view-btn ${viewMode === 'grid' ? 'active' : ''}`}
                onClick={() => setViewMode('grid')}
                title="Dạng lưới"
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
                className={`products-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                onClick={() => setViewMode('list')}
                title="Dạng danh sách"
                aria-label="Hiển thị dạng danh sách"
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

          {/* Product Grid / Loading / Empty */}
          {isLoading ? (
            <div className="products-grid">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="product-skeleton-card">
                  <div className="product-skeleton-media" />
                  <div className="product-skeleton-body">
                    <div className="product-skeleton-line" style={{ width: '58%' }} />
                    <div className="product-skeleton-line" style={{ width: '92%', height: 18 }} />
                    <div className="product-skeleton-line" style={{ width: '74%' }} />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="products-empty-state">
              <div className="products-empty-icon">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </div>
              <h3 className="products-empty-title">Không thể tải dữ liệu sản phẩm</h3>
              <p className="products-empty-desc">{loadError}</p>
              <button type="button" className="products-empty-reset-btn" onClick={fetchProducts}>
                Thử tải lại
              </button>
            </div>
          ) : paginatedProducts.length === 0 ? (
            <div className="products-empty-state">
              <div className="products-empty-icon">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </div>
              <h3 className="products-empty-title">Không tìm thấy sản phẩm phù hợp</h3>
              <p className="products-empty-desc">
                Hãy thử nới lỏng khoảng giá, đổi danh mục hoặc xóa một vài bộ lọc để khám phá thêm
                nhiều tác phẩm thủ công bản địa.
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
            <div className={`products-grid ${viewMode === 'list' ? 'list-view' : ''}`}>
              {paginatedProducts.map((product) => {
                const isFav = favoritedIds.has(product.product_id);
                const badge = product.craft_badge || {
                  label: 'Thủ công truyền thống',
                  tone: 'parchment' as const,
                };
                const imgSrc =
                  product.cover_image_url || product.images?.[0]?.image_url || FALLBACK_IMG;
                const originText = [product.village_name, product.village_province]
                  .filter(Boolean)
                  .join(', ');

                return (
                  <article key={product.product_id} className="product-catalog-card">
                    <div
                      className="product-card-media"
                      onClick={() => handleOpenProductModal(product)}
                    >
                      <img
                        src={imgSrc}
                        alt={product.product_name}
                        className="product-card-img"
                        loading="lazy"
                      />
                      <span className={`product-craft-badge ${badge.tone}`}>
                        {badge.label}
                      </span>
                      <button
                        type="button"
                        className={`product-card-fav-btn ${isFav ? 'active' : ''}`}
                        onClick={(e) => handleToggleFavorite(e, product.product_id)}
                        title={isFav ? 'Bỏ yêu thích' : 'Lưu vào yêu thích'}
                        aria-label={isFav ? 'Bỏ yêu thích' : 'Lưu vào yêu thích'}
                      >
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill={isFav ? 'currentColor' : 'none'}
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                      </button>

                      {product.in_stock === false && (
                        <span className="product-out-of-stock-tag">Tạm hết hàng</span>
                      )}
                    </div>

                    <div className="product-card-body">
                      <div className="product-card-top">
                        <button
                          type="button"
                          className="product-origin-btn"
                          onClick={() => {
                            if (product.village_slug || product.village) {
                              onSelectVillage?.(product.village_slug || product.village);
                            }
                          }}
                          title="Xem chi tiết làng nghề"
                        >
                          <span className="product-origin-pin">
                            <svg width="11" height="13" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" />
                            </svg>
                          </span>
                          <span>{originText}</span>
                        </button>

                        <h3
                          className="product-card-title"
                          onClick={() => handleOpenProductModal(product)}
                        >
                          {product.product_name}
                        </h3>

                        {viewMode === 'list' && (
                          <>
                            <p className="product-list-desc">{product.description}</p>
                            <div className="product-list-meta">
                              <span className="product-meta-pill">{product.category_name}</span>
                              {product.artisan_name && (
                                <span className="product-meta-pill">
                                  Nghệ nhân: {product.artisan_name}
                                </span>
                              )}
                              {typeof product.total_stock === 'number' && (
                                <span className="product-meta-pill">
                                  {product.total_stock > 0
                                    ? `Còn ${product.total_stock} sản phẩm`
                                    : 'Tạm hết hàng'}
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>

                      <div className="product-card-footer">
                        <div className="product-price-block">
                          <span className="product-price-label">Giá niêm yết</span>
                          <span className="product-price-value">
                            {formatVND(product.base_price)}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="product-detail-btn"
                          onClick={() => handleOpenProductModal(product)}
                        >
                          Xem chi tiết
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {products.length > 0 && (
            <div className="products-pagination">
              <div className="products-pagination-info">
                Hiển thị <strong>{startIndex} - {endIndex}</strong> trong tổng số{' '}
                <strong>{products.length}</strong> tác phẩm
              </div>

              <div className="products-pagination-controls">
                <button
                  type="button"
                  className="products-page-btn"
                  disabled={currentPage <= 1}
                  onClick={() => {
                    setCurrentPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 280, behavior: 'smooth' });
                  }}
                >
                  ‹ Trước
                </button>

                {Array.from({ length: totalPages }).map((_, idx) => {
                  const pageNum = idx + 1;
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      className={`products-page-btn ${currentPage === pageNum ? 'active' : ''}`}
                      onClick={() => {
                        setCurrentPage(pageNum);
                        window.scrollTo({ top: 280, behavior: 'smooth' });
                      }}
                    >
                      {pageNum}
                    </button>
                  );
                })}

                <button
                  type="button"
                  className="products-page-btn"
                  disabled={currentPage >= totalPages}
                  onClick={() => {
                    setCurrentPage((p) => Math.min(totalPages, p + 1));
                    window.scrollTo({ top: 280, behavior: 'smooth' });
                  }}
                >
                  Sau ›
                </button>
              </div>
            </div>
          )}

          {/* Bottom Cultural Guarantee CTA Banner */}
          <section className="products-guarantee-banner">
            <div className="products-banner-glow-1" />
            <div className="products-banner-glow-2" />
            <div className="products-banner-inner">
              <div className="products-banner-copy">
                <div className="products-banner-eyebrow">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FD9571" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <polyline points="9 12 11 14 15 10" />
                  </svg>
                  <span>BẢO CHỨNG VĂN HÓA &amp; GIÁ TRỊ NGUỒN CỘI</span>
                </div>
                <h2 className="products-banner-title">
                  Mỗi sản phẩm là một nhịp cầu gìn giữ hồn cốt nghìn năm. 100% sản phẩm có chứng
                  nhận nguồn gốc minh bạch từ nghệ nhân và làng nghề.
                </h2>
              </div>

              <button
                type="button"
                className="products-banner-cta"
                onClick={() => setCertModalOpen(true)}
              >
                <span>Tìm hiểu quy trình chứng thực di sản</span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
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
          if (sec === 'products') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else if (sec === 'villages') {
            onNavigateToVillages?.();
          } else {
            onNavigateToExplore?.(sec);
          }
        }}
      />

      <FloatingActionBubbles />

      {/* Product Detail & Add-to-Cart Modal */}
      <Modal
        isOpen={Boolean(activeProduct)}
        onClose={() => setActiveProduct(null)}
        title={activeProduct?.product_name || 'Chi tiết sản phẩm'}
        maxWidth="840px"
      >
        {activeProduct && (
          <div className="products-modal-grid">
            <div className="products-modal-gallery">
              <img
                src={activeImageUrl || FALLBACK_IMG}
                alt={activeProduct.product_name}
                className="products-modal-main-img"
              />
              {activeProduct.images && activeProduct.images.length > 1 && (
                <div className="products-modal-thumbs">
                  {activeProduct.images.map((img) => (
                    <button
                      key={img.product_image_id}
                      type="button"
                      className={`products-modal-thumb ${
                        activeImageUrl === img.image_url ? 'active' : ''
                      }`}
                      onClick={() => setActiveImageUrl(img.image_url)}
                    >
                      <img src={img.image_url} alt={activeProduct.product_name} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="products-modal-info">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <span className="product-meta-pill">{activeProduct.category_name}</span>
                <span className="product-meta-pill">
                  {activeProduct.village_name}
                  {activeProduct.village_province ? `, ${activeProduct.village_province}` : ''}
                </span>
                {activeProduct.artisan_name && (
                  <span className="product-meta-pill">Nghệ nhân: {activeProduct.artisan_name}</span>
                )}
              </div>

              <div className="products-modal-price">{formatVND(displayModalPrice)}</div>

              <p className="products-modal-desc">{activeProduct.description}</p>

              {isLoadingDetail ? (
                <p style={{ fontSize: 13, color: '#717976' }}>Đang tải phiên bản &amp; tồn kho...</p>
              ) : (
                activeProduct.variants &&
                activeProduct.variants.length > 0 && (
                  <div>
                    <div
                      style={{
                        fontFamily: 'var(--font-ui)',
                        fontSize: 12,
                        fontWeight: 700,
                        color: '#717976',
                        textTransform: 'uppercase',
                        marginBottom: 8,
                      }}
                    >
                      Chọn phiên bản
                    </div>
                    <div className="products-variant-list">
                      {activeProduct.variants.map((variant) => (
                        <button
                          key={variant.variant_id}
                          type="button"
                          className={`products-variant-chip ${
                            selectedVariantId === variant.variant_id ? 'active' : ''
                          }`}
                          disabled={variant.sellable_quantity <= 0}
                          onClick={() => {
                            setSelectedVariantId(variant.variant_id);
                            setProductQty(1);
                          }}
                        >
                          {variant.variant_name} ({formatVND(variant.price)})
                        </button>
                      ))}
                    </div>
                  </div>
                )
              )}

              <div className="products-qty-row">
                <div className="products-qty-stepper">
                  <button
                    type="button"
                    onClick={() => setProductQty((q) => Math.max(1, q - 1))}
                    aria-label="Giảm số lượng"
                  >
                    −
                  </button>
                  <span>{productQty}</span>
                  <button
                    type="button"
                    disabled={maxStockForVariant <= 0 || productQty >= maxStockForVariant}
                    onClick={() =>
                      setProductQty((q) =>
                        maxStockForVariant > 0 ? Math.min(maxStockForVariant, q + 1) : 1
                      )
                    }
                    aria-label="Tăng số lượng"
                  >
                    +
                  </button>
                </div>
                <span style={{ fontSize: 13, color: '#717976' }}>
                  {maxStockForVariant > 0
                    ? `Còn ${maxStockForVariant} sản phẩm sẵn sàng giao`
                    : 'Đang cập nhật tồn kho'}
                </span>
              </div>

              <div className="products-modal-actions">
                <button
                  type="button"
                  className="products-add-cart-btn"
                  disabled={isAddingToCart || isLoadingDetail || maxStockForVariant <= 0}
                  onClick={handleAddToCart}
                >
                  {isAddingToCart ? 'Đang thêm vào giỏ...' : 'Thêm vào giỏ hàng'}
                </button>

                {(activeProduct.village_slug || activeProduct.village) && (
                  <button
                    type="button"
                    className="products-visit-village-btn"
                    onClick={() => {
                      const target = activeProduct.village_slug || activeProduct.village;
                      setActiveProduct(null);
                      onSelectVillage?.(target);
                    }}
                  >
                    Xem làng nghề →
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Heritage Verification Process Modal */}
      <Modal
        isOpen={certModalOpen}
        onClose={() => setCertModalOpen(false)}
        title="Quy trình chứng thực di sản LocalCraft"
        maxWidth="660px"
      >
        <p style={{ margin: '0 0 8px', color: 'var(--color-text-muted)', lineHeight: 1.65 }}>
          Mọi sản phẩm thủ công hiển thị trên LocalCraft đều trải qua 4 bước xác minh nguồn gốc
          trực tiếp cùng Ban Quản lý làng nghề nhằm bảo vệ nghệ nhân và bảo chứng chất lượng cho du
          khách.
        </p>
        <div className="products-cert-steps">
          <div className="products-cert-step">
            <span className="products-cert-step-num">Bước 01</span>
            <h4>Xác thực Làng nghề</h4>
            <p>
              Đối chiếu pháp lý hợp tác xã, ban quản lý làng nghề và địa chỉ xưởng chế tác thực tế.
            </p>
          </div>
          <div className="products-cert-step">
            <span className="products-cert-step-num">Bước 02</span>
            <h4>Định danh Nghệ nhân</h4>
            <p>
              Ghi nhận hồ sơ tay nghề, số năm kinh nghiệm và dòng kỹ thuật truyền thống của nghệ
              nhân chế tác.
            </p>
          </div>
          <div className="products-cert-step">
            <span className="products-cert-step-num">Bước 03</span>
            <h4>Kiểm định Chất liệu</h4>
            <p>
              Đảm bảo nguyên liệu bản địa tự nhiên, không pha tạp công nghiệp, kèm mô tả công đoạn
              minh bạch.
            </p>
          </div>
          <div className="products-cert-step">
            <span className="products-cert-step-num">Bước 04</span>
            <h4>Đóng gói &amp; Truy xuất</h4>
            <p>
              Sản phẩm giao tận tay kèm thông tin làng nghề, câu chuyện di sản và chính sách bảo vệ
              người mua.
            </p>
          </div>
        </div>
      </Modal>

      {toastMsg && <div className="products-toast">{toastMsg}</div>}
    </div>
  );
};

export default ProductsPage;
