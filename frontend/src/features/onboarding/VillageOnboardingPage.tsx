import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import pavilionEmblem from '@/assets/Logo/LocalCraft Pavilion Emblem.png';
import VnAddressFields from '@/components/ui/VnAddressSelector';
import VillageAccountTab from '@/features/artisans/components/tabs/VillageAccountTab';
import {
  discoveryApi,
  uploadApi,
  VillageDto,
  VillageProfilePayload,
} from '@/services/api';
import { ExploreSectionTarget } from '@/features/explore';

export interface VillageOnboardingPageProps {
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: ExploreSectionTarget) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToLogin?: () => void;
  onNavigateToRegister?: () => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onVillageSubmitted?: (village: VillageDto) => void;
  onProfileUpdated?: (updated: { fullName?: string; avatarUrl?: string }) => void;
  onLogout?: () => void;
  isLoggedIn?: boolean;
  authLoading?: boolean;
  initialViewMode?: 'village' | 'account';
  currentUser?: {
    email?: string;
    fullName?: string;
    avatarUrl?: string;
    roles?: string[];
  } | null;
}

type OnboardingStep = 1 | 2 | 3 | 4;

interface VillageFormState {
  village_name: string;
  slug: string;
  cover_image_url: string;
  tagline: string;
  heritage_badge: string;
  founded_era: string;
  about_headline: string;
  description: string;
  province: string;
  district: string;
  address: string;
  location_highlight: string;
  nearby_landmarks: string;
  latitude: string;
  longitude: string;
  craft_specialty: string;
  craft_specialty_note: string;
  signature_feature: string;
  signature_feature_note: string;
  opening_hours: string;
  best_visit_time: string;
  travel_guide: string;
}

const EMPTY_FORM: VillageFormState = {
  village_name: '',
  slug: '',
  cover_image_url: '',
  tagline: '',
  heritage_badge: '',
  founded_era: '',
  about_headline: '',
  description: '',
  province: '',
  district: '',
  address: '',
  location_highlight: '',
  nearby_landmarks: '',
  latitude: '',
  longitude: '',
  craft_specialty: '',
  craft_specialty_note: '',
  signature_feature: '',
  signature_feature_note: '',
  opening_hours: '',
  best_visit_time: '',
  travel_guide: '',
};

const CRAFT_SPECIALTY_PRESETS = [
  'Gốm sứ thủ công',
  'Lụa tơ tằm',
  'Mây tre đan',
  'Sơn mài truyền thống',
  'Tranh dân gian',
  'Điêu khắc gỗ mỹ nghệ',
  'Đúc đồng truyền thống',
  'Thêu tay thủ công',
  'Nón lá & Tre trúc',
  'Đá mỹ nghệ',
  'Giấy Dó cổ truyền',
  'Hương trầm thủ công',
];

const OPENING_HOURS_PRESETS = [
  '08:00 – 17:30 hàng ngày',
  '07:30 – 18:00 (Thứ 2 – Chủ nhật)',
  '08:30 – 17:00 (Mở cửa cả cuối tuần)',
];

const BEST_VISIT_PRESETS = [
  'Buổi sáng 08:30 – 11:00',
  'Mùa khô (Tháng 10 – Tháng 4)',
  'Dịp lễ hội làng nghề & cuối tuần',
];

const STEPS: { id: OnboardingStep; num: string; title: string; subtitle: string }[] = [
  { id: 1, num: '01', title: 'Định danh & Ảnh bìa', subtitle: 'Tên, giới thiệu & hình ảnh' },
  { id: 2, num: '02', title: 'Địa chỉ & Vị trí', subtitle: 'Tỉnh/thành, địa chỉ & tọa độ' },
  { id: 3, num: '03', title: 'Tinh hoa & Tham quan', subtitle: 'Nghề đặc trưng & hướng dẫn' },
  { id: 4, num: '04', title: 'Xem trước & Gửi duyệt', subtitle: 'Kiểm tra hồ sơ trước khi gửi' },
];

const slugifyVi = (input: string): string =>
  input
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const mapVillageToForm = (v: VillageDto): VillageFormState => ({
  village_name: v.village_name || '',
  slug: v.slug || '',
  cover_image_url: v.cover_image_url || '',
  tagline: v.tagline || '',
  heritage_badge: v.heritage_badge || '',
  founded_era: v.founded_era || '',
  about_headline: v.about_headline || '',
  description: v.description || '',
  province: v.province || '',
  district: v.district || '',
  address: v.address || '',
  location_highlight: v.location_highlight || '',
  nearby_landmarks: v.nearby_landmarks || '',
  latitude: v.latitude !== null && v.latitude !== undefined ? String(v.latitude) : '',
  longitude: v.longitude !== null && v.longitude !== undefined ? String(v.longitude) : '',
  craft_specialty: v.craft_specialty || '',
  craft_specialty_note: v.craft_specialty_note || '',
  signature_feature: v.signature_feature || '',
  signature_feature_note: v.signature_feature_note || '',
  opening_hours: v.opening_hours || '',
  best_visit_time: v.best_visit_time || '',
  travel_guide: v.travel_guide || '',
});

