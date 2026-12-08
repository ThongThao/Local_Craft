import React, { useEffect, useRef, useState } from 'react';
import VnAddressFields from '@/components/ui/VnAddressSelector';
import {
  authApi,
  supportApi,
  uploadApi,
  SupportRequestCategory,
  SupportRequestDto,
  UserProfile,
} from '@/services/api';
import {
  fetchVnProvinces,
  fetchVnWards,
  formatVnFullAddress,
  parseVnAddressString,
} from '@/services/api/vnAddress';

interface VillageAccountTabProps {
  villageName?: string;
  villageStatus?: string | null;
  onProfileUpdated?: (updated: { fullName?: string; avatarUrl?: string }) => void;
  onNavigateToVillageProfile?: () => void;
  showToast?: (message: string) => void;
}

const SUPPORT_STATUS_STYLE: Record<string, { bg: string; color: string; dot: string }> = {
  PENDING: { bg: '#FEF3C7', color: '#92400E', dot: '#D97706' },
  IN_PROGRESS: { bg: '#E0F2FE', color: '#0369A1', dot: '#0284C7' },
  RESOLVED: { bg: '#DCFCE7', color: '#166534', dot: '#16A34A' },
  REJECTED: { bg: '#FEE2E2', color: '#991B1B', dot: '#DC2626' },
};

const VILLAGE_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  ACTIVE: { label: 'ĐANG HOẠT ĐỘNG', color: '#10B981' },
  PENDING: { label: 'CHỜ PHÊ DUYỆT', color: '#F59E0B' },
  REJECTED: { label: 'CẦN BỔ SUNG HỒ SƠ', color: '#EF4444' },
  INACTIVE: { label: 'TẠM DỪNG', color: '#64748B' },
};

