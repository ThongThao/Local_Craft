import React, { useEffect, useMemo, useState } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import { discoveryApi, recommendationsApi } from '@/services/api';
import { normalizeVnText, useVnProvinces } from '@/services/api/vnAddress';
import { formatVND } from '@/features/workshops/bookingUtils';
import { ExploreSectionTarget } from '@/features/explore';

export interface TouristOnboardingPageProps {
  onComplete: () => void;
  onSkip: () => void;
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: ExploreSectionTarget) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToLogin?: () => void;
  onLogout?: () => void;
  isLoggedIn?: boolean;
  currentUser?: {
    email?: string;
    fullName?: string;
    avatarUrl?: string;
    roles?: string[];
  } | null;
}

const DEFAULT_CRAFT_CATEGORIES = [
  { name: 'Gốm sứ', icon: '🏺', desc: 'Gốm vuốt tay, men ngọc, men hỏa biến' },
  { name: 'Lụa tơ tằm', icon: '🧣', desc: 'Lụa dệt thủ công, nhuộm màu tự nhiên' },
  { name: 'Mây tre đan', icon: '🧺', desc: 'Đan lát tinh tế, vật dụng sống xanh' },
  { name: 'Sơn mài', icon: '🎨', desc: 'Khảm trứng, dát vàng truyền thống' },
  { name: 'Tranh dân gian', icon: '🖼️', desc: 'Tranh Đông Hồ, Hàng Trống, làng Sình' },
  { name: 'Điêu khắc gỗ', icon: '🪵', desc: 'Chạm khắc mỹ nghệ, đồ gỗ bản địa' },
  { name: 'Đúc đồng', icon: '🔔', desc: 'Đồ đồng thủ công, chuông & tượng nghệ thuật' },
  { name: 'Thêu tay', icon: '🪡', desc: 'Thêu chỉ tơ, hoa văn di sản Việt' },
  { name: 'Nón lá & Tre trúc', icon: '👒', desc: 'Nón bài thơ, thủ công mộc mạc' },
  { name: 'Đá mỹ nghệ', icon: '🗿', desc: 'Chế tác đá tự nhiên tinh xảo' },
];

const ACTIVITY_OPTIONS = [
  { label: 'Thực hành nặn gốm & tráng men', icon: '👐' },
  { label: 'Dệt lụa & nhuộm màu thảo mộc', icon: '🌿' },
  { label: 'Vẽ tranh dân gian cùng nghệ nhân', icon: '🖌️' },
  { label: 'Đan mây tre & làm đồ thủ công', icon: '🎋' },
  { label: 'Khảm sơn mài nghệ thuật', icon: '✨' },
  { label: 'Tham quan làng nghề cổ truyền', icon: '🏛️' },
  { label: 'Sưu tầm tác phẩm độc bản', icon: '💎' },
  { label: 'Chọn quà tặng văn hóa cao cấp', icon: '🎁' },
];

const POPULAR_PROVINCE_NAMES = [
  'Hà Nội',
  'Huế',
  'Đà Nẵng',
  'Hồ Chí Minh',
  'Ninh Bình',
  'Bắc Ninh',
  'Lâm Đồng',
  'Cần Thơ',
];

const BUDGET_PRESETS = [
  {
    id: 'starter',
    label: 'Khám phá nhẹ nhàng',
    rangeText: '100.000₫ – 500.000₫',
    desc: 'Phù hợp workshop ngắn buổi & quà lưu niệm thủ công',
    min: 100000,
    max: 500000,
  },
  {
    id: 'balanced',
    label: 'Trải nghiệm tiêu chuẩn',
    rangeText: '500.000₫ – 1.500.000₫',
    desc: 'Workshop chuyên sâu cùng nghệ nhân & tác phẩm trang trí',
    min: 500000,
    max: 1500000,
  },
  {
    id: 'curator',
    label: 'Sưu tầm tinh hoa',
    rangeText: '1.500.000₫ – 4.000.000₫',
    desc: 'Bộ gốm sứ, lụa tơ tằm & tác phẩm sơn mài cao cấp',
    min: 1500000,
    max: 4000000,
  },
  {
    id: 'bespoke',
    label: 'Độc bản & Cao cấp',
    rangeText: '4.000.000₫ – 15.000.000₫',
    desc: 'Tác phẩm chế tác giới hạn và trải nghiệm riêng tư tại xưởng',
    min: 4000000,
    max: 15000000,
  },
];

