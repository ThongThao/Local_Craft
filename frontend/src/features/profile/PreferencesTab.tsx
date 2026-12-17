import React, { useEffect, useMemo, useState } from 'react';
import { VnProvinceSelect } from '@/components/ui/VnAddressSelector';
import {
  discoveryApi,
  recommendationsApi,
  UserPreferencesDto,
} from '@/services/api';
import { normalizeVnText } from '@/services/api/vnAddress';
import { formatVND } from '@/features/workshops/bookingUtils';

export interface PreferencesTabProps {
  preferences: UserPreferencesDto | null;
  isLoading: boolean;
  onPreferencesSaved: (updated: UserPreferencesDto) => void;
  onShowToast: (msg: string) => void;
}

const CRAFT_CATEGORIES = [
  { name: 'Gốm sứ', icon: '🏺', desc: 'Gốm vuốt tay, men ngọc, hỏa biến' },
  { name: 'Lụa tơ tằm', icon: '🧣', desc: 'Dệt lụa truyền thống, nhuộm lá' },
  { name: 'Mây tre đan', icon: '🧺', desc: 'Đan lát thủ công, sống xanh' },
  { name: 'Sơn mài', icon: '🎨', desc: 'Khảm trứng, dát vàng di sản' },
  { name: 'Tranh dân gian', icon: '🖼️', desc: 'Đông Hồ, Hàng Trống, làng Sình' },
  { name: 'Điêu khắc gỗ', icon: '🪵', desc: 'Chạm khắc mỹ nghệ truyền thống' },
  { name: 'Đúc đồng', icon: '🔔', desc: 'Tượng đồng, chuông & đồ thờ' },
  { name: 'Thêu tay', icon: '🪡', desc: 'Hoa văn chỉ tơ tinh xảo' },
  { name: 'Nón lá & Tre trúc', icon: '👒', desc: 'Nón bài thơ, thủ công mộc' },
  { name: 'Đá mỹ nghệ', icon: '🗿', desc: 'Chế tác đá tự nhiên thủ công' },
];

const ACTIVITY_PRESETS = [
  { label: 'Thực hành nặn gốm & tráng men', icon: '👐' },
  { label: 'Dệt lụa & nhuộm màu thảo mộc', icon: '🌿' },
  { label: 'Vẽ tranh dân gian cùng nghệ nhân', icon: '🖌️' },
  { label: 'Đan mây tre & làm đồ thủ công', icon: '🎋' },
  { label: 'Khảm sơn mài nghệ thuật', icon: '✨' },
  { label: 'Tham quan làng nghề cổ truyền', icon: '🏛️' },
  { label: 'Sưu tầm tác phẩm độc bản', icon: '💎' },
  { label: 'Chọn quà tặng văn hóa cao cấp', icon: '🎁' },
];

const QUICK_PROVINCES = [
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
    range: '100k – 500k',
    min: 100000,
    max: 500000,
    desc: 'Workshop ngắn & quà lưu niệm',
  },
  {
    id: 'balanced',
    label: 'Trải nghiệm tiêu chuẩn',
    range: '500k – 1,5tr',
    min: 500000,
    max: 1500000,
    desc: 'Workshop chuyên sâu & trang trí',
  },
  {
    id: 'curator',
    label: 'Sưu tầm tinh hoa',
    range: '1,5tr – 4tr',
    min: 1500000,
    max: 4000000,
    desc: 'Bộ gốm, lụa & sơn mài cao cấp',
  },
  {
    id: 'bespoke',
    label: 'Độc bản & Cao cấp',
    range: '4tr – 15tr',
    min: 4000000,
    max: 15000000,
    desc: 'Tác phẩm giới hạn & tour riêng',
  },
];

const detectPresetId = (minStr: string, maxStr: string): string => {
  const minNum = minStr ? Math.round(Number(minStr)) : null;
  const maxNum = maxStr ? Math.round(Number(maxStr)) : null;
  const found = BUDGET_PRESETS.find((p) => p.min === minNum && p.max === maxNum);
  return found ? found.id : minStr || maxStr ? 'custom' : '';
};

