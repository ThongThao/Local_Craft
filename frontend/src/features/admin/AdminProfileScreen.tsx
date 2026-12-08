import React, { useEffect, useRef, useState } from 'react';
import VnAddressFields from '@/components/ui/VnAddressSelector';
import {
  fetchVnProvinces,
  fetchVnWards,
  formatVnFullAddress,
  parseVnAddressString,
} from '@/services/api/vnAddress';
import { UserProfile, authApi, uploadApi } from '@/services/api';

interface AdminProfileScreenProps {
  onProfileUpdated: (user: {
    email: string;
    fullName: string;
    avatarUrl?: string;
    roles: string[];
  }) => void;
  onBackToDashboard: () => void;
  onShowToast: (msg: string) => void;
}

const formatDateTimeVN = (iso?: string | null): string => {
  if (!iso) return 'Chưa có dữ liệu';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Chưa có dữ liệu';
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

const formatDateOnlyVN = (iso?: string | null): string => {
  if (!iso) return 'Chưa rõ';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Chưa rõ';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export const AdminProfileScreen: React.FC<AdminProfileScreenProps> = ({
  onProfileUpdated,
  onBackToDashboard,
  onShowToast,
}) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Editable personal info state
  const [fullName, setFullName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [gender, setGender] = useState<'MALE' | 'FEMALE' | 'OTHER'>('OTHER');
  const [birthDate, setBirthDate] = useState<string>('');
  const [province, setProvince] = useState<string>('');
  const [ward, setWard] = useState<string>('');
  const [street, setStreet] = useState<string>('');
  const [avatarUrl, setAvatarUrl] = useState<string>('');
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);
  const [isSavingInfo, setIsSavingInfo] = useState<boolean>(false);
  const [infoError, setInfoError] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPwd, setShowPwd] = useState<boolean>(false);
  const [isSavingPwd, setIsSavingPwd] = useState<boolean>(false);
  const [pwdError, setPwdError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hydrateFormFromProfile = async (user: UserProfile) => {
    setFullName(user.full_name || '');
    setPhone(user.phone || '');
    setGender((user.gender as 'MALE' | 'FEMALE' | 'OTHER') || 'OTHER');
    setBirthDate(user.birth_date || '');
    setAvatarUrl(user.avatar_url || '');

    if (user.address) {
      try {
        const [provs, wards] = await Promise.all([fetchVnProvinces(), fetchVnWards()]);
        const parsed = parseVnAddressString(user.address, provs, wards);
        setProvince(parsed.province);
        setWard(parsed.ward);
        setStreet(parsed.detail);
      } catch {
        setProvince('');
        setWard('');
        setStreet(user.address);
      }
    } else {
      setProvince('');
      setWard('');
      setStreet('');
    }
  };

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    authApi
      .getMe()
      .then(async (res) => {
        if (!active) return;
        if (res.success && res.data) {
          setProfile(res.data);
          await hydrateFormFromProfile(res.data);
        }
      })
      .catch(() => {
        if (active) setInfoError('Không thể tải thông tin hồ sơ quản trị viên.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
      onShowToast('Vui lòng chọn tệp ảnh hợp lệ (JPG, PNG, WEBP dưới 10MB).');
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const uploadRes = await uploadApi.uploadImage(file, 'localcraft/avatars');
      const uploadedUrl = uploadRes.data?.secure_url || uploadRes.data?.url;
      if (!uploadRes.success || !uploadedUrl) {
        onShowToast('Không thể tải ảnh đại diện lên. Vui lòng thử lại.');
        return;
      }
      const updateRes = await authApi.updateMe({ avatar_url: uploadedUrl });
      if (updateRes.success && updateRes.data) {
        setProfile(updateRes.data);
        setAvatarUrl(updateRes.data.avatar_url || uploadedUrl);
        onProfileUpdated({
          email: updateRes.data.email,
          fullName: updateRes.data.full_name,
          avatarUrl: updateRes.data.avatar_url || undefined,
          roles: updateRes.data.roles || ['ADMIN'],
        });
        onShowToast('Đã cập nhật ảnh đại diện quản trị viên!');
      } else {
        onShowToast(updateRes.message || 'Không thể lưu ảnh đại diện.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Lỗi khi tải ảnh đại diện.');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleSavePersonalInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setInfoError(null);
    if (!fullName.trim()) {
      setInfoError('Họ và tên không được để trống.');
      return;
    }

    const formattedAddress = formatVnFullAddress({ detail: street, ward, province });
    setIsSavingInfo(true);
    try {
      const res = await authApi.updateMe({
        full_name: fullName.trim(),
        phone: phone.trim() || null,
        gender,
        birth_date: birthDate || null,
        address: formattedAddress || null,
      });
      if (res.success && res.data) {
        setProfile(res.data);
        onProfileUpdated({
          email: res.data.email,
          fullName: res.data.full_name,
          avatarUrl: res.data.avatar_url || undefined,
          roles: res.data.roles || ['ADMIN'],
        });
        onShowToast('Đã lưu thông tin hồ sơ quản trị viên!');
      } else {
        setInfoError(res.message || 'Không thể cập nhật thông tin.');
      }
    } catch (err: any) {
      setInfoError(err?.message || 'Không thể cập nhật thông tin lúc này.');
    } finally {
      setIsSavingInfo(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPwdError('Vui lòng nhập đầy đủ các trường mật khẩu.');
      return;
    }
    if (newPassword.length < 8) {
      setPwdError('Mật khẩu mới cần tối thiểu 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Mật khẩu xác nhận không khớp với mật khẩu mới.');
      return;
    }
    if (newPassword === currentPassword) {
      setPwdError('Mật khẩu mới không được trùng với mật khẩu hiện tại.');
      return;
    }

    setIsSavingPwd(true);
    try {
      const res = await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      if (res.success) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        if (res.data?.password_changed_at) {
          setProfile((prev) =>
            prev ? { ...prev, password_changed_at: res.data?.password_changed_at } : prev
          );
        }
        onShowToast('Đã đổi mật khẩu quản trị thành công!');
      } else {
        setPwdError(res.message || 'Mật khẩu hiện tại không đúng hoặc không thể đổi.');
      }
    } catch (err: any) {
      setPwdError(err?.message || 'Không thể đổi mật khẩu lúc này.');
    } finally {
      setIsSavingPwd(false);
    }
  };

  const pwdStrength = (() => {
    if (!newPassword) return { level: 0, label: '', tone: '' };
    let score = 0;
    if (newPassword.length >= 8) score += 1;
    if (/[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword)) score += 1;
    if (/\d/.test(newPassword) || /[^A-Za-z0-9]/.test(newPassword)) score += 1;
    if (score <= 1) return { level: 1, label: 'Mật khẩu yếu', tone: 'weak' };
    if (score === 2) return { level: 2, label: 'Độ bảo mật trung bình', tone: 'medium' };
    return { level: 3, label: 'Mật khẩu mạnh', tone: 'strong' };
  })();

  const initials = (fullName || profile?.email || 'AD')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  if (isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="adm-skeleton-block" style={{ height: 146 }} />
        <div className="adm-prof-grid">
          <div className="adm-skeleton-block" style={{ height: 420 }} />
          <div className="adm-skeleton-block" style={{ height: 420 }} />
        </div>
      </div>
    );
  }

  return (
    <div className="adm-prof-wrap">
      {/* 1. Executive Admin Identity Banner */}
      <section className="adm-prof-banner">
        <div className="adm-prof-banner-top">
          <div className="adm-prof-banner-left">
            <div className="adm-prof-avatar-box">
              <div className="adm-prof-avatar">
                {avatarUrl ? <img src={avatarUrl} alt={fullName} /> : <span>{initials}</span>}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleAvatarUpload}
              />
              <button
                type="button"
                className="adm-prof-avatar-btn"
                disabled={isUploadingAvatar}
                title="Đổi ảnh đại diện"
                aria-label="Đổi ảnh đại diện"
                onClick={() => fileInputRef.current?.click()}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </button>
            </div>

            <div className="adm-prof-identity">
              <div className="adm-prof-badges">
                <span className="adm-prof-role-pill">QUẢN TRỊ VIÊN HỆ THỐNG</span>
                {profile?.email_verified_at && (
                  <span className="adm-badge-pill positive">✓ Email đã xác thực</span>
                )}
              </div>
              <h2 className="adm-prof-name">{fullName || 'Quản trị viên LocalCraft'}</h2>
              <div className="adm-prof-email">{profile?.email || '—'}</div>
            </div>
          </div>

          <button
            type="button"
            className="adm-prof-back-btn"
            onClick={onBackToDashboard}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            <span>Về Dashboard</span>
          </button>
        </div>

        <div className="adm-prof-meta-strip">
          <div className="adm-prof-meta-item">
            <span className="adm-prof-meta-icon forest">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            </span>
            <div>
              <span className="adm-prof-meta-key">Ngày tham gia</span>
              <span className="adm-prof-meta-val">{formatDateOnlyVN(profile?.created_at)}</span>
            </div>
          </div>

          <div className="adm-prof-meta-item">
            <span className="adm-prof-meta-icon sage">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </span>
            <div>
              <span className="adm-prof-meta-key">Đăng nhập gần nhất</span>
              <span className="adm-prof-meta-val">{formatDateTimeVN(profile?.last_login)}</span>
            </div>
          </div>

          <div className="adm-prof-meta-item">
            <span className="adm-prof-meta-icon clay">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </span>
            <div>
              <span className="adm-prof-meta-key">Đổi mật khẩu gần nhất</span>
              <span className="adm-prof-meta-val">
                {profile?.password_changed_at ? formatDateTimeVN(profile.password_changed_at) : 'Chưa đổi'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Symmetrical Two-Column Form Grid */}
      <div className="adm-prof-grid">
        {/* Left: Admin Personal Details */}
        <section className="adm-panel adm-prof-card">
          <div className="adm-panel-header bordered">
            <div className="adm-prof-card-head">
              <span className="adm-prof-card-icon forest">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </span>
              <div>
                <h3 className="adm-panel-title">Thông tin cá nhân Quản trị viên</h3>
                <p className="adm-panel-subtitle">
                  Cập nhật họ tên, liên hệ và địa chỉ hiển thị trong hệ thống
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSavePersonalInfo} className="adm-prof-form">
            <div className="adm-prof-row-2">
              <label className="adm-field">
                <span className="adm-field-label">
                  Họ và tên <span className="adm-req">*</span>
                </span>
                <input
                  type="text"
                  required
                  className="adm-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nhập họ và tên quản trị viên"
                />
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Email tài khoản</span>
                <input
                  type="email"
                  disabled
                  className="adm-input disabled"
                  value={profile?.email || ''}
                />
              </label>
            </div>

            <div className="adm-prof-row-3">
              <label className="adm-field">
                <span className="adm-field-label">Số điện thoại</span>
                <input
                  type="tel"
                  className="adm-input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="VD: 0912345678"
                />
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Giới tính</span>
                <select
                  className="adm-input"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'MALE' | 'FEMALE' | 'OTHER')}
                >
                  <option value="MALE">Nam</option>
                  <option value="FEMALE">Nữ</option>
                  <option value="OTHER">Khác</option>
                </select>
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Ngày sinh</span>
                <input
                  type="date"
                  className="adm-input"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                />
              </label>
            </div>

            <div className="adm-field">
              <span className="adm-field-label">Địa chỉ công tác / liên hệ</span>
              <VnAddressFields
                idPrefix="adm-prof-addr"
                province={province}
                ward={ward}
                detail={street}
                onProvinceChange={(nextProvince) => {
                  setProvince(nextProvince);
                  setWard('');
                }}
                onWardChange={setWard}
                onDetailChange={setStreet}
              />
            </div>

            {infoError && (
              <div className="adm-form-alert" role="alert">
                {infoError}
              </div>
            )}

            <div className="adm-prof-form-footer">
              <button
                type="button"
                className="adm-act-btn outline"
                disabled={isSavingInfo}
                onClick={() => profile && hydrateFormFromProfile(profile)}
              >
                Khôi phục
              </button>
              <button type="submit" className="adm-act-btn primary" disabled={isSavingInfo}>
                {isSavingInfo ? 'Đang lưu...' : 'Lưu thông tin hồ sơ'}
              </button>
            </div>
          </form>
        </section>

        {/* Right: Security & Password */}
        <section className="adm-panel adm-prof-card">
          <div className="adm-panel-header bordered">
            <div className="adm-prof-card-head">
              <span className="adm-prof-card-icon clay">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </span>
              <div>
                <h3 className="adm-panel-title">Bảo mật &amp; Đổi mật khẩu</h3>
                <p className="adm-panel-subtitle">
                  Đổi mật khẩu định kỳ để giữ an toàn cho tài khoản quản trị
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="adm-prof-form">
            <label className="adm-field">
              <span className="adm-field-label">
                Mật khẩu hiện tại <span className="adm-req">*</span>
              </span>
              <input
                type={showPwd ? 'text' : 'password'}
                className="adm-input"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Nhập mật khẩu hiện tại"
                autoComplete="current-password"
              />
            </label>

            <label className="adm-field">
              <span className="adm-field-label">
                Mật khẩu mới <span className="adm-req">*</span>
              </span>
              <input
                type={showPwd ? 'text' : 'password'}
                className="adm-input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Tối thiểu 8 ký tự (nên gồm chữ hoa, số)"
                autoComplete="new-password"
              />
              {newPassword && (
                <div className="adm-pwd-strength">
                  <div className="adm-pwd-bars">
                    {[1, 2, 3].map((step) => (
                      <span
                        key={step}
                        className={`adm-pwd-bar ${
                          step <= pwdStrength.level ? pwdStrength.tone : ''
                        }`}
                      />
                    ))}
                  </div>
                  <span className={`adm-pwd-label ${pwdStrength.tone}`}>{pwdStrength.label}</span>
                </div>
              )}
            </label>

            <label className="adm-field">
              <span className="adm-field-label">
                Xác nhận mật khẩu mới <span className="adm-req">*</span>
              </span>
              <input
                type={showPwd ? 'text' : 'password'}
                className="adm-input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Nhập lại mật khẩu mới"
                autoComplete="new-password"
              />
            </label>

            <label className="adm-checkbox-row">
              <input
                type="checkbox"
                checked={showPwd}
                onChange={(e) => setShowPwd(e.target.checked)}
              />
              <span>Hiển thị mật khẩu</span>
            </label>

            <div className="adm-pwd-tip">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
              <span>
                Mật khẩu an toàn nên có từ 8 ký tự trở lên, kết hợp chữ hoa, chữ thường và chữ số.
              </span>
            </div>

            {pwdError && (
              <div className="adm-form-alert" role="alert">
                {pwdError}
              </div>
            )}

            <div className="adm-prof-form-footer">
              <button type="submit" className="adm-act-btn clay" disabled={isSavingPwd}>
                {isSavingPwd ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};

export default AdminProfileScreen;
