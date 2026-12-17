import React, { useCallback, useEffect, useState } from 'react';
import {
  AdminDashboardDto,
  AdminDashboardRange,
  adminApi,
  authApi,
  getAccessToken,
} from '@/services/api';
import AdminHeader from './AdminHeader';
import AdminSidebar from './AdminSidebar';
import AdminDashboardScreen from './AdminDashboardScreen';
import AdminProfileScreen from './AdminProfileScreen';
import AdminAccountsScreen from './AdminAccountsScreen';
import AdminSupportScreen from './AdminSupportScreen';
import AdminVillagesScreen from './AdminVillagesScreen';
import AdminProductsScreen from './AdminProductsScreen';
import AdminWorkshopsScreen from './AdminWorkshopsScreen';
import AdminTransactionsScreen from './AdminTransactionsScreen';
import AdminSettlementsScreen from './AdminSettlementsScreen';
import AdminReportsScreen from './AdminReportsScreen';
import AdminKnowledgeBaseScreen from './AdminKnowledgeBaseScreen';
import pavilionEmblem from '@/assets/Logo/LocalCraft Pavilion Emblem.png';
import { AdminSectionKey } from './types';

export interface AdminPageProps {
  initialSection?: AdminSectionKey;
  currentUser?: {
    email: string;
    fullName?: string;
    avatarUrl?: string;
    roles?: string[];
  } | null;
  onProfileUpdated?: (user: {
    email: string;
    fullName?: string;
    avatarUrl?: string;
    roles?: string[];
  }) => void;
  onBackToHome: () => void;
  onOpenNotifications: () => void;
  onNavigateToLogin: () => void;
  onLogout: () => void;
}

const VALID_ADMIN_SECTIONS: AdminSectionKey[] = [
  'dashboard',
  'accounts',
  'support',
  'villages',
  'products',
  'workshops',
  'transactions',
  'settlements',
  'reports',
  'settings',
  'profile',
];

const resolveInitialAdminSection = (fallback: AdminSectionKey): AdminSectionKey => {
  if (fallback === 'profile') return 'profile';
  const params = new URLSearchParams(window.location.search);
  const q = params.get('section') as AdminSectionKey | null;
  if (q && VALID_ADMIN_SECTIONS.includes(q)) return q;
  return VALID_ADMIN_SECTIONS.includes(fallback) ? fallback : 'dashboard';
};