export const PreferencesTab: React.FC<PreferencesTabProps> = ({
  preferences,
  isLoading,
  onPreferencesSaved,
  onShowToast,
}) => {
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedActivities, setSelectedActivities] = useState<string[]>([]);
  const [selectedProvinces, setSelectedProvinces] = useState<string[]>([]);
  const [minBudget, setMinBudget] = useState<string>('');
  const [maxBudget, setMaxBudget] = useState<string>('');
  const [allowBehaviorPersonalization, setAllowBehaviorPersonalization] = useState<boolean>(true);

  const [customCategoryInput, setCustomCategoryInput] = useState<string>('');
  const [customActivityInput, setCustomActivityInput] = useState<string>('');
  const [backendCategories, setBackendCategories] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const syncFromProps = (pref: UserPreferencesDto | null) => {
    setSelectedCategories(
      Array.isArray(pref?.preferred_categories)
        ? pref!.preferred_categories.filter(Boolean)
        : []
    );
    setSelectedActivities(
      Array.isArray(pref?.preferred_activities)
        ? pref!.preferred_activities.filter(Boolean)
        : []
    );
    setSelectedProvinces(
      Array.isArray(pref?.preferred_provinces)
        ? pref!.preferred_provinces.filter(Boolean)
        : []
    );
    setMinBudget(
      pref?.min_budget != null && String(pref.min_budget).trim() !== ''
        ? String(Math.round(Number(pref.min_budget)))
        : ''
    );
    setMaxBudget(
      pref?.max_budget != null && String(pref.max_budget).trim() !== ''
        ? String(Math.round(Number(pref.max_budget)))
        : ''
    );
    setAllowBehaviorPersonalization(
      pref?.allow_behavior_personalization !== undefined
        ? Boolean(pref.allow_behavior_personalization)
        : true
    );
  };

  useEffect(() => {
    syncFromProps(preferences);
  }, [preferences]);

  useEffect(() => {
    discoveryApi
      .getCategories()
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          setBackendCategories(res.data.map((c) => c.category_name).filter(Boolean));
        }
      })
      .catch(() => {});
  }, []);

  const categoryCards = useMemo(() => {
    const merged = [...CRAFT_CATEGORIES];
    const seen = new Set(merged.map((c) => normalizeVnText(c.name)));
    for (const name of backendCategories) {
      const key = normalizeVnText(name);
      if (key && !seen.has(key)) {
        seen.add(key);
        merged.push({ name, icon: '✦', desc: 'Danh mục thủ công LocalCraft' });
      }
    }
    return merged;
  }, [backendCategories]);

  const customSavedCategories = useMemo(() => {
    const known = new Set(categoryCards.map((c) => normalizeVnText(c.name)));
    return selectedCategories.filter((c) => !known.has(normalizeVnText(c)));
  }, [categoryCards, selectedCategories]);

  const customSavedActivities = useMemo(() => {
    const known = new Set(ACTIVITY_PRESETS.map((a) => normalizeVnText(a.label)));
    return selectedActivities.filter((a) => !known.has(normalizeVnText(a)));
  }, [selectedActivities]);

  const activePresetId = useMemo(
    () => detectPresetId(minBudget, maxBudget),
    [minBudget, maxBudget]
  );

  const toggleItem = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    value: string
  ) => {
    setter((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const minVal = minBudget.trim() ? Number(minBudget.trim()) : null;
    const maxVal = maxBudget.trim() ? Number(maxBudget.trim()) : null;
    if (minVal !== null && (Number.isNaN(minVal) || minVal < 0)) {
      onShowToast('Ngân sách tối thiểu không hợp lệ.');
      return;
    }
    if (maxVal !== null && (Number.isNaN(maxVal) || maxVal < 0)) {
      onShowToast('Ngân sách tối đa không hợp lệ.');
      return;
    }
    if (minVal !== null && maxVal !== null && minVal > maxVal) {
      onShowToast('Ngân sách tối đa phải lớn hơn hoặc bằng ngân sách tối thiểu.');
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
        allow_behavior_personalization: allowBehaviorPersonalization,
        onboarding_completed: true,
      });
      if (res.success && res.data) {
        onPreferencesSaved(res.data);
        onShowToast('Đã lưu sở thích cá nhân hóa cho gợi ý AI!');
      } else {
        onShowToast(res.message || 'Không thể lưu sở thích lúc này.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Cập nhật sở thích thất bại.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearAll = () => {
    setSelectedCategories([]);
    setSelectedActivities([]);
    setSelectedProvinces([]);
    setMinBudget('');
    setMaxBudget('');
  };

  const hasAnyPreference =
    selectedCategories.length > 0 ||
    selectedActivities.length > 0 ||
    selectedProvinces.length > 0 ||
    Boolean(minBudget || maxBudget);

  if (isLoading) {
    return (
      <div className="profile-form-card">
        <div className="profile-empty-state">Đang tải thiết lập cá nhân hóa...</div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="pref-studio">
      {/* 1. Editorial Header Banner */}
      <div className="pref-hero-card">
        <div className="pref-hero-top">
          <div>
            <div className="pref-eyebrow">
              <span className="pref-eyebrow-dot" />
              HỒ SƠ GỢI Ý AI LOCALCRAFT
            </div>
            <h3 className="pref-hero-title">Cá nhân hóa trải nghiệm di sản</h3>
            <p className="pref-hero-desc">
              Chạm để chọn dòng nghề, hoạt động, tỉnh thành và mức ngân sách — hệ thống AI sẽ tự động ưu tiên Workshop và tác phẩm phù hợp nhất cho bạn.
            </p>
          </div>
          <span className={`pref-sync-pill ${preferences?.preference_id && hasAnyPreference ? 'synced' : ''}`}>
            {preferences?.preference_id && hasAnyPreference ? '✓ Đã đồng bộ AI' : 'Chưa thiết lập'}
          </span>
        </div>

        <div className="pref-live-summary">
          <div className="pref-summary-chip">
            <span>Nghề thủ công</span>
            <strong>{selectedCategories.length || 'Tất cả'}</strong>
          </div>
          <div className="pref-summary-chip">
            <span>Hoạt động</span>
            <strong>{selectedActivities.length || 'Tất cả'}</strong>
          </div>
          <div className="pref-summary-chip">
            <span>Tỉnh / Thành</span>
            <strong>{selectedProvinces.length || 'Toàn quốc'}</strong>
          </div>
          <div className="pref-summary-chip wide">
            <span>Ngân sách dự kiến</span>
            <strong>
              {minBudget || maxBudget
                ? `${minBudget ? formatVND(minBudget) : '0₫'} – ${maxBudget ? formatVND(maxBudget) : 'Không giới hạn'}`
                : 'Linh hoạt mọi mức'}
            </strong>
          </div>
        </div>
      </div>

      {/* 2. Section 1: Craft Categories */}
      <section className="pref-section-card">
        <div className="pref-section-head">
          <div>
            <h4 className="pref-section-title">Nghề thủ công quan tâm</h4>
            <p className="pref-section-sub">Chọn các dòng sản phẩm &amp; di sản bạn muốn khám phá.</p>
          </div>
          <span className="pref-count-pill">{selectedCategories.length} đã chọn</span>
        </div>

        <div className="pref-craft-grid">
          {categoryCards.map((cat) => {
            const active = selectedCategories.includes(cat.name);
            return (
              <button
                key={cat.name}
                type="button"
                className={`pref-craft-tile ${active ? 'selected' : ''}`}
                onClick={() => toggleItem(setSelectedCategories, cat.name)}
              >
                <span className="pref-craft-emoji" aria-hidden="true">{cat.icon}</span>
                <span className="pref-craft-text">
                  <strong>{cat.name}</strong>
                  <span>{cat.desc}</span>
                </span>
                <span className="pref-tile-check" aria-hidden="true">
                  {active ? '✓' : '+'}
                </span>
              </button>
            );
          })}
        </div>

        {customSavedCategories.length > 0 && (
          <div className="pref-selected-tags" style={{ marginTop: 12 }}>
            {customSavedCategories.map((c) => (
              <span key={c} className="pref-tag-chip">
                <span>{c}</span>
                <button type="button" onClick={() => toggleItem(setSelectedCategories, c)} aria-label={`Bỏ ${c}`}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="pref-inline-add">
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
            placeholder="Thêm nghề thủ công khác (tùy chọn)..."
          />
          <button type="button" onClick={handleAddCustomCategory} disabled={!customCategoryInput.trim()}>
            + Thêm
          </button>
        </div>
      </section>

      {/* 3. Section 2: Preferred Activities */}
      <section className="pref-section-card">
        <div className="pref-section-head">
          <div>
            <h4 className="pref-section-title">Hoạt động trải nghiệm yêu thích</h4>
            <p className="pref-section-sub">Giúp AI gợi ý đúng dạng Workshop và trải nghiệm bản địa.</p>
          </div>
          <span className="pref-count-pill">{selectedActivities.length} đã chọn</span>
        </div>

        <div className="pref-pills-wrap">
          {ACTIVITY_PRESETS.map((act) => {
            const active = selectedActivities.includes(act.label);
            return (
              <button
                key={act.label}
                type="button"
                className={`pref-pill-chip ${active ? 'selected' : ''}`}
                onClick={() => toggleItem(setSelectedActivities, act.label)}
              >
                <span>{act.icon}</span>
                <span>{act.label}</span>
                {active && <span className="pref-pill-tick">✓</span>}
              </button>
            );
          })}
          {customSavedActivities.map((act) => (
            <button
              key={act}
              type="button"
              className="pref-pill-chip selected"
              onClick={() => toggleItem(setSelectedActivities, act)}
            >
              <span>✦</span>
              <span>{act}</span>
              <span className="pref-pill-tick">×</span>
            </button>
          ))}
        </div>

        <div className="pref-inline-add">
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
            placeholder="Thêm hoạt động yêu thích khác (tùy chọn)..."
          />
          <button type="button" onClick={handleAddCustomActivity} disabled={!customActivityInput.trim()}>
            + Thêm
          </button>
        </div>
      </section>

      {/* 4. Section 3: 34 Provinces Selector */}
      <section className="pref-section-card">
        <div className="pref-section-head">
          <div>
            <h4 className="pref-section-title">Tỉnh / Thành phố muốn khám phá</h4>
            <p className="pref-section-sub">Chọn nhanh các điểm đến di sản hoặc tìm trong 34 tỉnh / thành phố.</p>
          </div>
          <span className="pref-count-pill">{selectedProvinces.length} đã chọn</span>
        </div>

        {selectedProvinces.length > 0 && (
          <div className="pref-selected-tags">
            {selectedProvinces.map((prov) => (
              <span key={prov} className="pref-tag-chip">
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
              className="pref-clear-link"
              onClick={() => setSelectedProvinces([])}
            >
              Xóa tất cả
            </button>
          </div>
        )}

        <div className="pref-quick-provinces">
          {QUICK_PROVINCES.map((prov) => {
            const active = selectedProvinces.includes(prov);
            return (
              <button
                key={prov}
                type="button"
                className={`pref-prov-pill ${active ? 'selected' : ''}`}
                onClick={() => toggleItem(setSelectedProvinces, prov)}
              >
                <span>{prov}</span>
                {active && <span>✓</span>}
              </button>
            );
          })}
        </div>

        <div style={{ marginTop: 12 }}>
          <VnProvinceSelect
            id="pref-provinces-picker"
            value=""
            placeholder="+ Tìm & thêm tỉnh / thành phố khác từ danh sách 34 tỉnh..."
            onChange={(prov) => {
              if (!selectedProvinces.includes(prov)) {
                setSelectedProvinces((prev) => [...prev, prov]);
              }
            }}
          />
        </div>
      </section>

      {/* 5. Section 4: Budget Presets */}
      <section className="pref-section-card">
        <div className="pref-section-head">
          <div>
            <h4 className="pref-section-title">Ngân sách dự kiến</h4>
            <p className="pref-section-sub">Chọn nhanh khung ngân sách hoặc điều chỉnh chi tiết bên dưới.</p>
          </div>
        </div>

        <div className="pref-budget-grid">
          {BUDGET_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`pref-budget-tile ${active ? 'selected' : ''}`}
                onClick={() => {
                  setMinBudget(String(preset.min));
                  setMaxBudget(String(preset.max));
                }}
              >
                <div className="pref-budget-top">
                  <strong>{preset.label}</strong>
                  <span>{preset.range}</span>
                </div>
                <p>{preset.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="pref-budget-custom-row">
          <div className="profile-input-group">
            <label htmlFor="pref-min-budget" className="profile-input-label">
              Ngân sách tối thiểu (VNĐ)
            </label>
            <input
              id="pref-min-budget"
              type="number"
              min="0"
              step="50000"
              value={minBudget}
              onChange={(e) => setMinBudget(e.target.value)}
              placeholder="VD: 500000"
              className="profile-input-field"
            />
          </div>

          <div className="profile-input-group">
            <label htmlFor="pref-max-budget" className="profile-input-label">
              Ngân sách tối đa (VNĐ)
            </label>
            <input
              id="pref-max-budget"
              type="number"
              min="0"
              step="50000"
              value={maxBudget}
              onChange={(e) => setMaxBudget(e.target.value)}
              placeholder="VD: 1500000"
              className="profile-input-field"
            />
          </div>
        </div>
      </section>

      {/* 5.5. Behavior Personalization Privacy Toggle */}
      <section className="pref-section-card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: 1, minWidth: 240 }}>
            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 800, color: '#002720' }}>
              Cá nhân hóa dựa trên hành vi trải nghiệm
            </h4>
            <p style={{ margin: 0, fontSize: 13, color: '#5c6763', lineHeight: 1.55 }}>
              Khi bật, hệ thống AI kết hợp sở thích ban đầu cùng lịch sử xem, tìm kiếm, yêu thích và đặt chỗ để gợi ý chính xác hơn. Khi tắt, hệ thống chỉ dùng sở thích bạn tự chọn ở trên và không ghi nhận thêm tương tác mới.
            </p>
          </div>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              cursor: 'pointer',
              padding: '8px 14px',
              borderRadius: 999,
              border: allowBehaviorPersonalization ? '1.5px solid #002720' : '1.5px solid #d4c5ab',
              background: allowBehaviorPersonalization ? '#f2f9f5' : '#faf7f1',
              fontWeight: 700,
              fontSize: 13,
              color: '#002720',
            }}
          >
            <input
              type="checkbox"
              checked={allowBehaviorPersonalization}
              onChange={(e) => setAllowBehaviorPersonalization(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: '#002720', cursor: 'pointer' }}
            />
            <span>{allowBehaviorPersonalization ? 'Đang bật cá nhân hóa' : 'Đã tắt cá nhân hóa hành vi'}</span>
          </label>
        </div>
      </section>

      {/* 6. Action Bar */}
      <div className="pref-save-bar">
        <div className="pref-save-bar-left">
          <button
            type="button"
            className="profile-btn-cancel"
            onClick={() => syncFromProps(preferences)}
            disabled={isSaving}
          >
            Khôi phục
          </button>
          {hasAnyPreference && (
            <button
              type="button"
              className="pref-clear-link"
              onClick={handleClearAll}
              disabled={isSaving}
            >
              Đặt lại trống
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="profile-btn-save"
          style={{ padding: '11px 24px' }}
        >
          {isSaving ? 'Đang lưu thiết lập...' : '✓ Lưu thiết lập cá nhân hóa'}
        </button>
      </div>
    </form>
  );
};

export default PreferencesTab;