export const markOnboardingDone = (email?: string | null) => {
  if (!email) return;
  try {
    localStorage.setItem(`lc_onboarding_done_${email.trim().toLowerCase()}`, '1');
  } catch {
    // ignore storage error
  }
};

export const isOnboardingMarkedDone = (email?: string | null): boolean => {
  if (!email) return false;
  try {
    return localStorage.getItem(`lc_onboarding_done_${email.trim().toLowerCase()}`) === '1';
  } catch {
    return false;
  }
};

export const TouristOnboardingPage: React.FC<TouristOnboardingPageProps> = ({
  onComplete,
  onSkip,
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onNavigateToProfile,
  onNavigateToLogin,
  onLogout,
  isLoggedIn = true,
  currentUser = null,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedActivities, setSelectedActivities] = useState<string[]>([]);
  const [selectedProvinces, setSelectedProvinces] = useState<string[]>([]);
  const [provinceSearch, setProvinceSearch] = useState<string>('');
  const [customCategoryInput, setCustomCategoryInput] = useState<string>('');
  const [customActivityInput, setCustomActivityInput] = useState<string>('');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('balanced');
  const [minBudget, setMinBudget] = useState<string>('500000');
  const [maxBudget, setMaxBudget] = useState<string>('1500000');
  const [backendCategories, setBackendCategories] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { provinces: vnProvinces, isLoading: isLoadingProvinces } = useVnProvinces();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    discoveryApi
      .getCategories()
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          setBackendCategories(
            res.data.map((c) => c.category_name).filter(Boolean)
          );
        }
      })
      .catch(() => {});
  }, []);

  const categoryCards = useMemo(() => {
    const merged = [...DEFAULT_CRAFT_CATEGORIES];
    const existingNorm = new Set(merged.map((c) => normalizeVnText(c.name)));
    for (const catName of backendCategories) {
      if (!existingNorm.has(normalizeVnText(catName))) {
        existingNorm.add(normalizeVnText(catName));
        merged.push({
          name: catName,
          icon: '✦',
          desc: 'Danh mục thủ công truyền thống LocalCraft',
        });
      }
    }
    return merged;
  }, [backendCategories]);

  const allProvinceNames = useMemo(() => {
    if (vnProvinces.length > 0) {
      return vnProvinces.map((p) => p.name_local);
    }
    return POPULAR_PROVINCE_NAMES;
  }, [vnProvinces]);

  const filteredProvinces = useMemo(() => {
    const q = normalizeVnText(provinceSearch);
    if (!q) return allProvinceNames;
    return allProvinceNames.filter((p) => normalizeVnText(p).includes(q));
  }, [allProvinceNames, provinceSearch]);

  const customCategories = useMemo(() => {
    const known = new Set(categoryCards.map((c) => normalizeVnText(c.name)));
    return selectedCategories.filter((c) => !known.has(normalizeVnText(c)));
  }, [categoryCards, selectedCategories]);

  const customActivities = useMemo(() => {
    const known = new Set(ACTIVITY_OPTIONS.map((a) => normalizeVnText(a.label)));
    return selectedActivities.filter((a) => !known.has(normalizeVnText(a)));
  }, [selectedActivities]);

  const handleAddCustomCategory = () => {
    const clean = customCategoryInput.trim();
    if (!clean) return;
    if (!selectedCategories.some((c) => normalizeVnText(c) === normalizeVnText(clean))) {
      setSelectedCategories((prev) => [...prev, clean]);
    }
    setCustomCategoryInput('');
  };

  const handleAddCustomActivity = () => {
    const clean = customActivityInput.trim();
    if (!clean) return;
    if (!selectedActivities.some((a) => normalizeVnText(a) === normalizeVnText(clean))) {
      setSelectedActivities((prev) => [...prev, clean]);
    }
    setCustomActivityInput('');
  };

  const toggleItem = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    value: string
  ) => {
    setter((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

  const handleSelectBudgetPreset = (preset: (typeof BUDGET_PRESETS)[number]) => {
    setSelectedPresetId(preset.id);
    setMinBudget(String(preset.min));
    setMaxBudget(String(preset.max));
    setErrorMsg(null);
  };

  const handleSkip = () => {
    recommendationsApi
      .updateUserPreferences({ onboarding_completed: true })
      .catch(() => {});
    markOnboardingDone(currentUser?.email);
    onSkip();
  };

  const handleSubmitPreferences = async () => {
    setErrorMsg(null);
    const minVal = minBudget.trim() ? Number(minBudget) : null;
    const maxVal = maxBudget.trim() ? Number(maxBudget) : null;

    if (minVal !== null && (Number.isNaN(minVal) || minVal < 0)) {
      setErrorMsg('Ngân sách tối thiểu không hợp lệ.');
      return;
    }
    if (maxVal !== null && (Number.isNaN(maxVal) || maxVal < 0)) {
      setErrorMsg('Ngân sách tối đa không hợp lệ.');
      return;
    }
    if (minVal !== null && maxVal !== null && minVal > maxVal) {
      setErrorMsg('Ngân sách tối đa phải lớn hơn hoặc bằng ngân sách tối thiểu.');
      return;
    }

    setIsSaving(true);
    try {
      const res = await recommendationsApi.updateUserPreferences({
        preferred_categories: selectedCategories,
        preferred_activities: selectedActivities,
        preferred_provinces: selectedProvinces,
        min_budget: minVal !== null ? String(minVal) : null,
        max_budget: maxVal !== null ? String(maxVal) : null,
        onboarding_completed: true,
      });
      if (res.success) {
        markOnboardingDone(currentUser?.email);
        onComplete();
      } else {
        setErrorMsg(res.message || 'Không thể lưu sở thích lúc này. Vui lòng thử lại.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi kết nối khi lưu sở thích cá nhân.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'villages') onNavigateToVillages?.();
    else if (section === 'products') onNavigateToProducts?.();
    else if (section === 'workshops') onNavigateToWorkshops?.();
    else onNavigateToExplore?.('explore');
  };

  const handleFooterSection = (section: FooterSectionKey) => {
    if (section === 'villages') onNavigateToVillages?.();
    else if (section === 'products') onNavigateToProducts?.();
    else if (section === 'workshops') onNavigateToWorkshops?.();
    else onNavigateToExplore?.(section);
  };

  const firstName = (currentUser?.fullName || '').trim().split(/\s+/).pop() || 'bạn';

  return (
    <div className="onb-page">
      <Navbar
        isLanding={false}
        activeNav={null}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onBackToHome={onBackToHome}
        onOpenExplore={() => onNavigateToExplore?.('explore')}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={onNavigateToProfile}
        onLogout={onLogout}
        onOpenSearch={() => onNavigateToExplore?.('explore')}
        onNavigateSection={handleNavbarSection}
      />

      <main className="onb-main">
        <div className="onb-container">
          {/* Top Editorial Greeting & Progress */}
          <header className="onb-hero">
            <div className="onb-hero-top">
              <span className="onb-eyebrow">
                <span className="onb-eyebrow-dot" />
                CÁ NHÂN HÓA TRẢI NGHIỆM AI LOCALCRAFT
              </span>
              <button type="button" className="onb-skip-link" onClick={handleSkip}>
                Bỏ qua, thiết lập sau →
              </button>
            </div>

            <h1 className="onb-title">
              Chào mừng {firstName} đến với di sản thủ công Việt!
            </h1>
            <p className="onb-subtitle">
              Chia sẻ nhanh sở thích nghề thủ công, tỉnh thành yêu thích và ngân sách dự kiến để hệ thống AI gợi ý chính xác Workshop, làng nghề và tác phẩm dành riêng cho bạn.
            </p>

            {/* 3-Step Indicator */}
            <div className="onb-stepper" role="tablist" aria-label="Các bước thiết lập sở thích">
              {[
                { num: 1 as const, title: 'Nghề & Trải nghiệm', sub: `${selectedCategories.length + selectedActivities.length} đã chọn` },
                { num: 2 as const, title: 'Tỉnh thành muốn đến', sub: `${selectedProvinces.length} tỉnh thành` },
                { num: 3 as const, title: 'Ngân sách & Hoàn tất', sub: minBudget || maxBudget ? 'Đã chọn mức giá' : 'Tùy chọn' },
              ].map((s) => {
                const isActive = step === s.num;
                const isDone = step > s.num;
                return (
                  <button
                    key={s.num}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`onb-step-btn ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                    onClick={() => setStep(s.num)}
                  >
                    <span className="onb-step-num">{isDone ? '✓' : s.num}</span>
                    <span className="onb-step-meta">
                      <span className="onb-step-title">{s.title}</span>
                      <span className="onb-step-sub">{s.sub}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </header>

          {/* Main Wizard Card */}
          <section className="onb-card">
            {errorMsg && (
              <div className="onb-error-banner" role="alert">
                {errorMsg}
              </div>
            )}

            {/* STEP 1: Craft Categories & Activities */}
            {step === 1 && (
              <div className="onb-step-body">
                <div className="onb-block">
                  <div className="onb-block-head">
                    <h2>1. Bạn quan tâm đến những dòng nghề thủ công nào?</h2>
                    <span className="onb-count-badge">
                      {selectedCategories.length} đã chọn
                    </span>
                  </div>
                  <p className="onb-block-hint">
                    Chọn một hoặc nhiều nghề để AI ưu tiên hiển thị tác phẩm và làng nghề tương ứng.
                  </p>

                  <div className="onb-craft-grid">
                    {categoryCards.map((cat) => {
                      const active = selectedCategories.includes(cat.name);
                      return (
                        <button
                          key={cat.name}
                          type="button"
                          className={`onb-craft-card ${active ? 'selected' : ''}`}
                          onClick={() => toggleItem(setSelectedCategories, cat.name)}
                        >
                          <span className="onb-craft-icon" aria-hidden="true">
                            {cat.icon}
                          </span>
                          <span className="onb-craft-info">
                            <strong>{cat.name}</strong>
                            <span>{cat.desc}</span>
                          </span>
                          <span className="onb-check-circle" aria-hidden="true">
                            {active ? '✓' : '+'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {customCategories.length > 0 && (
                    <div className="onb-selected-bar" style={{ marginTop: 12, marginBottom: 0 }}>
                      {customCategories.map((cat) => (
                        <span key={cat} className="onb-selected-tag">
                          <span>✦ {cat}</span>
                          <button
                            type="button"
                            onClick={() => toggleItem(setSelectedCategories, cat)}
                            aria-label={`Bỏ chọn ${cat}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="onb-inline-add">
                    <input
                      type="text"
                      value={customCategoryInput}
                      onChange={(e) => setCustomCategoryInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomCategory();
                        }
                      }}
                      placeholder="Không có trong danh sách? Tự nhập nghề thủ công bạn quan tâm..."
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomCategory}
                      disabled={!customCategoryInput.trim()}
                    >
                      + Thêm
                    </button>
                  </div>
                </div>

                <div className="onb-block">
                  <div className="onb-block-head">
                    <h2>2. Bạn muốn trải nghiệm hoạt động gì trên LocalCraft?</h2>
                    <span className="onb-count-badge">
                      {selectedActivities.length} đã chọn
                    </span>
                  </div>

                  <div className="onb-pill-grid">
                    {ACTIVITY_OPTIONS.map((act) => {
                      const active = selectedActivities.includes(act.label);
                      return (
                        <button
                          key={act.label}
                          type="button"
                          className={`onb-pill-btn ${active ? 'selected' : ''}`}
                          onClick={() => toggleItem(setSelectedActivities, act.label)}
                        >
                          <span>{act.icon}</span>
                          <span>{act.label}</span>
                          {active && <span className="onb-pill-check">✓</span>}
                        </button>
                      );
                    })}
                    {customActivities.map((act) => (
                      <button
                        key={act}
                        type="button"
                        className="onb-pill-btn selected"
                        onClick={() => toggleItem(setSelectedActivities, act)}
                      >
                        <span>✦</span>
                        <span>{act}</span>
                        <span className="onb-pill-check">×</span>
                      </button>
                    ))}
                  </div>

                  <div className="onb-inline-add">
                    <input
                      type="text"
                      value={customActivityInput}
                      onChange={(e) => setCustomActivityInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomActivity();
                        }
                      }}
                      placeholder="Hoặc tự nhập hoạt động trải nghiệm khác bạn mong muốn..."
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomActivity}
                      disabled={!customActivityInput.trim()}
                    >
                      + Thêm
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: 34 Provinces Destination Picker */}
            {step === 2 && (
              <div className="onb-step-body">
                <div className="onb-block">
                  <div className="onb-block-head">
                    <h2>Bạn muốn khám phá làng nghề ở những tỉnh / thành phố nào?</h2>
                    <span className="onb-count-badge">
                      {selectedProvinces.length} đã chọn
                    </span>
                  </div>
                  <p className="onb-block-hint">
                    Chọn từ danh sách 34 tỉnh / thành phố Việt Nam để AI gợi ý lịch Workshop và làng nghề thuận tiện nhất cho chuyến đi của bạn.
                  </p>

                  {selectedProvinces.length > 0 && (
                    <div className="onb-selected-bar">
                      {selectedProvinces.map((prov) => (
                        <span key={prov} className="onb-selected-tag">
                          <span>📍 {prov}</span>
                          <button
                            type="button"
                            onClick={() => toggleItem(setSelectedProvinces, prov)}
                            aria-label={`Bỏ chọn ${prov}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      <button
                        type="button"
                        className="onb-clear-all-btn"
                        onClick={() => setSelectedProvinces([])}
                      >
                        Xóa tất cả
                      </button>
                    </div>
                  )}

                  <div className="onb-search-wrap">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    <input
                      type="text"
                      value={provinceSearch}
                      onChange={(e) => setProvinceSearch(e.target.value)}
                      placeholder="Tìm nhanh trong 34 tỉnh / thành phố (VD: Hà Nội, Huế, Đà Nẵng...)"
                    />
                    {provinceSearch && (
                      <button
                        type="button"
                        className="onb-search-clear"
                        onClick={() => setProvinceSearch('')}
                      >
                        ×
                      </button>
                    )}
                  </div>

                  {isLoadingProvinces && vnProvinces.length === 0 ? (
                    <div className="onb-loading-box">Đang tải danh sách 34 tỉnh / thành phố...</div>
                  ) : (
                    <div className="onb-province-grid">
                      {filteredProvinces.map((prov) => {
                        const active = selectedProvinces.includes(prov);
                        return (
                          <button
                            key={prov}
                            type="button"
                            className={`onb-province-btn ${active ? 'selected' : ''}`}
                            onClick={() => toggleItem(setSelectedProvinces, prov)}
                          >
                            <span>{prov}</span>
                            {active && <span>✓</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 3: Budget & Language & Summary */}
            {step === 3 && (
              <div className="onb-step-body">
                <div className="onb-block">
                  <div className="onb-block-head">
                    <h2>Ngân sách dự kiến cho trải nghiệm &amp; tác phẩm thủ công</h2>
                  </div>
                  <p className="onb-block-hint">
                    Chọn nhanh mức ngân sách phổ biến hoặc tự điều chỉnh khoảng giá mong muốn.
                  </p>

                  <div className="onb-budget-grid">
                    {BUDGET_PRESETS.map((preset) => {
                      const active = selectedPresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={`onb-budget-card ${active ? 'selected' : ''}`}
                          onClick={() => handleSelectBudgetPreset(preset)}
                        >
                          <div className="onb-budget-top">
                            <strong>{preset.label}</strong>
                            <span className="onb-budget-range">{preset.rangeText}</span>
                          </div>
                          <p>{preset.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  <div className="onb-budget-inputs">
                    <div className="onb-input-field">
                      <label htmlFor="onb-min-budget">Ngân sách tối thiểu (VNĐ)</label>
                      <input
                        id="onb-min-budget"
                        type="number"
                        min="0"
                        step="50000"
                        value={minBudget}
                        onChange={(e) => {
                          setSelectedPresetId('custom');
                          setMinBudget(e.target.value);
                        }}
                        placeholder="VD: 300000"
                      />
                    </div>
                    <div className="onb-input-field">
                      <label htmlFor="onb-max-budget">Ngân sách tối đa (VNĐ)</label>
                      <input
                        id="onb-max-budget"
                        type="number"
                        min="0"
                        step="50000"
                        value={maxBudget}
                        onChange={(e) => {
                          setSelectedPresetId('custom');
                          setMaxBudget(e.target.value);
                        }}
                        placeholder="VD: 2000000"
                      />
                    </div>
                  </div>
                </div>

                {/* Live Preference Summary */}
                <div className="onb-summary-box">
                  <div className="onb-summary-title">
                    Tóm tắt hồ sơ gợi ý AI của bạn
                  </div>
                  <div className="onb-summary-grid">
                    <div>
                      <span>Nghề thủ công</span>
                      <strong>
                        {selectedCategories.length > 0
                          ? selectedCategories.join(', ')
                          : 'Tất cả dòng nghề'}
                      </strong>
                    </div>
                    <div>
                      <span>Hoạt động yêu thích</span>
                      <strong>
                        {selectedActivities.length > 0
                          ? `${selectedActivities.length} hoạt động đã chọn`
                          : 'Tất cả trải nghiệm'}
                      </strong>
                    </div>
                    <div>
                      <span>Điểm đến mong muốn</span>
                      <strong>
                        {selectedProvinces.length > 0
                          ? selectedProvinces.join(', ')
                          : 'Toàn quốc (34 tỉnh thành)'}
                      </strong>
                    </div>
                    <div>
                      <span>Khoảng ngân sách</span>
                      <strong>
                        {minBudget || maxBudget
                          ? `${minBudget ? formatVND(minBudget) : '0₫'} – ${maxBudget ? formatVND(maxBudget) : 'Không giới hạn'}`
                          : 'Linh hoạt mọi mức giá'}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Footer Navigation */}
            <div className="onb-footer">
              <div>
                {step > 1 ? (
                  <button
                    type="button"
                    className="onb-btn ghost"
                    onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                  >
                    ← Bước trước
                  </button>
                ) : (
                  <button type="button" className="onb-btn ghost" onClick={handleSkip}>
                    Để sau
                  </button>
                )}
              </div>

              <div className="onb-footer-right">
                {step < 3 ? (
                  <button
                    type="button"
                    className="onb-btn primary"
                    onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                  >
                    <span>Tiếp tục ({step}/3)</span>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="onb-btn clay"
                    disabled={isSaving}
                    onClick={handleSubmitPreferences}
                  >
                    <span>
                      {isSaving
                        ? 'Đang lưu thiết lập AI...'
                        : 'Hoàn tất & Khám phá gợi ý AI →'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>

      <Footer
        onBackToHome={onBackToHome}
        onNavigateSection={handleFooterSection}
      />
    </div>
  );
};

export default TouristOnboardingPage;