export const VillageAccountTab: React.FC<VillageAccountTabProps> = ({
  villageName,
  villageStatus,
  onProfileUpdated,
  onNavigateToVillageProfile,
  showToast,
}) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Account info form
  const [fullName, setFullName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [addrProvince, setAddrProvince] = useState<string>('');
  const [addrWard, setAddrWard] = useState<string>('');
  const [addrDetail, setAddrDetail] = useState<string>('');
  const [avatarUrl, setAvatarUrl] = useState<string>('');
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);

  // Change password form
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPasswords, setShowPasswords] = useState<boolean>(false);
  const [isChangingPassword, setIsChangingPassword] = useState<boolean>(false);
  const [pwError, setPwError] = useState<string | null>(null);

  // Support requests
  const [supportRequests, setSupportRequests] = useState<SupportRequestDto[]>([]);
  const [supportCategory, setSupportCategory] = useState<SupportRequestCategory>('ACCOUNT');
  const [supportSubject, setSupportSubject] = useState<string>('');
  const [supportDescription, setSupportDescription] = useState<string>('');
  const [requestedEmail, setRequestedEmail] = useState<string>('');
  const [isSubmittingSupport, setIsSubmittingSupport] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const userTouchedAddressRef = useRef<boolean>(false);

  const loadAccountData = () => {
    let active = true;
    setIsLoading(true);
    Promise.allSettled([authApi.getMe(), supportApi.getMyRequests()])
      .then(([meRes, supRes]) => {
        if (!active) return;
        if (meRes.status === 'fulfilled' && meRes.value.success && meRes.value.data) {
          const u = meRes.value.data;
          setProfile(u);
          setFullName(u.full_name || '');
          setPhone(u.phone || '');
          setAvatarUrl(u.avatar_url || '');

          const savedAddress = (u.address || '').trim();
          userTouchedAddressRef.current = false;
          setAddrProvince('');
          setAddrWard('');
          setAddrDetail(savedAddress);
          if (savedAddress) {
            Promise.all([fetchVnProvinces(), fetchVnWards()])
              .then(([provs, wards]) => {
                if (!active || userTouchedAddressRef.current) return;
                const parsed = parseVnAddressString(savedAddress, provs, wards);
                if (parsed.province) {
                  setAddrProvince(parsed.province);
                  setAddrWard(parsed.ward);
                  setAddrDetail(parsed.detail || '');
                }
              })
              .catch(() => {});
          }
        }
        if (supRes.status === 'fulfilled' && supRes.value.success && Array.isArray(supRes.value.data)) {
          setSupportRequests(supRes.value.data);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  };

  useEffect(() => {
    return loadAccountData();
  }, []);

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast?.('Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WEBP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast?.('Ảnh đại diện tối đa 5MB.');
      return;
    }
    setIsUploadingAvatar(true);
    try {
      const uploadRes = await uploadApi.uploadImage(file, 'avatars');
      const nextUrl = uploadRes.data?.secure_url || uploadRes.data?.url;
      if (uploadRes.success && nextUrl) {
        const saveRes = await authApi.updateMe({ avatar_url: nextUrl });
        if (saveRes.success) {
          setAvatarUrl(nextUrl);
          if (saveRes.data) setProfile(saveRes.data);
          onProfileUpdated?.({ avatarUrl: nextUrl, fullName });
          showToast?.('Đã cập nhật ảnh đại diện tài khoản.');
        } else {
          showToast?.(saveRes.message || 'Không thể lưu ảnh đại diện.');
        }
      } else {
        showToast?.(uploadRes.message || 'Không thể tải ảnh đại diện.');
      }
    } catch (err: any) {
      showToast?.(err?.message || 'Lỗi tải ảnh đại diện.');
    } finally {
      setIsUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!fullName.trim()) {
      showToast?.('Vui lòng nhập họ và tên người quản lý.');
      return;
    }
    setIsSavingProfile(true);
    try {
      const composedAddress = addrProvince
        ? formatVnFullAddress({
            detail: addrDetail,
            ward: addrWard,
            province: addrProvince,
          })
        : addrDetail.trim();

      const res = await authApi.updateMe({
        full_name: fullName.trim(),
        phone: phone.trim(),
        address: composedAddress,
        avatar_url: avatarUrl.trim(),
      });
      if (res.success && res.data) {
        setProfile(res.data);
        onProfileUpdated?.({
          fullName: res.data.full_name,
          avatarUrl: res.data.avatar_url || undefined,
        });
        showToast?.('Đã lưu thông tin tài khoản quản lý thành công.');
      } else {
        showToast?.(res.message || 'Không thể cập nhật thông tin tài khoản.');
      }
    } catch (err: any) {
      showToast?.(err?.message || 'Lỗi khi lưu thông tin tài khoản.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    if (!currentPassword || !newPassword) {
      setPwError('Vui lòng nhập mật khẩu hiện tại và mật khẩu mới.');
      return;
    }
    if (newPassword.length < 8) {
      setPwError('Mật khẩu mới cần có ít nhất 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setIsChangingPassword(true);
    try {
      const res = await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      if (res.success) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        showToast?.('Đổi mật khẩu thành công!');
      } else {
        setPwError(res.message || 'Không thể đổi mật khẩu.');
      }
    } catch (err: any) {
      setPwError(err?.message || 'Mật khẩu hiện tại không đúng hoặc có lỗi xảy ra.');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleCreateSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportSubject.trim() || !supportDescription.trim()) {
      showToast?.('Vui lòng nhập đầy đủ tiêu đề và nội dung yêu cầu hỗ trợ.');
      return;
    }
    if (supportCategory === 'EMAIL_CHANGE') {
      const emailVal = requestedEmail.trim();
      if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
        showToast?.('Vui lòng nhập địa chỉ email mới hợp lệ.');
        return;
      }
    }
    setIsSubmittingSupport(true);
    try {
      const res = await supportApi.createRequest({
        category: supportCategory,
        subject: supportSubject.trim(),
        description: supportDescription.trim(),
        requested_email:
          supportCategory === 'EMAIL_CHANGE' && requestedEmail.trim()
            ? requestedEmail.trim()
            : undefined,
      });
      if (res.success && res.data) {
        setSupportRequests((prev) => [res.data!, ...prev]);
        setSupportSubject('');
        setSupportDescription('');
        setRequestedEmail('');
        showToast?.('Đã gửi yêu cầu hỗ trợ tới Quản trị viên LocalCraft.');
      } else {
        showToast?.(res.message || 'Không thể gửi yêu cầu hỗ trợ.');
      }
    } catch (err: any) {
      showToast?.(err?.message || 'Lỗi khi gửi yêu cầu hỗ trợ.');
    } finally {
      setIsSubmittingSupport(false);
    }
  };

  const avatarChar = (fullName || profile?.email || 'Q').trim()[0]?.toUpperCase() || 'Q';
  const statusInfo =
    VILLAGE_STATUS_LABEL[(villageStatus || '').toUpperCase()] || null;

  return (
    <div className="artisan-tab-pane village-profile-pane">
      {/* 1. Unified Luxury Header Toolbar Card (matches VillageProfileTab) */}
      <div className="village-profile-header-card">
        <div className="header-info-left">
          <div className="header-badge-row">
            <span className="village-heritage-pill">TÀI KHOẢN QUẢN LÝ</span>
            {statusInfo && (
              <span
                className="saved-status-pill"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    backgroundColor: statusInfo.color,
                  }}
                />
                <span>{statusInfo.label}</span>
              </span>
            )}
          </div>
          <h2 className="village-header-title">
            {isLoading ? 'Đang tải thông tin...' : fullName || 'Quản lý Làng nghề'}
          </h2>
          <p className="village-header-subtitle">
            {profile?.email || '—'}
            {villageName ? ` · Đơn vị quản lý: ${villageName}` : ''}
          </p>
        </div>

        <div className="header-actions-right">
          {onNavigateToVillageProfile && (
            <button
              type="button"
              className="btn-cancel-luxury"
              onClick={onNavigateToVillageProfile}
            >
              <span>Hồ sơ Làng nghề →</span>
            </button>
          )}
          <button
            type="button"
            className={`btn-save-luxury ${isSavingProfile ? 'loading' : ''}`}
            onClick={() => handleSaveProfile()}
            disabled={isSavingProfile || isLoading}
          >
            {isSavingProfile ? (
              <>
                <span className="btn-spinner" />
                <span>Đang lưu...</span>
              </>
            ) : (
              <>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                  <polyline points="17 21 17 13 7 13 7 21" />
                  <polyline points="7 3 7 8 15 8" />
                </svg>
                <span>Lưu thông tin</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 2. SECTION 01: THÔNG TIN NGƯỜI ĐẠI DIỆN & ĐỊA CHỈ TỰ ĐỘNG */}
      <form className="village-section-card" onSubmit={handleSaveProfile}>
        <div className="section-title-wrap">
          <div className="section-step-number">01</div>
          <div>
            <h3 className="section-heading">Thông tin người đại diện</h3>
            <p className="section-desc">
              Cập nhật ảnh đại diện, thông tin liên hệ và địa chỉ hành chính của tài khoản quản lý làng nghề
            </p>
          </div>
        </div>

        {/* Avatar Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 18,
            flexWrap: 'wrap',
            padding: '16px 18px',
            borderRadius: 14,
            background: '#FAF8F4',
            border: '1px solid rgba(0, 39, 32, 0.08)',
            marginBottom: 22,
          }}
        >
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #002720 0%, #14453B 100%)',
              color: '#F7D8B5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              fontSize: 26,
              fontWeight: 700,
              flexShrink: 0,
              border: '2px solid rgba(152, 70, 40, 0.35)',
            }}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={fullName}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              avatarChar
            )}
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#002720' }}>
              Ảnh đại diện quản lý
            </div>
            <p style={{ margin: '3px 0 0', fontSize: 13, color: '#5F6B67' }}>
              Hỗ trợ định dạng JPG, PNG, WEBP (tối đa 5MB). Ảnh hiển thị trên thanh tiêu đề Cổng Làng nghề.
            </p>
          </div>
          <div>
            <button
              type="button"
              className="btn-cancel-luxury"
              disabled={isUploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
            >
              {isUploadingAvatar ? 'Đang tải ảnh...' : 'Đổi ảnh đại diện'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarSelected}
              style={{ display: 'none' }}
            />
          </div>
        </div>

        <div className="form-fields-grid">
          <div className="form-group-luxury">
            <label className="field-label">Email đăng nhập</label>
            <input
              type="email"
              className="field-input-luxury"
              value={profile?.email || ''}
              disabled
              style={{ background: '#F5F2EC', color: '#6B726E', cursor: 'not-allowed' }}
            />
            <span className="field-hint">
              Email đăng nhập được cố định. Nếu cần đổi email, hãy gửi yêu cầu ở mục 03 bên dưới.
            </span>
          </div>

          <div className="form-group-luxury">
            <label className="field-label">
              Họ và tên người quản lý <span className="req-star">*</span>
            </label>
            <input
              type="text"
              className="field-input-luxury"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ví dụ: Nguyễn Văn A"
            />
          </div>

          <div className="form-group-luxury">
            <label className="field-label">Số điện thoại liên hệ</label>
            <input
              type="tel"
              className="field-input-luxury"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="09xx xxx xxx"
            />
            <span className="field-hint">
              Dùng để quản trị viên LocalCraft liên hệ nhanh khi xác minh đơn hàng hoặc sự cố vận hành.
            </span>
          </div>

          <div className="form-group-luxury">
            <label className="field-label">Vai trò tài khoản</label>
            <input
              type="text"
              className="field-input-luxury"
              value="Quản lý Làng nghề (CRAFT_VILLAGE)"
              disabled
              style={{ background: '#F5F2EC', color: '#002720', fontWeight: 600 }}
            />
          </div>

          {/* Vietnam Auto-Select Address (34 Provinces -> Wards -> Detail) */}
          <div className="form-group-luxury full-width">
            <VnAddressFields
              idPrefix="village-account-addr"
              province={addrProvince}
              ward={addrWard}
              detail={addrDetail}
              onProvinceChange={(val) => {
                userTouchedAddressRef.current = true;
                setAddrProvince(val);
              }}
              onWardChange={(val) => {
                userTouchedAddressRef.current = true;
                setAddrWard(val);
              }}
              onDetailChange={(val) => {
                userTouchedAddressRef.current = true;
                setAddrDetail(val);
              }}
              detailLabel="Địa chỉ chi tiết (Số nhà, tên đường, thôn/xóm)"
              detailPlaceholder="Ví dụ: Xóm 1, thôn Bát Tràng..."
            />
          </div>
        </div>
      </form>

      {/* 3. SECTION 02: BẢO MẬT & ĐỔI MẬT KHẨU */}
      <form className="village-section-card" onSubmit={handleChangePassword}>
        <div className="section-title-wrap">
          <div className="section-step-number">02</div>
          <div>
            <h3 className="section-heading">Bảo mật & Đổi mật khẩu</h3>
            <p className="section-desc">
              Cập nhật mật khẩu định kỳ (tối thiểu 8 ký tự) để bảo vệ tài khoản vận hành làng nghề
            </p>
          </div>
        </div>

        {pwError && (
          <div
            style={{
              marginBottom: 16,
              padding: '12px 14px',
              borderRadius: 12,
              background: '#FEF2F2',
              border: '1px solid #FECACA',
              color: '#991B1B',
              fontSize: 13.5,
              fontWeight: 500,
            }}
          >
            {pwError}
          </div>
        )}

        <div className="form-fields-grid">
          <div className="form-group-luxury full-width">
            <label className="field-label">
              Mật khẩu hiện tại <span className="req-star">*</span>
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              className="field-input-luxury"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Nhập mật khẩu đang sử dụng"
            />
          </div>

          <div className="form-group-luxury">
            <label className="field-label">
              Mật khẩu mới <span className="req-star">*</span>
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              className="field-input-luxury"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 8 ký tự"
            />
          </div>

          <div className="form-group-luxury">
            <label className="field-label">
              Xác nhận mật khẩu mới <span className="req-star">*</span>
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              className="field-input-luxury"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
            />
          </div>
        </div>

        <div
          style={{
            marginTop: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13,
              color: '#525B58',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <input
              type="checkbox"
              checked={showPasswords}
              onChange={(e) => setShowPasswords(e.target.checked)}
            />
            Hiển thị mật khẩu
          </label>

          <button
            type="submit"
            className="btn-save-luxury"
            disabled={isChangingPassword}
            style={{ background: '#984628' }}
          >
            {isChangingPassword ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
          </button>
        </div>
      </form>

      {/* 4. SECTION 03: HỖ TRỢ ĐỐI TÁC LÀNG NGHỀ */}
      <div className="village-section-card">
        <div className="section-title-wrap">
          <div className="section-step-number">03</div>
          <div>
            <h3 className="section-heading">Yêu cầu hỗ trợ đối tác Làng nghề</h3>
            <p className="section-desc">
              Gửi yêu cầu đổi email đăng nhập, hỗ trợ đối soát thanh toán hoặc báo sự cố vận hành tới Quản trị viên
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateSupport}>
          <div className="form-fields-grid">
            <div className="form-group-luxury">
              <label className="field-label">Danh mục hỗ trợ</label>
              <select
                className="field-input-luxury"
                value={supportCategory}
                onChange={(e) => setSupportCategory(e.target.value as SupportRequestCategory)}
              >
                <option value="ACCOUNT">Tài khoản & Hồ sơ làng nghề</option>
                <option value="EMAIL_CHANGE">Yêu cầu đổi email đăng nhập</option>
                <option value="ORDER_WORKSHOP">Đơn hàng & Workshop</option>
                <option value="PAYMENT_REFUND">Thanh toán & Hoàn tiền</option>
                <option value="OTHER">Vấn đề khác</option>
              </select>
            </div>

            <div className="form-group-luxury">
              <label className="field-label">
                Tiêu đề yêu cầu <span className="req-star">*</span>
              </label>
              <input
                type="text"
                className="field-input-luxury"
                value={supportSubject}
                onChange={(e) => setSupportSubject(e.target.value)}
                placeholder="Mô tả ngắn gọn vấn đề cần hỗ trợ"
              />
            </div>

            {supportCategory === 'EMAIL_CHANGE' && (
              <div className="form-group-luxury full-width">
                <label className="field-label">Email mới đề xuất</label>
                <input
                  type="email"
                  className="field-input-luxury"
                  value={requestedEmail}
                  onChange={(e) => setRequestedEmail(e.target.value)}
                  placeholder="email-moi@example.com"
                />
              </div>
            )}

            <div className="form-group-luxury full-width">
              <label className="field-label">
                Nội dung chi tiết <span className="req-star">*</span>
              </label>
              <textarea
                rows={3}
                className="field-textarea-luxury"
                value={supportDescription}
                onChange={(e) => setSupportDescription(e.target.value)}
                placeholder="Nêu rõ mã đơn hàng / buổi workshop hoặc thông tin cần Quản trị viên hỗ trợ..."
              />
            </div>
          </div>

          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              className="btn-save-luxury"
              disabled={isSubmittingSupport}
            >
              {isSubmittingSupport ? 'Đang gửi...' : 'Gửi yêu cầu hỗ trợ'}
            </button>
          </div>
        </form>

        {supportRequests.length > 0 && (
          <div style={{ marginTop: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#002720', letterSpacing: '0.04em' }}>
              LỊCH SỬ YÊU CẦU HỖ TRỢ ({supportRequests.length})
            </div>
            {supportRequests.map((req) => {
              const badge = SUPPORT_STATUS_STYLE[req.status] || {
                bg: '#F3F4F6',
                color: '#374151',
                dot: '#6B7280',
              };
              return (
                <div
                  key={req.request_id}
                  style={{
                    padding: '14px 16px',
                    borderRadius: 12,
                    border: '1px solid #EAE4D9',
                    background: '#FAF8F4',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong style={{ fontSize: 14, color: '#002720' }}>
                      [{req.ticket_code}] {req.subject}
                    </strong>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 11.5,
                        fontWeight: 700,
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: badge.bg,
                        color: badge.color,
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: badge.dot,
                        }}
                      />
                      {req.status_label || req.status}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: 13, color: '#525B58', lineHeight: 1.5 }}>
                    {req.description}
                  </p>
                  {req.admin_note && (
                    <div
                      style={{
                        marginTop: 4,
                        padding: '10px 12px',
                        borderRadius: 10,
                        background: '#FFFFFF',
                        border: '1px solid #DFECE5',
                        fontSize: 12.5,
                        color: '#002720',
                      }}
                    >
                      <strong>Phản hồi từ Quản trị viên:</strong> {req.admin_note}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default VillageAccountTab;