const formatDateTimeVN = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const VillageOnboardingPage: React.FC<VillageOnboardingPageProps> = ({
  onBackToHome,
  onNavigateToExplore,
  onNavigateToRegister,
  onSelectVillage,
  onVillageSubmitted,
  onProfileUpdated,
  onLogout,
  authLoading = false,
  initialViewMode = 'village',
  currentUser,
}) => {
  const [viewMode, setViewMode] = useState<'village' | 'account'>(initialViewMode);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [existingVillage, setExistingVillage] = useState<VillageDto | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  const [step, setStep] = useState<OnboardingStep>(1);
  const [form, setForm] = useState<VillageFormState>(EMPTY_FORM);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [showManualUrlInput, setShowManualUrlInput] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const roles = currentUser?.roles || [];
  const canOnboardVillage = roles.includes('CRAFT_VILLAGE') || roles.includes('ADMIN');

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }, []);

  const fetchMyVillage = useCallback(async () => {
    setLoading(true);
    try {
      const res = await discoveryApi.getMyVillage();
      if (res.success && res.data) {
        setExistingVillage(res.data);
        setForm(mapVillageToForm(res.data));
        setSlugManuallyEdited(true);
        // Show status hub by default; user can click Edit (or Re-submit if REJECTED)
        setIsEditing(false);
      } else {
        setExistingVillage(null);
        setIsEditing(true);
      }
    } catch {
      // 404 means this CRAFT_VILLAGE user hasn't created their village yet -> open wizard
      setExistingVillage(null);
      setIsEditing(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!canOnboardVillage) {
      setLoading(false);
      return;
    }
    fetchMyVillage();
  }, [authLoading, canOnboardVillage, fetchMyVillage]);

  const updateField = <K extends keyof VillageFormState>(key: K, value: VillageFormState[K]) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'village_name' && !slugManuallyEdited) {
        next.slug = slugifyVi(String(value));
      }
      return next;
    });
    if (errors[key]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const handleCoverFileSelected = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WEBP, AVIF).', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast('Dung lượng ảnh bìa không được vượt quá 10MB.', 'error');
      return;
    }

    setIsUploadingCover(true);
    try {
      const res = await uploadApi.uploadImage(file, 'localcraft/villages');
      const uploadedUrl = res.data?.secure_url || res.data?.url;
      if (res.success && uploadedUrl) {
        updateField('cover_image_url', uploadedUrl);
        showToast('Tải ảnh bìa Làng nghề thành công!');
      } else {
        showToast(res.message || 'Không thể tải ảnh bìa lúc này.', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Lỗi khi tải ảnh bìa lên máy chủ.', 'error');
    } finally {
      setIsUploadingCover(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const validateStep = (targetStep: OnboardingStep): boolean => {
    const nextErrors: Record<string, string> = {};
    if (targetStep === 1) {
      if (!form.village_name.trim()) {
        nextErrors.village_name = 'Vui lòng nhập tên chính thức của Làng nghề.';
      } else if (form.village_name.trim().length < 3) {
        nextErrors.village_name = 'Tên Làng nghề cần tối thiểu 3 ký tự.';
      }
      if (!form.description.trim()) {
        nextErrors.description = 'Vui lòng nhập mô tả giới thiệu về Làng nghề để Quản trị viên xét duyệt.';
      } else if (form.description.trim().length < 20) {
        nextErrors.description = 'Mô tả nên dài tối thiểu 20 ký tự để thể hiện rõ bản sắc Làng nghề.';
      }
    }
    if (targetStep === 2) {
      if (!form.province.trim()) {
        nextErrors.province = 'Vui lòng chọn Tỉnh / Thành phố của Làng nghề.';
      }
      if (form.latitude.trim()) {
        const lat = Number(form.latitude);
        if (Number.isNaN(lat) || lat < -90 || lat > 90) {
          nextErrors.latitude = 'Vĩ độ phải là số hợp lệ từ -90 đến 90.';
        }
      }
      if (form.longitude.trim()) {
        const lng = Number(form.longitude);
        if (Number.isNaN(lng) || lng < -180 || lng > 180) {
          nextErrors.longitude = 'Kinh độ phải là số hợp lệ từ -180 đến 180.';
        }
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors((prev) => ({ ...prev, ...nextErrors }));
      return false;
    }
    return true;
  };

  const handleNextStep = () => {
    if (!validateStep(step)) {
      showToast('Vui lòng hoàn thiện các thông tin bắt buộc trước khi tiếp tục.', 'error');
      return;
    }
    setStep((prev) => (prev < 4 ? ((prev + 1) as OnboardingStep) : prev));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePrevStep = () => {
    setStep((prev) => (prev > 1 ? ((prev - 1) as OnboardingStep) : prev));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleJumpStep = (target: OnboardingStep) => {
    if (target > step) {
      for (let s = step; s < target; s += 1) {
        if (!validateStep(s as OnboardingStep)) {
          setStep(s as OnboardingStep);
          showToast(`Vui lòng hoàn thành các trường bắt buộc ở Bước ${s} trước.`, 'error');
          return;
        }
      }
    }
    setStep(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const buildPayload = (): VillageProfilePayload => {
    const clean = (val: string) => {
      const trimmed = val.trim();
      return trimmed ? trimmed : null;
    };
    const finalSlug = slugifyVi(form.slug || form.village_name) || `lang-nghe-${Date.now()}`;
    return {
      village_name: form.village_name.trim(),
      slug: finalSlug,
      province: form.province.trim(),
      district: clean(form.district),
      address: clean(form.address),
      latitude: form.latitude.trim() ? Number(form.latitude.trim()) : null,
      longitude: form.longitude.trim() ? Number(form.longitude.trim()) : null,
      cover_image_url: clean(form.cover_image_url),
      description: form.description.trim(),
      tagline: clean(form.tagline),
      heritage_badge: clean(form.heritage_badge),
      founded_era: clean(form.founded_era),
      about_headline: clean(form.about_headline),
      craft_specialty: clean(form.craft_specialty),
      craft_specialty_note: clean(form.craft_specialty_note),
      location_highlight: clean(form.location_highlight),
      signature_feature: clean(form.signature_feature),
      signature_feature_note: clean(form.signature_feature_note),
      best_visit_time: clean(form.best_visit_time),
      opening_hours: clean(form.opening_hours),
      travel_guide: clean(form.travel_guide),
      nearby_landmarks: clean(form.nearby_landmarks),
    };
  };

  const handleSubmitProfile = async () => {
    if (!validateStep(1)) {
      setStep(1);
      showToast('Vui lòng kiểm tra lại thông tin bắt buộc ở Bước 1.', 'error');
      return;
    }
    if (!validateStep(2)) {
      setStep(2);
      showToast('Vui lòng chọn Tỉnh/Thành phố và kiểm tra tọa độ ở Bước 2.', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = buildPayload();
      const res = existingVillage
        ? await discoveryApi.updateMyVillage(payload)
        : await discoveryApi.createVillage(payload);

      if (res.success && res.data) {
        setExistingVillage(res.data);
        setForm(mapVillageToForm(res.data));
        setSlugManuallyEdited(true);
        setIsEditing(false);
        setStep(1);
        onVillageSubmitted?.(res.data);
        showToast(
          res.message ||
            (existingVillage
              ? 'Cập nhật hồ sơ Làng nghề thành công!'
              : 'Đã gửi hồ sơ Làng nghề thành công! Hồ sơ đang chờ Quản trị viên xét duyệt.'),
          'success'
        );
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        showToast(res.message || 'Không thể lưu hồ sơ Làng nghề.', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Đã có lỗi xảy ra khi gửi hồ sơ Làng nghề.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const completenessInfo = useMemo(() => {
    const checks = [
      { label: 'Tên Làng nghề', ok: Boolean(form.village_name.trim()), required: true },
      { label: 'Mô tả giới thiệu', ok: form.description.trim().length >= 20, required: true },
      { label: 'Tỉnh / Thành phố', ok: Boolean(form.province.trim()), required: true },
      { label: 'Ảnh bìa đại diện', ok: Boolean(form.cover_image_url.trim()), required: false },
      { label: 'Nghề thủ công đặc trưng', ok: Boolean(form.craft_specialty.trim()), required: false },
      { label: 'Giờ mở cửa & hướng dẫn', ok: Boolean(form.opening_hours.trim() || form.travel_guide.trim()), required: false },
    ];
    const doneCount = checks.filter((c) => c.ok).length;
    const percent = Math.round((doneCount / checks.length) * 100);
    return { checks, doneCount, total: checks.length, percent };
  }, [form]);

  useEffect(() => {
    setViewMode(initialViewMode);
  }, [initialViewMode]);

  const fullAddressPreview = [form.address.trim(), form.district.trim(), form.province.trim()]
    .filter(Boolean)
    .join(', ');

  const renderStatusHub = (village: VillageDto) => {
    const status = (village.status || 'PENDING').toUpperCase();
    const isPending = status === 'PENDING';
    const isRejected = status === 'REJECTED';
    const isActive = status === 'ACTIVE';

    return (
      <section className="vonb-status-shell">
        {/* Status Banner */}
        <div className={`vonb-status-banner is-${status.toLowerCase()}`}>
          <div className="vonb-status-banner-left">
            <span className={`vonb-status-pill is-${status.toLowerCase()}`}>
              <span className="vonb-status-dot" />
              {isPending && 'Đang chờ Quản trị viên phê duyệt'}
              {isRejected && 'Cần bổ sung hồ sơ (Đã từ chối)'}
              {isActive && 'Đã phê duyệt · Đang hiển thị công khai'}
              {!isPending && !isRejected && !isActive && 'Đang tạm dừng hiển thị'}
            </span>
            <h2 className="vonb-status-heading">
              {isPending && 'Hồ sơ Làng nghề của bạn đã được tiếp nhận!'}
              {isRejected && 'Hồ sơ Làng nghề cần được chỉnh sửa thêm'}
              {isActive && 'Chúc mừng! Làng nghề đã chính thức hiện diện trên LocalCraft'}
              {!isPending && !isRejected && !isActive && 'Làng nghề hiện đang tạm ẩn khỏi danh mục công khai'}
            </h2>
            <p className="vonb-status-desc">
              {isPending &&
                'Quản trị viên LocalCraft sẽ kiểm tra thông tin di sản, địa chỉ và hình ảnh trước khi kích hoạt công khai. Bạn vẫn có thể cập nhật bổ sung thông tin bất kỳ lúc nào.'}
              {isRejected &&
                'Vui lòng xem ghi chú xét duyệt từ Quản trị viên bên dưới, cập nhật đầy đủ thông tin và bấm "Gửi duyệt lại" để hồ sơ được xét duyệt lại ngay.'}
              {isActive &&
                'Du khách trên toàn quốc đã có thể khám phá Làng nghề của bạn. Bạn có thể tiếp tục cập nhật thông tin giới thiệu hoặc mở trang công khai để xem trước.'}
              {!isPending &&
                !isRejected &&
                !isActive &&
                'Bạn có thể rà soát lại thông tin hồ sơ hoặc gửi yêu cầu hỗ trợ tới Quản trị viên nếu cần kích hoạt hiển thị lại.'}
            </p>
          </div>
          <div className="vonb-status-actions">
            {isActive && (
              <>
                <button
                  type="button"
                  className="vonb-btn-submit"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent('lc:navigate-artisan-dashboard'))
                  }
                >
                  Mở Bảng điều khiển Làng nghề →
                </button>
                <button
                  type="button"
                  className="vonb-btn-secondary"
                  onClick={() => onSelectVillage?.(village.slug || village.village_id)}
                >
                  Xem trang công khai →
                </button>
              </>
            )}
            <button
              type="button"
              className="vonb-btn-primary"
              onClick={() => {
                setForm(mapVillageToForm(village));
                setIsEditing(true);
                setStep(1);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              {isRejected ? 'Chỉnh sửa & Gửi duyệt lại' : 'Chỉnh sửa hồ sơ Làng nghề'}
            </button>
          </div>
        </div>

        {/* Admin moderation note when rejected (or present) */}
        {village.moderation_note && (
          <div className={`vonb-moderation-note ${isRejected ? 'is-rejected' : ''}`}>
            <div className="vonb-moderation-note-title">
              {isRejected ? 'Phản hồi từ Quản trị viên LocalCraft' : 'Ghi chú xét duyệt từ Quản trị viên'}
            </div>
            <p className="vonb-moderation-note-body">{village.moderation_note}</p>
          </div>
        )}

        {/* Approval Progress Timeline */}
        <div className="vonb-timeline-card">
          <div className="vonb-timeline-title">Tiến trình xét duyệt hồ sơ Làng nghề</div>
          <div className="vonb-timeline-grid">
            <div className="vonb-timeline-item is-done">
              <div className="vonb-timeline-badge">✓</div>
              <div>
                <div className="vonb-timeline-step-name">1. Tạo tài khoản đại diện</div>
                <div className="vonb-timeline-step-sub">Đã xác thực email & vai trò Làng nghề</div>
              </div>
            </div>
            <div className="vonb-timeline-item is-done">
              <div className="vonb-timeline-badge">✓</div>
              <div>
                <div className="vonb-timeline-step-name">2. Khởi tạo hồ sơ Làng nghề</div>
                <div className="vonb-timeline-step-sub">Gửi lúc {formatDateTimeVN(village.created_at)}</div>
              </div>
            </div>
            <div
              className={`vonb-timeline-item ${
                isActive ? 'is-done' : isRejected ? 'is-rejected' : 'is-current'
              }`}
            >
              <div className="vonb-timeline-badge">
                {isActive ? '✓' : isRejected ? '!' : '3'}
              </div>
              <div>
                <div className="vonb-timeline-step-name">3. Quản trị viên kiểm duyệt</div>
                <div className="vonb-timeline-step-sub">
                  {isActive
                    ? 'Đã phê duyệt hồ sơ hợp lệ'
                    : isRejected
                    ? 'Yêu cầu chỉnh sửa & bổ sung thông tin'
                    : 'Đang chờ đội ngũ kiểm duyệt xét duyệt'}
                </div>
              </div>
            </div>
            <div className={`vonb-timeline-item ${isActive ? 'is-done' : ''}`}>
              <div className="vonb-timeline-badge">{isActive ? '✓' : '4'}</div>
              <div>
                <div className="vonb-timeline-step-name">4. Hiển thị trên LocalCraft</div>
                <div className="vonb-timeline-step-sub">
                  {isActive ? 'Đang mở đón du khách khám phá' : 'Tự động công khai sau khi duyệt'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Submitted Village Summary Card */}
        <div className="vonb-preview-card">
          <div className="vonb-preview-cover">
            {village.cover_image_url ? (
              <img src={village.cover_image_url} alt={village.village_name} />
            ) : (
              <div className="vonb-preview-cover-empty">
                <span>Chưa cập nhật ảnh bìa đại diện</span>
              </div>
            )}
            <div className="vonb-preview-cover-overlay">
              {village.heritage_badge && (
                <span className="vonb-heritage-tag">{village.heritage_badge}</span>
              )}
              <h3>{village.village_name}</h3>
              {village.tagline && <p>{village.tagline}</p>}
            </div>
          </div>

          <div className="vonb-preview-body">
            <div className="vonb-preview-meta-grid">
              <div className="vonb-preview-meta-item">
                <span>Địa chỉ</span>
                <strong>
                  {[village.address, village.district, village.province].filter(Boolean).join(', ') || '—'}
                </strong>
              </div>
              <div className="vonb-preview-meta-item">
                <span>Nghề thủ công đặc trưng</span>
                <strong>{village.craft_specialty || 'Chưa cập nhật'}</strong>
              </div>
              <div className="vonb-preview-meta-item">
                <span>Niên đại hình thành</span>
                <strong>{village.founded_era || 'Chưa cập nhật'}</strong>
              </div>
              <div className="vonb-preview-meta-item">
                <span>Giờ mở cửa</span>
                <strong>{village.opening_hours || 'Chưa cập nhật'}</strong>
              </div>
            </div>

            {village.description && (
              <div className="vonb-preview-block">
                <div className="vonb-preview-block-label">Giới thiệu tổng quan</div>
                <p>{village.description}</p>
              </div>
            )}

            {(village.signature_feature || village.travel_guide) && (
              <div className="vonb-preview-two-col">
                {village.signature_feature && (
                  <div className="vonb-preview-block">
                    <div className="vonb-preview-block-label">Dấu ấn đặc sắc</div>
                    <p>
                      <strong>{village.signature_feature}</strong>
                      {village.signature_feature_note ? ` — ${village.signature_feature_note}` : ''}
                    </p>
                  </div>
                )}
                {village.travel_guide && (
                  <div className="vonb-preview-block">
                    <div className="vonb-preview-block-label">Hướng dẫn di chuyển & tham quan</div>
                    <p>{village.travel_guide}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="vonb-status-footer">
          <button
            type="button"
            className="vonb-btn-ghost"
            onClick={() => setViewMode('account')}
          >
            ← Quản lý tài khoản cá nhân
          </button>
          <button
            type="button"
            className="vonb-btn-secondary"
            onClick={() => onNavigateToExplore?.('explore')}
          >
            Khám phá LocalCraft
          </button>
        </div>
      </section>
    );
  };

  const statusCode = (existingVillage?.status || '').toUpperCase();
  const unitStatusLabel = !existingVillage
    ? 'Chưa gửi hồ sơ'
    : statusCode === 'PENDING'
    ? 'Đang chờ duyệt'
    : statusCode === 'REJECTED'
    ? 'Cần bổ sung hồ sơ'
    : statusCode === 'ACTIVE'
    ? 'Đã phê duyệt'
    : 'Tạm dừng hiển thị';
  const userName = currentUser?.fullName || currentUser?.email || 'Quản lý làng nghề';
  const avatarChar = userName.trim()[0]?.toUpperCase() || 'Q';

  return (
    <div className="artisan-v2-container">
      {toast && (
        <div className="artisan-toast-banner" role="status" aria-live="polite">
          <span className="toast-icon">{toast.type === 'success' ? '✓' : '!'}</span>
          <span className="toast-text">{toast.msg}</span>
        </div>
      )}

      {/* Mobile Drawer Overlay Backdrop */}
      {mobileSidebarOpen && (
        <div
          className="artisan-v2-sidebar-backdrop active"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar — Unified with ArtisanSidebar */}
      <aside className={`artisan-v2-sidebar ${mobileSidebarOpen ? 'mobile-open' : ''}`}>
        <div className="artisan-v2-sidebar-brand-row">
          <div
            className="artisan-v2-sidebar-brand"
            onClick={() => {
              setViewMode('village');
              setMobileSidebarOpen(false);
            }}
            role="button"
            tabIndex={0}
          >
            <div className="artisan-v2-brand-emblem" style={{ background: '#FCF9F3', padding: 4, overflow: 'hidden' }}>
              <img
                src={pavilionEmblem}
                alt="LocalCraft"
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </div>
            <div className="artisan-v2-brand-texts">
              <span className="artisan-v2-brand-title">LocalCraft</span>
              <span className="artisan-v2-brand-tagline">TINH HOA DI SẢN</span>
            </div>
          </div>
          <button
            type="button"
            className="artisan-v2-sidebar-close-btn"
            onClick={() => setMobileSidebarOpen(false)}
            title="Đóng menu"
            aria-label="Đóng menu"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Unit Status Card */}
        <div className="artisan-v2-unit-card">
          <div className="artisan-v2-unit-label">ĐƠN VỊ LÀNG NGHỀ</div>
          <div className="artisan-v2-unit-title">
            {existingVillage?.village_name || 'Chưa khởi tạo hồ sơ'}
          </div>
          <div className="artisan-v2-unit-meta">
            <span
              className="artisan-v2-unit-dot"
              style={{
                background:
                  statusCode === 'REJECTED'
                    ? '#EF4444'
                    : statusCode === 'PENDING'
                    ? '#F59E0B'
                    : '#EBC69B',
              }}
            />
            <span className="artisan-v2-unit-sub">{unitStatusLabel}</span>
          </div>
        </div>

        {/* Navigation Menu */}
        <nav className="artisan-v2-nav-menu">
          <div className="sidebar-group-block">
            <div className="sidebar-group-title">KHỞI TẠO & PHÊ DUYỆT</div>
            <div className="sidebar-group-items">
              <button
                type="button"
                className={`artisan-v2-nav-item ${viewMode === 'village' ? 'active' : ''}`}
                onClick={() => setViewMode('village')}
              >
                <span className="artisan-v2-nav-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                </span>
                <span className="artisan-v2-nav-label">
                  {existingVillage ? 'Trạng thái phê duyệt' : 'Đăng ký hồ sơ làng nghề'}
                </span>
              </button>
            </div>
          </div>

          <div className="sidebar-group-block">
            <div className="sidebar-group-title">HỆ THỐNG</div>
            <div className="sidebar-group-items">
              <button
                type="button"
                className={`artisan-v2-nav-item ${viewMode === 'account' ? 'active' : ''}`}
                onClick={() => setViewMode('account')}
              >
                <span className="artisan-v2-nav-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                </span>
                <span className="artisan-v2-nav-label">Tài khoản quản lý</span>
              </button>
            </div>
          </div>

          {/* Locked Portal Preview Notice */}
          <div
            style={{
              margin: '16px 12px 0',
              padding: '12px 14px',
              borderRadius: 12,
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px dashed rgba(235, 198, 155, 0.28)',
              fontSize: 12,
              lineHeight: 1.55,
              color: 'rgba(252, 249, 243, 0.72)',
            }}
          >
            <strong style={{ display: 'block', color: '#F7D8B5', marginBottom: 4 }}>
              Cổng vận hành đang khóa
            </strong>
            Các mục Sản phẩm, Workshop, Đơn hàng, Nghệ nhân và Thống kê sẽ tự động mở khóa ngay sau khi hồ sơ Làng nghề được Quản trị viên phê duyệt.
          </div>
        </nav>

        <div className="artisan-v2-sidebar-footer" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 10,
                border: '1px solid rgba(255, 255, 255, 0.16)',
                background: 'rgba(255, 255, 255, 0.06)',
                color: 'rgba(252, 249, 243, 0.88)',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              ← Về trang chủ LocalCraft
            </button>
          )}
        </div>
      </aside>

      {/* Right Content Wrapper — Unified with ArtisanDashboardPage */}
      <div className="artisan-v2-content-wrap">
        <header className="artisan-v2-topbar" role="banner">
          <div className="artisan-v2-topbar-left">
            <button
              type="button"
              className="artisan-v2-mobile-toggle-btn"
              onClick={() => setMobileSidebarOpen((prev) => !prev)}
              title="Mở menu điều hướng"
              aria-label="Mở menu điều hướng"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: '#64706C' }}>
              <span style={{ fontWeight: 600, color: '#8A928F' }}>
                {viewMode === 'account' ? 'Hệ thống' : 'Khởi tạo Làng nghề'}
              </span>
              <span style={{ color: '#C4BCB0' }}>/</span>
              <span style={{ fontWeight: 700, color: '#002720' }}>
                {viewMode === 'account'
                  ? 'Tài khoản quản lý'
                  : existingVillage
                  ? 'Trạng thái phê duyệt hồ sơ'
                  : 'Đăng ký hồ sơ làng nghề'}
              </span>
            </div>
          </div>

          <div className="artisan-v2-topbar-right">
            <div
              className="artisan-v2-user-pill"
              onClick={() => setViewMode('account')}
              role="button"
              tabIndex={0}
              title="Tài khoản quản lý"
            >
              <div className="artisan-v2-user-texts">
                <span className="user-name">{userName}</span>
                <span className="user-role">Quản lý làng nghề</span>
              </div>
              <div className="artisan-v2-user-avatar">
                {currentUser?.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={userName}
                    style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
                  />
                ) : (
                  <span>{avatarChar}</span>
                )}
              </div>
            </div>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                style={{
                  padding: '8px 12px',
                  borderRadius: 9,
                  border: '1px solid #E5D9D5',
                  background: '#FFF7F5',
                  color: '#991B1B',
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Đăng xuất
              </button>
            )}
          </div>
        </header>

        <main className="artisan-v2-main-content">
          <div className="vonb-container" style={{ maxWidth: 1080, padding: 0 }}>
          {viewMode === 'account' ? (
            <VillageAccountTab
              villageName={existingVillage?.village_name}
              villageStatus={existingVillage?.status || null}
              onProfileUpdated={onProfileUpdated}
              onNavigateToVillageProfile={() => setViewMode('village')}
              showToast={(msg) => showToast(msg, 'success')}
            />
          ) : (
          <>
          {/* Hero Header */}
          <header className="vonb-hero">
            <div className="vonb-hero-top">
              <div className="vonb-eyebrow">
                <span className="vonb-eyebrow-dot" />
                <span>
                  {existingVillage
                    ? 'TRẠNG THÁI PHÊ DUYỆT LÀNG NGHỀ'
                    : 'KHỞI TẠO HỒ SƠ LÀNG NGHỀ · BƯỚC 2 / 2'}
                </span>
              </div>
              {existingVillage && isEditing && (
                <button
                  type="button"
                  className="vonb-back-link"
                  onClick={() => {
                    setForm(mapVillageToForm(existingVillage));
                    setIsEditing(false);
                  }}
                >
                  ← Quay lại trạng thái hồ sơ
                </button>
              )}
              {!existingVillage && (
                <button
                  type="button"
                  className="vonb-back-link"
                  onClick={() => setViewMode('account')}
                >
                  Để sau, xem tài khoản quản lý →
                </button>
              )}
            </div>

            <h1 className="vonb-title">
              {!existingVillage
                ? 'Khởi tạo hồ sơ Làng nghề truyền thống'
                : isEditing
                ? existingVillage.status === 'REJECTED'
                  ? 'Chỉnh sửa & Gửi duyệt lại hồ sơ Làng nghề'
                  : 'Cập nhật hồ sơ Làng nghề của bạn'
                : existingVillage.village_name}
            </h1>
            <p className="vonb-subtitle">
              {!existingVillage
                ? 'Điền đầy đủ thông tin định danh, địa chỉ, hình ảnh và nét đặc trưng của làng nghề. Hồ sơ sẽ được lưu trực tiếp vào hệ thống ở trạng thái Chờ phê duyệt để Quản trị viên LocalCraft xác minh.'
                : isEditing
                ? 'Mọi thay đổi của bạn sẽ được lưu đồng bộ vào hồ sơ làng nghề. Nếu hồ sơ trước đó bị từ chối, việc lưu cập nhật sẽ tự động gửi lại cho Quản trị viên xét duyệt.'
                : 'Theo dõi trạng thái xét duyệt hồ sơ làng nghề và cập nhật thông tin di sản bất kỳ lúc nào.'}
            </p>
          </header>

          {/* Loading */}
          {authLoading || loading ? (
            <div className="vonb-loading-card">
              <div className="vonb-spinner" />
              <p>Đang tải hồ sơ Làng nghề của bạn...</p>
            </div>
          ) : !canOnboardVillage ? (
            /* Non-CRAFT_VILLAGE Role Notice */
            <div className="vonb-guard-card">
              <div className="vonb-guard-icon">🏺</div>
              <h2>Trang này dành riêng cho tài khoản vai trò Làng nghề</h2>
              <p>
                Tài khoản hiện tại của bạn đang sử dụng vai trò Du khách. Để đăng ký một Làng nghề
                mới lên LocalCraft, vui lòng tạo tài khoản đại diện Làng nghề ở trang Đăng ký.
              </p>
              <div className="vonb-guard-actions">
                <button
                  type="button"
                  className="vonb-btn-secondary"
                  onClick={() => onNavigateToExplore?.('explore')}
                >
                  Khám phá Làng nghề
                </button>
                <button
                  type="button"
                  className="vonb-btn-primary"
                  onClick={() => onNavigateToRegister?.()}
                >
                  Đăng ký tài khoản Làng nghề
                </button>
              </div>
            </div>
          ) : existingVillage && !isEditing ? (
            /* Status Hub */
            renderStatusHub(existingVillage)
          ) : (
            /* 4-Step Interactive Onboarding Wizard */
            <div className="vonb-wizard">
              {/* Pinned Admin rejection feedback when editing a REJECTED village */}
              {existingVillage?.status === 'REJECTED' && existingVillage.moderation_note && (
                <div className="vonb-moderation-note is-rejected">
                  <div className="vonb-moderation-note-title">
                    Lưu ý cần khắc phục theo phản hồi của Quản trị viên
                  </div>
                  <p className="vonb-moderation-note-body">{existingVillage.moderation_note}</p>
                </div>
              )}

              {/* Stepper */}
              <nav className="vonb-stepper" aria-label="Các bước khởi tạo hồ sơ Làng nghề">
                {STEPS.map((s) => {
                  const isActive = step === s.id;
                  const isDone = step > s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={`vonb-step-btn ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                      onClick={() => handleJumpStep(s.id)}
                    >
                      <span className="vonb-step-num">{isDone ? '✓' : s.num}</span>
                      <span className="vonb-step-text">
                        <strong>{s.title}</strong>
                        <small>{s.subtitle}</small>
                      </span>
                    </button>
                  );
                })}
              </nav>

              {/* Main Card */}
              <div className="vonb-card">
                {/* STEP 1: Identity & Cover Image */}
                {step === 1 && (
                  <div className="vonb-step-body">
                    <div className="vonb-section-head">
                      <span className="vonb-section-tag">Bước 1 / 4</span>
                      <h2>Thông tin định danh & Ảnh bìa đại diện</h2>
                      <p>
                        Giới thiệu tên gọi chính thức, hình ảnh đặc trưng và câu chuyện tổng quan giúp
                        Quản trị viên và du khách nhận diện Làng nghề của bạn.
                      </p>
                    </div>

                    {/* Cover Image Upload Zone */}
                    <div className="vonb-field-block">
                      <div className="vonb-label-row">
                        <label className="vonb-label">Ảnh bìa Làng nghề (Khuyến nghị 16:9)</label>
                        <button
                          type="button"
                          className="vonb-link-btn"
                          onClick={() => setShowManualUrlInput((prev) => !prev)}
                        >
                          {showManualUrlInput ? 'Ẩn ô dán đường dẫn' : 'Hoặc dán URL ảnh'}
                        </button>
                      </div>

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif"
                        style={{ display: 'none' }}
                        onChange={(e) => handleCoverFileSelected(e.target.files?.[0] || null)}
                      />

                      {form.cover_image_url ? (
                        <div className="vonb-cover-preview">
                          <img src={form.cover_image_url} alt="Ảnh bìa làng nghề" />
                          {isUploadingCover && (
                            <div className="vonb-cover-uploading">
                              <div className="vonb-spinner" />
                              <span>Đang tải ảnh lên Cloudinary...</span>
                            </div>
                          )}
                          <div className="vonb-cover-actions">
                            <button
                              type="button"
                              className="vonb-cover-btn"
                              disabled={isUploadingCover}
                              onClick={() => fileInputRef.current?.click()}
                            >
                              Đổi ảnh bìa
                            </button>
                            <button
                              type="button"
                              className="vonb-cover-btn is-danger"
                              disabled={isUploadingCover}
                              onClick={() => updateField('cover_image_url', '')}
                            >
                              Xóa ảnh
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="vonb-upload-dropzone"
                          disabled={isUploadingCover}
                          onClick={() => fileInputRef.current?.click()}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            handleCoverFileSelected(e.dataTransfer.files?.[0] || null);
                          }}
                        >
                          {isUploadingCover ? (
                            <>
                              <div className="vonb-spinner" />
                              <strong>Đang tải ảnh lên Cloudinary...</strong>
                              <span>Vui lòng chờ trong giây lát</span>
                            </>
                          ) : (
                            <>
                              <span className="vonb-upload-icon">📷</span>
                              <strong>Nhấn để tải ảnh bìa hoặc kéo thả vào đây</strong>
                              <span>Hỗ trợ JPG, PNG, WEBP, AVIF · Tối đa 10MB</span>
                            </>
                          )}
                        </button>
                      )}

                      {showManualUrlInput && (
                        <div style={{ marginTop: 10 }}>
                          <input
                            type="url"
                            className="vonb-input"
                            placeholder="https://res.cloudinary.com/... hoặc đường dẫn ảnh công khai"
                            value={form.cover_image_url}
                            onChange={(e) => updateField('cover_image_url', e.target.value)}
                          />
                        </div>
                      )}
                    </div>

                    {/* Name & Slug */}
                    <div className="vonb-grid-2">
                      <div className="vonb-field-block">
                        <label className="vonb-label" htmlFor="vonb-name">
                          Tên Làng nghề <span className="vonb-req">*</span>
                        </label>
                        <input
                          id="vonb-name"
                          type="text"
                          className={`vonb-input ${errors.village_name ? 'is-error' : ''}`}
                          placeholder="VD: Làng gốm cổ Bát Tràng"
                          value={form.village_name}
                          onChange={(e) => updateField('village_name', e.target.value)}
                        />
                        {errors.village_name && (
                          <div className="vonb-error">{errors.village_name}</div>
                        )}
                      </div>

                      <div className="vonb-field-block">
                        <div className="vonb-label-row">
                          <label className="vonb-label" htmlFor="vonb-slug">
                            Đường dẫn định danh (Slug)
                          </label>
                          {slugManuallyEdited && (
                            <button
                              type="button"
                              className="vonb-link-btn"
                              onClick={() => {
                                setSlugManuallyEdited(false);
                                setForm((prev) => ({
                                  ...prev,
                                  slug: slugifyVi(prev.village_name),
                                }));
                              }}
                            >
                              Tạo tự động
                            </button>
                          )}
                        </div>
                        <div className="vonb-slug-wrap">
                          <span className="vonb-slug-prefix">/villages/</span>
                          <input
                            id="vonb-slug"
                            type="text"
                            className="vonb-input vonb-slug-input"
                            placeholder="lang-gom-co-bat-trang"
                            value={form.slug}
                            onChange={(e) => {
                              setSlugManuallyEdited(true);
                              setForm((prev) => ({
                                ...prev,
                                slug: e.target.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9-]/g, '-'),
                              }));
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Tagline */}
                    <div className="vonb-field-block">
                      <label className="vonb-label" htmlFor="vonb-tagline">
                        Câu khẩu hiệu ngắn (Tagline)
                      </label>
                      <input
                        id="vonb-tagline"
                        type="text"
                        className="vonb-input"
                        placeholder="VD: Hơn 500 năm giữ lửa men lam bên dòng sông Hồng"
                        maxLength={300}
                        value={form.tagline}
                        onChange={(e) => updateField('tagline', e.target.value)}
                      />
                    </div>

                    {/* Heritage Badge & Founded Era */}
                    <div className="vonb-grid-2">
                      <div className="vonb-field-block">
                        <label className="vonb-label" htmlFor="vonb-badge">
                          Danh hiệu / Nhãn di sản
                        </label>
                        <input
                          id="vonb-badge"
                          type="text"
                          className="vonb-input"
                          placeholder="VD: Di sản văn hóa phi vật thể quốc gia"
                          maxLength={150}
                          value={form.heritage_badge}
                          onChange={(e) => updateField('heritage_badge', e.target.value)}
                        />
                      </div>

                      <div className="vonb-field-block">
                        <label className="vonb-label" htmlFor="vonb-era">
                          Niên đại hình thành
                        </label>
                        <input
                          id="vonb-era"
                          type="text"
                          className="vonb-input"
                          placeholder="VD: Thế kỷ XIV · Hơn 600 năm lịch sử"
                          maxLength={100}
                          value={form.founded_era}
                          onChange={(e) => updateField('founded_era', e.target.value)}
                        />
                      </div>
                    </div>

                    {/* About Headline & Description */}
                    <div className="vonb-field-block">
                      <label className="vonb-label" htmlFor="vonb-headline">
                        Tiêu đề giới thiệu nổi bật
                      </label>
                      <input
                        id="vonb-headline"
                        type="text"
                        className="vonb-input"
                        placeholder="VD: Nơi đất sét và bàn tay nghệ nhân dệt nên hồn cốt gốm Việt"
                        maxLength={255}
                        value={form.about_headline}
                        onChange={(e) => updateField('about_headline', e.target.value)}
                      />
                    </div>

                    <div className="vonb-field-block">
                      <div className="vonb-label-row">
                        <label className="vonb-label" htmlFor="vonb-desc">
                          Mô tả tổng quan Làng nghề <span className="vonb-req">*</span>
                        </label>
                        <span className="vonb-char-count">
                          {form.description.trim().length} ký tự
                        </span>
                      </div>
                      <textarea
                        id="vonb-desc"
                        rows={5}
                        className={`vonb-textarea ${errors.description ? 'is-error' : ''}`}
                        placeholder="Giới thiệu lịch sử hình thành, quy mô nghệ nhân, dòng sản phẩm chủ lực và trải nghiệm văn hóa dành cho du khách khi ghé thăm..."
                        value={form.description}
                        onChange={(e) => updateField('description', e.target.value)}
                      />
                      {errors.description && (
                        <div className="vonb-error">{errors.description}</div>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP 2: Location & Coordinates */}
                {step === 2 && (
                  <div className="vonb-step-body">
                    <div className="vonb-section-head">
                      <span className="vonb-section-tag">Bước 2 / 4</span>
                      <h2>Địa chỉ địa lý & Điểm nhấn vị trí</h2>
                      <p>
                        Cung cấp địa chỉ chính xác để du khách dễ dàng tìm đường đến tham quan, đặt
                        workshop và khám phá làng nghề theo khu vực.
                      </p>
                    </div>

                    <div className="vonb-address-box">
                      <VnAddressFields
                        province={form.province}
                        ward={form.district}
                        detail={form.address}
                        onProvinceChange={(val) => updateField('province', val)}
                        onWardChange={(val) => updateField('district', val)}
                        onDetailChange={(val) => updateField('address', val)}
                        provinceError={errors.province}
                        requiredProvince={true}
                        detailLabel="Địa chỉ chi tiết (Thôn, xóm, số nhà, đường làng)"
                        detailPlaceholder="VD: Thôn 2 Bát Tràng, đường Giang Cao..."
                        idPrefix="vonb-addr"
                      />
                    </div>

                    <div className="vonb-grid-2">
                      <div className="vonb-field-block">
                        <label className="vonb-label" htmlFor="vonb-loc-hi">
                          Điểm nhấn vị trí
                        </label>
                        <input
                          id="vonb-loc-hi"
                          type="text"
                          className="vonb-input"
                          placeholder="VD: Nằm bên tả ngạn sông Hồng, cách trung tâm Hà Nội 14 km"
                          maxLength={300}
                          value={form.location_highlight}
                          onChange={(e) => updateField('location_highlight', e.target.value)}
                        />
                      </div>

                      <div className="vonb-field-block">
                        <label className="vonb-label" htmlFor="vonb-landmarks">
                          Địa danh lân cận nổi bật
                        </label>
                        <input
                          id="vonb-landmarks"
                          type="text"
                          className="vonb-input"
                          placeholder="VD: Bảo tàng Gốm Bát Tràng, Chợ gốm cổ, Đình làng Bát Tràng"
                          maxLength={255}
                          value={form.nearby_landmarks}
                          onChange={(e) => updateField('nearby_landmarks', e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="vonb-coords-box">
                      <div className="vonb-coords-head">
                        <strong>Tọa độ bản đồ GPS (Tùy chọn)</strong>
                        <span>
                          Giúp ghim chính xác vị trí Làng nghề trên bản đồ khám phá. Bạn có thể lấy từ
                          Google Maps bằng cách nhấp chuột phải vào vị trí làng nghề.
                        </span>
                      </div>
                      <div className="vonb-grid-2">
                        <div className="vonb-field-block">
                          <label className="vonb-label" htmlFor="vonb-lat">
                            Vĩ độ (Latitude)
                          </label>
                          <input
                            id="vonb-lat"
                            type="text"
                            inputMode="decimal"
                            className={`vonb-input ${errors.latitude ? 'is-error' : ''}`}
                            placeholder="VD: 20.9765420"
                            value={form.latitude}
                            onChange={(e) => updateField('latitude', e.target.value)}
                          />
                          {errors.latitude && <div className="vonb-error">{errors.latitude}</div>}
                        </div>

                        <div className="vonb-field-block">
                          <label className="vonb-label" htmlFor="vonb-lng">
                            Kinh độ (Longitude)
                          </label>
                          <input
                            id="vonb-lng"
                            type="text"
                            inputMode="decimal"
                            className={`vonb-input ${errors.longitude ? 'is-error' : ''}`}
                            placeholder="VD: 105.9154820"
                            value={form.longitude}
                            onChange={(e) => updateField('longitude', e.target.value)}
                          />
                          {errors.longitude && <div className="vonb-error">{errors.longitude}</div>}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 3: Craft Specialty & Visitor Guide */}
                {step === 3 && (
                  <div className="vonb-step-body">
                    <div className="vonb-section-head">
                      <span className="vonb-section-tag">Bước 3 / 4</span>
                      <h2>Tinh hoa nghề truyền thống & Hướng dẫn tham quan</h2>
                      <p>
                        Làm nổi bật kỹ thuật chế tác độc đáo và chia sẻ kinh nghiệm di chuyển, giờ mở
                        cửa để du khách lên lịch trình thuận tiện nhất.
                      </p>
                    </div>

                    {/* Craft Specialty with Quick Presets */}
                    <div className="vonb-field-block">
                      <label className="vonb-label" htmlFor="vonb-specialty">
                        Nghề thủ công đặc trưng
                      </label>
                      <input
                        id="vonb-specialty"
                        type="text"
                        className="vonb-input"
                        placeholder="VD: Gốm sứ men lam & men rạn vuốt tay truyền thống"
                        maxLength={200}
                        value={form.craft_specialty}
                        onChange={(e) => updateField('craft_specialty', e.target.value)}
                      />
                      <div className="vonb-chip-group">
                        {CRAFT_SPECIALTY_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={`vonb-chip ${
                              form.craft_specialty === preset ? 'is-selected' : ''
                            }`}
                            onClick={() => updateField('craft_specialty', preset)}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="vonb-field-block">
                      <label className="vonb-label" htmlFor="vonb-spec-note">
                        Ghi chú về kỹ thuật / chất liệu đặc trưng
                      </label>
                      <input
                        id="vonb-spec-note"
                        type="text"
                        className="vonb-input"
                        placeholder="VD: Đất sét trắng tinh luyện kết hợp kỹ thuật vẽ tay hoa văn lam cổ"
                        maxLength={300}
                        value={form.craft_specialty_note}
                        onChange={(e) => updateField('craft_specialty_note', e.target.value)}
                      />
                    </div>

                    <div className="vonb-grid-2">
                      <div className="vonb-field-block">
                        <label className="vonb-label" htmlFor="vonb-sig">
                          Dấu ấn riêng biệt của Làng nghề
                        </label>
                        <input
                          id="vonb-sig"
                          type="text"
                          className="vonb-input"
                          placeholder="VD: Lò bầu cổ nung củi & men hỏa biến tự nhiên"
                          maxLength={200}
                          value={form.signature_feature}
                          onChange={(e) => updateField('signature_feature', e.target.value)}
                        />
                      </div>

                      <div className="vonb-field-block">
                        <label className="vonb-label" htmlFor="vonb-sig-note">
                          Mô tả ngắn dấu ấn riêng biệt
                        </label>
                        <input
                          id="vonb-sig-note"
                          type="text"
                          className="vonb-input"
                          placeholder="VD: Mỗi mẻ nung cho ra sắc men độc bản không thể sao chép"
                          maxLength={300}
                          value={form.signature_feature_note}
                          onChange={(e) => updateField('signature_feature_note', e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="vonb-divider" />

                    <div className="vonb-grid-2">
                      <div className="vonb-field-block">
                        <label className="vonb-label" htmlFor="vonb-hours">
                          Giờ mở cửa đón khách
                        </label>
                        <input
                          id="vonb-hours"
                          type="text"
                          className="vonb-input"
                          placeholder="VD: 08:00 – 17:30 hàng ngày"
                          maxLength={100}
                          value={form.opening_hours}
                          onChange={(e) => updateField('opening_hours', e.target.value)}
                        />
                        <div className="vonb-chip-group">
                          {OPENING_HOURS_PRESETS.map((p) => (
                            <button
                              key={p}
                              type="button"
                              className={`vonb-chip ${form.opening_hours === p ? 'is-selected' : ''}`}
                              onClick={() => updateField('opening_hours', p)}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="vonb-field-block">
                        <label className="vonb-label" htmlFor="vonb-best-time">
                          Thời điểm ghé thăm lý tưởng
                        </label>
                        <input
                          id="vonb-best-time"
                          type="text"
                          className="vonb-input"
                          placeholder="VD: Buổi sáng 08:30 – 11:00 khi các xưởng bắt đầu lên lò"
                          maxLength={150}
                          value={form.best_visit_time}
                          onChange={(e) => updateField('best_visit_time', e.target.value)}
                        />
                        <div className="vonb-chip-group">
                          {BEST_VISIT_PRESETS.map((p) => (
                            <button
                              key={p}
                              type="button"
                              className={`vonb-chip ${form.best_visit_time === p ? 'is-selected' : ''}`}
                              onClick={() => updateField('best_visit_time', p)}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="vonb-field-block">
                      <label className="vonb-label" htmlFor="vonb-guide">
                        Hướng dẫn di chuyển & Kinh nghiệm tham quan
                      </label>
                      <textarea
                        id="vonb-guide"
                        rows={4}
                        className="vonb-textarea"
                        placeholder="Gợi ý tuyến xe buýt/đường di chuyển, chỗ gửi xe, trang phục phù hợp khi trải nghiệm làm nghề cùng nghệ nhân..."
                        value={form.travel_guide}
                        onChange={(e) => updateField('travel_guide', e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {/* STEP 4: Review & Submit */}
                {step === 4 && (
                  <div className="vonb-step-body">
                    <div className="vonb-section-head">
                      <span className="vonb-section-tag">Bước 4 / 4</span>
                      <h2>Xem trước hồ sơ & Gửi Quản trị viên phê duyệt</h2>
                      <p>
                        Kiểm tra lại toàn bộ thông tin Làng nghề của bạn trước khi gửi. Sau khi bấm
                        gửi, hồ sơ sẽ được lưu ở trạng thái <strong>Chờ phê duyệt</strong>.
                      </p>
                    </div>

                    {/* Completeness Summary */}
                    <div className="vonb-completeness-box">
                      <div className="vonb-completeness-top">
                        <div>
                          <strong>Mức độ hoàn thiện hồ sơ: {completenessInfo.percent}%</strong>
                          <span>
                            ({completenessInfo.doneCount}/{completenessInfo.total} hạng mục đã điền)
                          </span>
                        </div>
                        <div className="vonb-progress-track">
                          <div
                            className="vonb-progress-fill"
                            style={{ width: `${completenessInfo.percent}%` }}
                          />
                        </div>
                      </div>
                      <div className="vonb-checklist">
                        {completenessInfo.checks.map((item) => (
                          <span
                            key={item.label}
                            className={`vonb-check-pill ${item.ok ? 'is-ok' : ''}`}
                          >
                            {item.ok ? '✓' : '○'} {item.label}
                            {item.required && !item.ok ? ' (Bắt buộc)' : ''}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Live Editorial Preview Card */}
                    <div className="vonb-preview-card">
                      <div className="vonb-preview-cover">
                        {form.cover_image_url ? (
                          <img src={form.cover_image_url} alt={form.village_name || 'Ảnh bìa'} />
                        ) : (
                          <div className="vonb-preview-cover-empty">
                            <span>Chưa tải ảnh bìa · Có thể bổ sung ở Bước 1</span>
                          </div>
                        )}
                        <div className="vonb-preview-cover-overlay">
                          {form.heritage_badge && (
                            <span className="vonb-heritage-tag">{form.heritage_badge}</span>
                          )}
                          <h3>{form.village_name || 'Tên Làng nghề chưa nhập'}</h3>
                          {form.tagline && <p>{form.tagline}</p>}
                        </div>
                      </div>

                      <div className="vonb-preview-body">
                        <div className="vonb-preview-meta-grid">
                          <div className="vonb-preview-meta-item">
                            <span>Địa chỉ</span>
                            <strong>{fullAddressPreview || 'Chưa chọn địa chỉ'}</strong>
                          </div>
                          <div className="vonb-preview-meta-item">
                            <span>Nghề đặc trưng</span>
                            <strong>{form.craft_specialty || 'Chưa cập nhật'}</strong>
                          </div>
                          <div className="vonb-preview-meta-item">
                            <span>Niên đại</span>
                            <strong>{form.founded_era || 'Chưa cập nhật'}</strong>
                          </div>
                          <div className="vonb-preview-meta-item">
                            <span>Giờ mở cửa</span>
                            <strong>{form.opening_hours || 'Chưa cập nhật'}</strong>
                          </div>
                        </div>

                        <div className="vonb-preview-block">
                          <div className="vonb-preview-block-label">
                            {form.about_headline || 'Giới thiệu tổng quan'}
                          </div>
                          <p>{form.description || 'Chưa có mô tả tổng quan.'}</p>
                        </div>

                        {(form.signature_feature || form.location_highlight || form.travel_guide) && (
                          <div className="vonb-preview-two-col">
                            {form.signature_feature && (
                              <div className="vonb-preview-block">
                                <div className="vonb-preview-block-label">Dấu ấn riêng biệt</div>
                                <p>
                                  <strong>{form.signature_feature}</strong>
                                  {form.signature_feature_note
                                    ? ` — ${form.signature_feature_note}`
                                    : ''}
                                </p>
                              </div>
                            )}
                            {form.location_highlight && (
                              <div className="vonb-preview-block">
                                <div className="vonb-preview-block-label">Điểm nhấn vị trí</div>
                                <p>{form.location_highlight}</p>
                              </div>
                            )}
                            {form.travel_guide && (
                              <div className="vonb-preview-block">
                                <div className="vonb-preview-block-label">Hướng dẫn tham quan</div>
                                <p>{form.travel_guide}</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Approval Notice */}
                    <div className="vonb-submit-notice">
                      <span className="vonb-submit-notice-icon">🛡️</span>
                      <div>
                        <strong>Cam kết xét duyệt minh bạch</strong>
                        <p>
                          Hồ sơ được lưu trực tiếp vào danh mục Làng nghề với trạng thái{' '}
                          <strong>Chờ phê duyệt (PENDING)</strong>. Quản trị viên LocalCraft sẽ xem
                          xét và gửi thông báo ngay khi hồ sơ được phê duyệt để hiển thị công khai.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Card Footer Actions */}
                <div className="vonb-card-footer">
                  <div>
                    {step > 1 ? (
                      <button
                        type="button"
                        className="vonb-btn-ghost"
                        onClick={handlePrevStep}
                        disabled={isSubmitting}
                      >
                        ← Quay lại bước {step - 1}
                      </button>
                    ) : (
                      <span className="vonb-footer-hint">
                        Các trường có dấu <span className="vonb-req">*</span> là bắt buộc
                      </span>
                    )}
                  </div>

                  <div className="vonb-footer-right">
                    {step < 4 ? (
                      <button
                        type="button"
                        className="vonb-btn-primary"
                        onClick={handleNextStep}
                        disabled={isUploadingCover}
                      >
                        Tiếp tục bước {step + 1} →
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="vonb-btn-submit"
                        onClick={handleSubmitProfile}
                        disabled={isSubmitting || isUploadingCover}
                      >
                        {isSubmitting
                          ? 'Đang gửi hồ sơ...'
                          : existingVillage
                          ? existingVillage.status === 'REJECTED'
                            ? 'Lưu & Gửi duyệt lại hồ sơ'
                            : 'Lưu cập nhật hồ sơ'
                          : 'Gửi hồ sơ phê duyệt'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
          </>
          )}
          </div>
        </main>
      </div>
    </div>
  );
};

export default VillageOnboardingPage;