export const AdminPage: React.FC<AdminPageProps> = ({
  initialSection = 'dashboard',
  currentUser,
  onProfileUpdated,
  onBackToHome,
  onOpenNotifications,
  onNavigateToLogin,
  onLogout,
}) => {
  const [activeSection, setActiveSection] = useState<AdminSectionKey>(() =>
    resolveInitialAdminSection(initialSection)
  );
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  useEffect(() => {
    if (initialSection === 'profile') {
      setActiveSection('profile');
    }
  }, [initialSection]);

  const handleSelectSection = useCallback((section: AdminSectionKey) => {
    setActiveSection(section);
    const desiredUrl =
      section === 'profile'
        ? '/admin/profile'
        : section === 'dashboard'
        ? '/admin'
        : `/admin?section=${encodeURIComponent(section)}`;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== desiredUrl) {
      window.history.replaceState({ view: 'admin', section }, '', desiredUrl);
    }
  }, []);
  const [activeRange, setActiveRange] = useState<AdminDashboardRange>('30d');
  const [dashboardData, setDashboardData] = useState<AdminDashboardDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [focusedSupportRequestId, setFocusedSupportRequestId] = useState<number | null>(null);

  // Resolve verified admin identity & role directly from backend if currentUser hasn't hydrated yet
  const [checkingRole, setCheckingRole] = useState<boolean>(() => !currentUser?.roles);
  const [resolvedUser, setResolvedUser] = useState<{
    email: string;
    fullName: string;
    avatarUrl?: string | null;
    roles: string[];
  }>({
    email: currentUser?.email || '',
    fullName: currentUser?.fullName || currentUser?.email || 'Quản trị viên',
    avatarUrl: currentUser?.avatarUrl || null,
    roles: currentUser?.roles || [],
  });

  useEffect(() => {
    if (currentUser) {
      setResolvedUser({
        email: currentUser.email || '',
        fullName: currentUser.fullName || currentUser.email || 'Quản trị viên',
        avatarUrl: currentUser.avatarUrl || null,
        roles: currentUser.roles || [],
      });
      if (currentUser.roles) {
        setCheckingRole(false);
      }
    }
  }, [currentUser]);

  useEffect(() => {
    if (!getAccessToken()) {
      setCheckingRole(false);
      return;
    }
    if (currentUser?.roles && currentUser.roles.length > 0) {
      setCheckingRole(false);
      return;
    }
    let active = true;
    authApi
      .getMe()
      .then((res) => {
        if (active && res.success && res.data) {
          setResolvedUser({
            email: res.data.email || '',
            fullName: res.data.full_name || res.data.email || 'Quản trị viên',
            avatarUrl: res.data.avatar_url || null,
            roles: res.data.roles || [],
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setCheckingRole(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser]);

  const isAdmin = resolvedUser.roles.includes('ADMIN');

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  const fetchDashboard = useCallback(
    async (rangeToLoad: AdminDashboardRange) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const res = await adminApi.getDashboard(rangeToLoad);
        if (res.success && res.data) {
          setDashboardData(res.data);
        } else {
          setLoadError(res.message || 'Không thể tải dữ liệu bảng điều khiển Admin.');
        }
      } catch (err: any) {
        setLoadError(err?.message || 'Không thể kết nối tới máy chủ quản trị.');
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!checkingRole && isAdmin) {
      fetchDashboard(activeRange);
    }
  }, [checkingRole, isAdmin, activeRange, fetchDashboard]);

  if (checkingRole) {
    return (
      <div className="adm-guard-page">
        <div className="adm-guard-card">
          <div className="adm-guard-logo-wrap">
            <img src={pavilionEmblem} alt="LocalCraft" className="adm-guard-logo-img" />
          </div>
          <h2>Đang xác thực quyền Quản trị viên...</h2>
          <p>Vui lòng chờ trong giây lát để hệ thống kiểm tra phiên đăng nhập của bạn.</p>
        </div>
      </div>
    );
  }

  if (!getAccessToken() || !isAdmin) {
    return (
      <div className="adm-guard-page">
        <div className="adm-guard-card">
          <div className="adm-guard-logo-wrap">
            <img src={pavilionEmblem} alt="LocalCraft" className="adm-guard-logo-img" />
          </div>
          <h2>Khu vực dành riêng cho Quản trị viên</h2>
          <p>
            Tài khoản hiện tại không có quyền <strong>ADMIN</strong> để truy cập trang quản trị hệ thống LocalCraft.
          </p>
          <div className="adm-guard-actions">
            <button type="button" className="adm-act-btn primary" onClick={onBackToHome}>
              Về trang chủ LocalCraft
            </button>
            {!getAccessToken() && (
              <button type="button" className="adm-act-btn outline" onClick={onNavigateToLogin}>
                Đăng nhập tài khoản Admin
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="adm-shell">
      <AdminSidebar
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
        badges={dashboardData?.sidebar_badges}
        adminName={resolvedUser.fullName}
        adminAvatar={resolvedUser.avatarUrl}
        isOpenMobile={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onBackToHome={onBackToHome}
        onLogout={onLogout}
      />

      <div className="adm-main-col">
        <AdminHeader
          activeSection={activeSection}
          onSelectSection={handleSelectSection}
          adminName={resolvedUser.fullName}
          adminAvatar={resolvedUser.avatarUrl}
          isRefreshing={isLoading}
          onRefresh={() => {
            fetchDashboard(activeRange);
            setRefreshNonce((n) => n + 1);
          }}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onOpenProfile={() => handleSelectSection('profile')}
          onOpenNotificationsPage={onOpenNotifications}
          onBackToHome={onBackToHome}
          onLogout={onLogout}
        />

        <main className="adm-content">
          {activeSection === 'dashboard' ? (
            <AdminDashboardScreen
              adminName={resolvedUser.fullName}
              data={dashboardData}
              isLoading={isLoading}
              error={loadError}
              activeRange={activeRange}
              onRangeChange={(nextRange) => setActiveRange(nextRange)}
              onRetry={() => fetchDashboard(activeRange)}
              onNavigateSection={handleSelectSection}
            />
          ) : activeSection === 'accounts' ? (
            <AdminAccountsScreen
              key={`acc-${refreshNonce}`}
              currentAdminEmail={resolvedUser.email}
              onDataChanged={() => fetchDashboard(activeRange)}
              onShowToast={showToast}
              onOpenSupportRequest={(requestId) => {
                setFocusedSupportRequestId(requestId);
                handleSelectSection('support');
              }}
            />
          ) : activeSection === 'support' ? (
            <AdminSupportScreen
              key={`sup-${refreshNonce}`}
              initialFocusRequestId={focusedSupportRequestId}
              onFocusHandled={() => setFocusedSupportRequestId(null)}
              onDataChanged={() => fetchDashboard(activeRange)}
              onShowToast={showToast}
            />
          ) : activeSection === 'villages' ? (
            <AdminVillagesScreen
              key={`vlg-${refreshNonce}`}
              onDataChanged={() => fetchDashboard(activeRange)}
              onShowToast={showToast}
            />
          ) : activeSection === 'products' ? (
            <AdminProductsScreen
              key={`prd-${refreshNonce}`}
              onDataChanged={() => fetchDashboard(activeRange)}
              onShowToast={showToast}
            />
          ) : activeSection === 'workshops' ? (
            <AdminWorkshopsScreen
              key={`ws-${refreshNonce}`}
              onDataChanged={() => fetchDashboard(activeRange)}
              onShowToast={showToast}
            />
          ) : activeSection === 'transactions' ? (
            <AdminTransactionsScreen
              key={`tx-${refreshNonce}`}
              onDataChanged={() => fetchDashboard(activeRange)}
              onShowToast={showToast}
            />
          ) : activeSection === 'settlements' ? (
            <AdminSettlementsScreen
              key={`stl-${refreshNonce}`}
              onDataChanged={() => fetchDashboard(activeRange)}
              onShowToast={showToast}
            />
          ) : activeSection === 'reports' ? (
            <AdminReportsScreen key={`rep-${refreshNonce}`} onShowToast={showToast} />
          ) : activeSection === 'settings' ? (
            <AdminKnowledgeBaseScreen key={`kb-${refreshNonce}`} onShowToast={showToast} />
          ) : (
            <AdminProfileScreen
              key={`prof-${refreshNonce}`}
              onProfileUpdated={(updated) => {
                setResolvedUser({
                  email: updated.email,
                  fullName: updated.fullName,
                  avatarUrl: updated.avatarUrl || null,
                  roles: updated.roles,
                });
                onProfileUpdated?.(updated);
              }}
              onBackToDashboard={() => handleSelectSection('dashboard')}
              onShowToast={showToast}
            />
          )}
        </main>
      </div>

      {toastMsg && (
        <div className="adm-toast" role="status">
          {toastMsg}
        </div>
      )}
    </div>
  );
};

export default AdminPage;
