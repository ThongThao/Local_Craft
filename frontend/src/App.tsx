import React, { useState, useEffect, useCallback } from 'react';
import LandingPage from '@/features/landing';
import ExplorePage, { ExploreSectionTarget } from '@/features/explore';
import VillagesPage, { VillageDetailPage } from '@/features/villages';
import ProductsPage, { ProductDetailPage } from '@/features/products';
import WorkshopsPage, {
  WorkshopDetailPage,
  WorkshopBookingPage,
  BookingDetailPage,
  WorkshopBookingPrefill,
} from '@/features/workshops';
import { VnpayReturnPage } from '@/features/payments';
import { CartPage, CheckoutPage } from '@/features/cart';
import {
  LoginPage,
  RegisterPage,
  ForgotPasswordPage,
  ResetPasswordPage,
} from '@/features/auth';
import ProfilePage, { ProfileTab } from '@/features/profile';
import NotificationsPage from '@/features/notifications';
import { OrderDetailPage } from '@/features/orders';
import AdminPage, { AdminSectionKey } from '@/features/admin';
import ArtisanDashboardPage, { DashboardTabKey } from '@/features/artisans';
import {
  TouristOnboardingPage,
  VillageOnboardingPage,
  isOnboardingMarkedDone,
  markOnboardingDone,
} from '@/features/onboarding';
import { authApi, getAccessToken, recommendationsApi, UserPreferencesDto } from '@/services/api';

const hasConfiguredPreferences = (pref?: UserPreferencesDto | null): boolean => {
  if (!pref) return false;
  return Boolean(
    (Array.isArray(pref.preferred_categories) && pref.preferred_categories.length > 0) ||
      (Array.isArray(pref.preferred_activities) && pref.preferred_activities.length > 0) ||
      (Array.isArray(pref.preferred_provinces) && pref.preferred_provinces.length > 0) ||
      (pref.min_budget !== null && pref.min_budget !== undefined && String(pref.min_budget).trim() !== '') ||
      (pref.max_budget !== null && pref.max_budget !== undefined && String(pref.max_budget).trim() !== '')
  );
};

type AppView =
  | 'landing'
  | 'explore'
  | 'villages'
  | 'village-detail'
  | 'products'
  | 'product-detail'
  | 'workshops'
  | 'workshop-detail'
  | 'workshop-booking'
  | 'booking-detail'
  | 'order-detail'
  | 'cart'
  | 'checkout'
  | 'vnpay-return'
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'reset-password'
  | 'profile'
  | 'notifications'
  | 'onboarding'
  | 'village-onboarding'
  | 'artisan-dashboard'
  | 'admin'
  | 'not-found';

const parseVillageSlugFromPath = (pathname: string): string | null => {
  const match = pathname.match(/^\/villages\/([^/?#]+)\/?$/i);
  return match ? decodeURIComponent(match[1]) : null;
};

const parseProductSlugFromPath = (pathname: string): string | null => {
  const match = pathname.match(/^\/products\/([^/?#]+)\/?$/i);
  return match ? decodeURIComponent(match[1]) : null;
};

const parseWorkshopBookingSlugFromPath = (pathname: string): string | null => {
  const match = pathname.match(/^\/workshops\/([^/?#]+)\/book\/?$/i);
  return match ? decodeURIComponent(match[1]) : null;
};

const parseWorkshopSlugFromPath = (pathname: string): string | null => {
  const match = pathname.match(/^\/workshops\/([^/?#]+)\/?$/i);
  return match ? decodeURIComponent(match[1]) : null;
};

const parseBookingIdFromPath = (pathname: string): number | null => {
  const match = pathname.match(/^\/bookings\/(\d+)\/?$/i);
  return match ? Number(match[1]) : null;
};

const parseOrderIdFromPath = (pathname: string): number | null => {
  const match = pathname.match(/^\/orders\/(\d+)\/?$/i);
  return match ? Number(match[1]) : null;
};

const resolveInitialView = (): AppView => {
  const path = window.location.pathname.toLowerCase();
  if (path.startsWith('/payment/vnpay-return')) return 'vnpay-return';
  if (parseBookingIdFromPath(window.location.pathname) !== null) return 'booking-detail';
  if (parseOrderIdFromPath(window.location.pathname) !== null) return 'order-detail';
  if (parseVillageSlugFromPath(window.location.pathname)) return 'village-detail';
  if (parseProductSlugFromPath(window.location.pathname)) return 'product-detail';
  if (parseWorkshopBookingSlugFromPath(window.location.pathname)) return 'workshop-booking';
  if (parseWorkshopSlugFromPath(window.location.pathname)) return 'workshop-detail';
  if (path.startsWith('/villages')) return 'villages';
  if (path.startsWith('/products')) return 'products';
  if (path.startsWith('/workshops')) return 'workshops';
  if (path.startsWith('/explore')) return 'explore';
  if (path.startsWith('/checkout')) return 'checkout';
  if (path.startsWith('/cart')) return 'cart';
  if (path.startsWith('/profile')) return 'profile';
  if (path.startsWith('/notifications')) return 'notifications';
  if (path.startsWith('/village-onboarding')) return 'village-onboarding';
  if (path.startsWith('/artisan-dashboard')) return 'artisan-dashboard';
  if (path.startsWith('/onboarding')) return 'onboarding';
  if (path.startsWith('/admin')) return 'admin';
  if (path.startsWith('/login')) return 'login';
  if (path.startsWith('/register')) return 'register';
  if (path.startsWith('/forgot-password')) return 'forgot-password';
  if (path.startsWith('/reset-password')) return 'reset-password';
  if (path === '/' || path === '') return 'landing';
  return 'not-found';
};

export interface StoredAuthUser {
  email: string;
  fullName?: string;
  role_id?: number;
  roles?: string[];
}

export const AUTH_USER_STORAGE_KEY = 'localcraft_user_auth';

export const getStoredAuthUser = (): StoredAuthUser | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(AUTH_USER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const setStoredAuthUser = (user: StoredAuthUser | null): void => {
  if (typeof window === 'undefined') return;
  try {
    if (user) {
      localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(AUTH_USER_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
};

export const App: React.FC = () => {
  const [currentView, setCurrentView] = useState<AppView>(resolveInitialView);
  const [activeVillageSlug, setActiveVillageSlug] = useState<string | number>(
    () => parseVillageSlugFromPath(window.location.pathname) || 'thuy-xuan'
  );
  const [activeProductSlug, setActiveProductSlug] = useState<string | number>(
    () => parseProductSlugFromPath(window.location.pathname) || 'binh-gom-men-ngoc-thang-long'
  );
  const [activeWorkshopSlug, setActiveWorkshopSlug] = useState<string | number>(
    () =>
      parseWorkshopBookingSlugFromPath(window.location.pathname) ||
      parseWorkshopSlugFromPath(window.location.pathname) ||
      'vuot-gom-nung-men-hoa-bien'
  );
  const [workshopBookingPrefill, setWorkshopBookingPrefill] =
    useState<WorkshopBookingPrefill | null>(null);
  const [activeBookingId, setActiveBookingId] = useState<number>(
    () => parseBookingIdFromPath(window.location.pathname) || 0
  );
  const [activeOrderId, setActiveOrderId] = useState<number>(
    () => parseOrderIdFromPath(window.location.pathname) || 0
  );
  const [checkoutCartItemIds, setCheckoutCartItemIds] = useState<number[] | null>(() => {
    try {
      const raw = sessionStorage.getItem('lc_checkout_item_ids');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'number') : null;
    } catch {
      return null;
    }
  });
  const [exploreSection, setExploreSection] = useState<ExploreSectionTarget>('explore');
  const [exploreSearch, setExploreSearch] = useState<string>('');
  const [villagesSearch, setVillagesSearch] = useState<string>('');
  const [villagesVisitKey, setVillagesVisitKey] = useState<number>(0);
  const [exploreVillageId, setExploreVillageId] = useState<number | null>(null);
  const [exploreStoryId, setExploreStoryId] = useState<number | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const raw = sp.get('story');
      return raw && /^\d+$/.test(raw) ? Number(raw) : null;
    } catch {
      return null;
    }
  });
  const [exploreVisitKey, setExploreVisitKey] = useState<number>(0);

  const [productsSearch, setProductsSearch] = useState<string>('');
  const [productsVillageId, setProductsVillageId] = useState<number | null>(null);
  const [productsVisitKey, setProductsVisitKey] = useState<number>(0);

  const [workshopsSearch, setWorkshopsSearch] = useState<string>('');
  const [workshopsVillageId, setWorkshopsVillageId] = useState<number | null>(null);
  const [workshopsVisitKey, setWorkshopsVisitKey] = useState<number>(0);
  const [profileInitialTab, setProfileInitialTab] = useState<ProfileTab>('profile');
  const [artisanInitialTab, setArtisanInitialTab] = useState<DashboardTabKey>('overview');
  const [villageOnboardingViewMode, setVillageOnboardingViewMode] = useState<'village' | 'account'>('village');
  const [adminInitialSection, setAdminInitialSection] = useState<AdminSectionKey>(() =>
    window.location.pathname.toLowerCase().startsWith('/admin/profile') ? 'profile' : 'dashboard'
  );

  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(false);
  const [authHydrated, setAuthHydrated] = useState<boolean>(() => !getAccessToken());
  const [currentUser, setCurrentUser] = useState<{
    email: string;
    fullName?: string;
    avatarUrl?: string;
    roles?: string[];
    managedVillageId?: number | null;
    managedVillageStatus?: string | null;
  } | null>(null);
  const [recoveryEmail, setRecoveryEmail] = useState<string>('');
  const [recoveryOtp, setRecoveryOtp] = useState<string>('');
  const [postOnboardingPath, setPostOnboardingPath] = useState<string | null>(null);

  const navigateView = useCallback((view: AppView, path?: string) => {
    setCurrentView(view);
    const targetPath =
      path ||
      (view === 'villages'
        ? '/villages'
        : view === 'products'
        ? '/products'
        : view === 'workshops'
        ? '/workshops'
        : view === 'explore'
        ? '/explore'
        : view === 'cart'
        ? '/cart'
        : view === 'checkout'
        ? '/checkout'
        : view === 'profile'
        ? '/profile'
        : view === 'notifications'
        ? '/notifications'
        : view === 'village-onboarding'
        ? '/village-onboarding'
        : view === 'artisan-dashboard'
        ? '/artisan-dashboard'
        : view === 'onboarding'
        ? '/onboarding'
        : view === 'admin'
        ? '/admin'
        : view === 'login'
        ? '/login'
        : view === 'register'
        ? '/register'
        : view === 'forgot-password'
        ? '/forgot-password'
        : view === 'reset-password'
        ? '/reset-password'
        : '/');
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ view }, '', targetPath);
    }
  }, []);

  const navigateToLoginWithReturn = useCallback(() => {
    try {
      const currentPath = window.location.pathname + window.location.search;
      const isAuthPath =
        currentPath.startsWith('/login') ||
        currentPath.startsWith('/register') ||
        currentPath.startsWith('/forgot-password') ||
        currentPath.startsWith('/reset-password');
      if (!isAuthPath && currentPath && currentPath !== '/') {
        sessionStorage.setItem('lc_intended_path', currentPath);
      }
    } catch {
      // Ignore storage errors
    }
    navigateView('login', '/login');
  }, [navigateView]);

  const navigateToVillages = useCallback(
    (search = '') => {
      setVillagesSearch(typeof search === 'string' ? search : '');
      setVillagesVisitKey((k) => k + 1);
      navigateView('villages', '/villages');
    },
    [navigateView]
  );

  const navigateToVillageDetail = useCallback(
    (slugOrId: string | number) => {
      setActiveVillageSlug(slugOrId);
      navigateView('village-detail', `/villages/${encodeURIComponent(String(slugOrId))}`);
    },
    [navigateView]
  );

  const navigateToProducts = useCallback(
    (search = '', villageId: number | null = null) => {
      setProductsSearch(search);
      setProductsVillageId(villageId);
      setProductsVisitKey((k) => k + 1);
      navigateView('products', '/products');
    },
    [navigateView]
  );

  const navigateToProductDetail = useCallback(
    (slugOrId: string | number) => {
      setActiveProductSlug(slugOrId);
      navigateView('product-detail', `/products/${encodeURIComponent(String(slugOrId))}`);
    },
    [navigateView]
  );

  const navigateToWorkshops = useCallback(
    (search = '', villageId: number | null = null) => {
      setWorkshopsSearch(search);
      setWorkshopsVillageId(villageId);
      setWorkshopsVisitKey((k) => k + 1);
      navigateView('workshops', '/workshops');
    },
    [navigateView]
  );

  const navigateToWorkshopDetail = useCallback(
    (slugOrId: string | number) => {
      setActiveWorkshopSlug(slugOrId);
      navigateView('workshop-detail', `/workshops/${encodeURIComponent(String(slugOrId))}`);
    },
    [navigateView]
  );

  const navigateToWorkshopBooking = useCallback(
    (slugOrId: string | number, prefill?: WorkshopBookingPrefill) => {
      setActiveWorkshopSlug(slugOrId);
      setWorkshopBookingPrefill(prefill || null);
      navigateView(
        'workshop-booking',
        `/workshops/${encodeURIComponent(String(slugOrId))}/book`
      );
    },
    [navigateView]
  );

  const navigateToBookingDetail = useCallback(
    (bookingId: number) => {
      setActiveBookingId(bookingId);
      navigateView('booking-detail', `/bookings/${bookingId}`);
    },
    [navigateView]
  );

  const navigateToOrderDetail = useCallback(
    (orderId: number) => {
      setActiveOrderId(orderId);
      navigateView('order-detail', `/orders/${orderId}`);
    },
    [navigateView]
  );

  const navigateToCheckout = useCallback(
    (selectedIds?: number[]) => {
      const ids = selectedIds && selectedIds.length > 0 ? selectedIds : null;
      setCheckoutCartItemIds(ids);
      try {
        if (ids) {
          sessionStorage.setItem('lc_checkout_item_ids', JSON.stringify(ids));
        } else {
          sessionStorage.removeItem('lc_checkout_item_ids');
        }
      } catch {
        // Ignore storage errors
      }
      navigateView('checkout', '/checkout');
    },
    [navigateView]
  );

  const navigateToExplore = useCallback(
    (section: ExploreSectionTarget = 'explore', search = '', villageId?: number) => {
      if (section === 'villages' && !villageId) {
        navigateToVillages(search);
        return;
      }
      if (section === 'products') {
        navigateToProducts(search, villageId ?? null);
        return;
      }
      if (section === 'workshops') {
        navigateToWorkshops(search, villageId ?? null);
        return;
      }
      setExploreSection(section);
      setExploreSearch(search);
      setExploreVillageId(villageId ?? null);
      setExploreStoryId(null);
      setExploreVisitKey((k) => k + 1);
      navigateView('explore', '/explore');
    },
    [navigateView, navigateToVillages, navigateToProducts, navigateToWorkshops]
  );

  const navigateToStory = useCallback(
    (storyId: number) => {
      setExploreSection('stories');
      setExploreSearch('');
      setExploreVillageId(null);
      setExploreStoryId(storyId);
      setExploreVisitKey((k) => k + 1);
      navigateView('explore', `/explore?story=${storyId}`);
    },
    [navigateView]
  );

  const navigateToPathOrExplore = useCallback(
    (intended: string | null) => {
      if (
        intended &&
        intended !== '/' &&
        !intended.startsWith('/login') &&
        !intended.startsWith('/onboarding')
      ) {
        window.history.pushState({}, '', intended);
        const vSlug = parseVillageSlugFromPath(intended);
        if (vSlug) setActiveVillageSlug(vSlug);
        const pSlug = parseProductSlugFromPath(intended);
        if (pSlug) setActiveProductSlug(pSlug);
        const wbSlug = parseWorkshopBookingSlugFromPath(intended);
        if (wbSlug) setActiveWorkshopSlug(wbSlug);
        else {
          const wSlug = parseWorkshopSlugFromPath(intended);
          if (wSlug) setActiveWorkshopSlug(wSlug);
        }
        const bId = parseBookingIdFromPath(intended);
        if (bId) setActiveBookingId(bId);
        const oId = parseOrderIdFromPath(intended);
        if (oId) setActiveOrderId(oId);
        const targetView = resolveInitialView();
        setCurrentView(targetView === 'not-found' ? 'explore' : targetView);
        return;
      }
      navigateView('explore', '/explore');
    },
    [navigateView]
  );

  // Handle browser Back/Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const vSlug = parseVillageSlugFromPath(window.location.pathname);
      if (vSlug) {
        setActiveVillageSlug(vSlug);
      }
      const pSlug = parseProductSlugFromPath(window.location.pathname);
      if (pSlug) {
        setActiveProductSlug(pSlug);
      }
      const wbSlug = parseWorkshopBookingSlugFromPath(window.location.pathname);
      if (wbSlug) {
        setActiveWorkshopSlug(wbSlug);
      } else {
        const wSlug = parseWorkshopSlugFromPath(window.location.pathname);
        if (wSlug) {
          setActiveWorkshopSlug(wSlug);
        }
      }
      const bId = parseBookingIdFromPath(window.location.pathname);
      if (bId) {
        setActiveBookingId(bId);
      }
      const oId = parseOrderIdFromPath(window.location.pathname);
      if (oId) {
        setActiveOrderId(oId);
      }
      if (window.location.pathname.toLowerCase().startsWith('/admin/profile')) {
        setAdminInitialSection('profile');
      } else if (window.location.pathname.toLowerCase().startsWith('/admin')) {
        setAdminInitialSection('dashboard');
      }
      try {
        const sp = new URLSearchParams(window.location.search);
        const rawStory = sp.get('story');
        setExploreStoryId(rawStory && /^\d+$/.test(rawStory) ? Number(rawStory) : null);
      } catch {
        setExploreStoryId(null);
      }
      setCurrentView(resolveInitialView());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Listen for token expiry & global cart navigation events
  useEffect(() => {
    const handleAuthExpired = () => {
      setIsLoggedIn(false);
      setCurrentUser(null);
    };
    const handleNavigateCart = () => {
      navigateView('cart', '/cart');
    };
    const handleNavigateNotifications = () => {
      navigateView('notifications', '/notifications');
    };
    const handleNavigateVillageOnboarding = (ev?: Event) => {
      const custom = ev as CustomEvent<{ viewMode?: 'village' | 'account' } | undefined>;
      setVillageOnboardingViewMode(custom?.detail?.viewMode || 'village');
      navigateView('village-onboarding', '/village-onboarding');
    };
    const handleNavigateArtisanDashboard = (ev?: Event) => {
      const custom = ev as CustomEvent<{ tab?: DashboardTabKey } | DashboardTabKey | undefined>;
      const targetTab: DashboardTabKey =
        typeof custom?.detail === 'string'
          ? custom.detail
          : custom?.detail?.tab || 'overview';
      setArtisanInitialTab(targetTab);
      navigateView(
        'artisan-dashboard',
        targetTab === 'overview' ? '/artisan-dashboard' : `/artisan-dashboard?tab=${targetTab}`
      );
      window.dispatchEvent(new CustomEvent('lc:artisan-set-tab', { detail: { tab: targetTab } }));
    };
    const handleNavigateAdmin = (ev: Event) => {
      const custom = ev as CustomEvent<{ section?: AdminSectionKey } | AdminSectionKey | undefined>;
      const targetSec: AdminSectionKey =
        typeof custom.detail === 'string'
          ? custom.detail
          : custom.detail?.section || 'dashboard';
      setAdminInitialSection(targetSec);
      navigateView('admin', targetSec === 'profile' ? '/admin/profile' : '/admin');
    };
    const handleNavigateBooking = (ev: Event) => {
      const custom = ev as CustomEvent<{ bookingId?: number } | number>;
      const bId =
        typeof custom.detail === 'number'
          ? custom.detail
          : Number(custom.detail?.bookingId || 0);
      if (bId > 0) {
        navigateToBookingDetail(bId);
      } else {
        setProfileInitialTab('workshops');
        navigateView('profile', '/profile');
      }
    };
    const handleNavigateOrder = (ev: Event) => {
      const custom = ev as CustomEvent<{ orderId?: number } | number>;
      const oId =
        typeof custom.detail === 'number'
          ? custom.detail
          : Number(custom.detail?.orderId || 0);
      if (oId > 0) {
        navigateToOrderDetail(oId);
      } else {
        setProfileInitialTab('orders');
        navigateView('profile', '/profile');
      }
    };
    const handleOpenProfileTab = (ev: Event) => {
      const custom = ev as CustomEvent<{ tab?: ProfileTab } | ProfileTab>;
      const targetTab: ProfileTab =
        typeof custom.detail === 'string'
          ? custom.detail
          : custom.detail?.tab || 'profile';
      setProfileInitialTab(targetTab);
      if (window.location.pathname !== '/profile') {
        navigateView('profile', '/profile');
      }
    };
    const handleNavigateCheckout = () => {
      navigateToCheckout();
    };
    const handleNavigateLogin = () => {
      navigateToLoginWithReturn();
    };
    window.addEventListener('lc:auth-expired', handleAuthExpired);
    window.addEventListener('lc:navigate-cart', handleNavigateCart);
    window.addEventListener('lc:navigate-checkout', handleNavigateCheckout);
    window.addEventListener('lc:navigate-login', handleNavigateLogin);
    window.addEventListener('lc:navigate-notifications', handleNavigateNotifications);
    window.addEventListener('lc:navigate-village-onboarding', handleNavigateVillageOnboarding);
    window.addEventListener('lc:navigate-artisan-dashboard', handleNavigateArtisanDashboard);
    window.addEventListener('lc:navigate-admin', handleNavigateAdmin);
    window.addEventListener('lc:navigate-booking', handleNavigateBooking);
    window.addEventListener('lc:navigate-order', handleNavigateOrder);
    window.addEventListener('lc:open-profile-tab', handleOpenProfileTab);
    return () => {
      window.removeEventListener('lc:auth-expired', handleAuthExpired);
      window.removeEventListener('lc:navigate-cart', handleNavigateCart);
      window.removeEventListener('lc:navigate-checkout', handleNavigateCheckout);
      window.removeEventListener('lc:navigate-login', handleNavigateLogin);
      window.removeEventListener('lc:navigate-notifications', handleNavigateNotifications);
      window.removeEventListener('lc:navigate-village-onboarding', handleNavigateVillageOnboarding);
      window.removeEventListener('lc:navigate-artisan-dashboard', handleNavigateArtisanDashboard);
      window.removeEventListener('lc:navigate-admin', handleNavigateAdmin);
      window.removeEventListener('lc:navigate-booking', handleNavigateBooking);
      window.removeEventListener('lc:navigate-order', handleNavigateOrder);
      window.removeEventListener('lc:open-profile-tab', handleOpenProfileTab);
    };
  }, [navigateView, navigateToBookingDetail, navigateToOrderDetail, navigateToCheckout, navigateToLoginWithReturn]);

  // Redirect ADMIN away from Tourist /profile, and redirect CRAFT_VILLAGE away from Tourist /profile & /notifications
  useEffect(() => {
    const roles = currentUser?.roles || [];
    if (currentView === 'profile' && roles.includes('ADMIN')) {
      setAdminInitialSection('profile');
      navigateView('admin', '/admin/profile');
      return;
    }
    if (
      (currentView === 'profile' || currentView === 'notifications') &&
      roles.includes('CRAFT_VILLAGE') &&
      !roles.includes('ADMIN')
    ) {
      const isActiveVillage =
        Boolean(currentUser?.managedVillageId) && currentUser?.managedVillageStatus === 'ACTIVE';
      if (isActiveVillage) {
        const tab: DashboardTabKey = currentView === 'notifications' ? 'notifications' : 'account';
        setArtisanInitialTab(tab);
        navigateView('artisan-dashboard', `/artisan-dashboard?tab=${tab}`);
      } else {
        setVillageOnboardingViewMode(currentView === 'profile' ? 'account' : 'village');
        navigateView('village-onboarding', '/village-onboarding');
      }
    }
  }, [currentView, currentUser, navigateView]);

  // Auth guard for protected views (/profile, /notifications, /onboarding, /bookings/:id, /orders/:id, /checkout)
  useEffect(() => {
    if (
      (currentView === 'profile' ||
        currentView === 'notifications' ||
        currentView === 'onboarding' ||
        currentView === 'village-onboarding' ||
        currentView === 'artisan-dashboard' ||
        currentView === 'admin' ||
        currentView === 'booking-detail' ||
        currentView === 'order-detail' ||
        currentView === 'checkout') &&
      !getAccessToken()
    ) {
      navigateToLoginWithReturn();
    }
  }, [currentView, isLoggedIn, navigateToLoginWithReturn]);

  // Listen for unauthorized events from API client
  useEffect(() => {
    const handleUnauthorized = () => {
      setIsLoggedIn(false);
      setCurrentUser(null);
      navigateView('login', '/login');
    };
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, [navigateView]);

  // Check persistent login on load and route by role
  useEffect(() => {
    const token = getAccessToken();
    if (token) {
      authApi
        .getMe()
        .then((res) => {
          if (res.success && res.data) {
            setIsLoggedIn(true);
            setCurrentUser({
              email: res.data.email,
              fullName: res.data.full_name,
              avatarUrl: res.data.avatar_url || undefined,
              roles: res.data.roles || [],
              managedVillageId: res.data.managed_village_id ?? null,
              managedVillageStatus: res.data.managed_village_status ?? null,
            });
          }
        })
        .catch(() => {
          setIsLoggedIn(false);
          setCurrentUser(null);
          setStoredAuthUser(null);
          if (currentView === 'artisan-dashboard' || currentView === 'profile') {
            navigateView('login', '/login');
          }
        })
        .finally(() => {
          setAuthHydrated(true);
        });
    } else {
      setStoredAuthUser(null);
      setAuthHydrated(true);
      if (currentView === 'artisan-dashboard' || currentView === 'profile') {
        navigateView('login', '/login');
      }
    }
  }, []);

  // Strict Role & Village-Status Guard for /artisan-dashboard and /village-onboarding
  useEffect(() => {
    if (!authHydrated || !getAccessToken() || !currentUser) return;
    const roles = currentUser.roles || [];
    const isAdmin = roles.includes('ADMIN');
    const isCraftVillage = roles.includes('CRAFT_VILLAGE');

    if (currentView === 'artisan-dashboard') {
      if (!isAdmin && !isCraftVillage) {
        navigateView('explore', '/explore');
        return;
      }
      if (
        isCraftVillage &&
        !isAdmin &&
        (!currentUser.managedVillageId || currentUser.managedVillageStatus !== 'ACTIVE')
      ) {
        navigateView('village-onboarding', '/village-onboarding');
      }
      return;
    }

    // /village-onboarding is ONLY for pre-ACTIVE onboarding (uncreated / PENDING / REJECTED / INACTIVE).
    // Once ACTIVE, village editing lives exclusively in /artisan-dashboard?tab=settings.
    if (
      currentView === 'village-onboarding' &&
      isCraftVillage &&
      !isAdmin &&
      Boolean(currentUser.managedVillageId) &&
      currentUser.managedVillageStatus === 'ACTIVE'
    ) {
      setArtisanInitialTab('overview');
      navigateView('artisan-dashboard', '/artisan-dashboard');
    }
  }, [currentView, authHydrated, currentUser, navigateView]);

  const handleLogout = async () => {
    await authApi.logout();
    setIsLoggedIn(false);
    setCurrentUser(null);
    navigateView('login', '/login');
  };

  if (currentView === 'artisan-dashboard') {
    if (!getAccessToken() && !isLoggedIn) {
      return null;
    }
    if (!authHydrated) {
      return null;
    }
    const roles = currentUser?.roles || [];
    const canEnterDashboard =
      roles.includes('ADMIN') ||
      (roles.includes('CRAFT_VILLAGE') &&
        Boolean(currentUser?.managedVillageId) &&
        currentUser?.managedVillageStatus === 'ACTIVE');
    if (!canEnterDashboard) {
      return null;
    }
    return (
      <ArtisanDashboardPage
        initialTab={artisanInitialTab}
        onBackToHome={() => navigateView('landing', '/')}
        onViewPublicVillage={navigateToVillageDetail}
        onProfileUpdated={(u) =>
          setCurrentUser((prev) => (prev ? { ...prev, ...u } : prev))
        }
        onLogout={handleLogout}
      />
    );
  }

  if (currentView === 'admin') {
    if (!getAccessToken() && !isLoggedIn) {
      return null;
    }
    return (
      <AdminPage
        initialSection={adminInitialSection}
        currentUser={currentUser}
        onProfileUpdated={(updated) => setCurrentUser(updated)}
        onBackToHome={() => navigateView('landing', '/')}
        onOpenNotifications={() => navigateView('notifications', '/notifications')}
        onNavigateToLogin={navigateToLoginWithReturn}
        onLogout={handleLogout}
      />
    );
  }

  if (currentView === 'checkout') {
    if (!getAccessToken() && !isLoggedIn) {
      return null;
    }
    return (
      <CheckoutPage
        selectedCartItemIds={checkoutCartItemIds}
        onBackToHome={() => navigateView('landing', '/')}
        onBackToCart={() => navigateView('cart', '/cart')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToProfile={(tab) => {
          setProfileInitialTab(tab || 'orders');
          navigateView('profile', '/profile');
        }}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'cart') {
    return (
      <CartPage
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onSelectVillage={navigateToVillageDetail}
        onSelectProduct={navigateToProductDetail}
        onProceedToCheckout={navigateToCheckout}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToProfile={(tab) => {
          setProfileInitialTab(tab || 'profile');
          navigateView('profile', '/profile');
        }}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'order-detail') {
    if (!getAccessToken() && !isLoggedIn) {
      return null;
    }
    return (
      <OrderDetailPage
        orderId={activeOrderId}
        onBackToHome={() => navigateView('landing', '/')}
        onBackToHistory={() => {
          setProfileInitialTab('orders');
          navigateView('profile', '/profile');
        }}
        onNavigateToProfile={() => {
          setProfileInitialTab('profile');
          navigateView('profile', '/profile');
        }}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onSelectVillage={navigateToVillageDetail}
        onSelectProduct={navigateToProductDetail}
        onNavigateToLogin={navigateToLoginWithReturn}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'booking-detail') {
    if (!getAccessToken() && !isLoggedIn) {
      return null;
    }
    return (
      <BookingDetailPage
        bookingId={activeBookingId}
        onBackToHome={() => navigateView('landing', '/')}
        onBackToHistory={() => {
          setProfileInitialTab('workshops');
          navigateView('profile', '/profile');
        }}
        onNavigateToProfile={() => {
          setProfileInitialTab('profile');
          navigateView('profile', '/profile');
        }}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onSelectWorkshop={navigateToWorkshopDetail}
        onRebookWorkshop={(slugOrId) => navigateToWorkshopBooking(slugOrId)}
        onNavigateToLogin={navigateToLoginWithReturn}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'vnpay-return') {
    return (
      <VnpayReturnPage
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onRetryWorkshopBooking={(slugOrId) => navigateToWorkshopBooking(slugOrId)}
        onViewBookingDetail={navigateToBookingDetail}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToProfile={(tab) => {
          setProfileInitialTab(tab || 'orders');
          navigateView('profile', '/profile');
        }}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'workshop-booking') {
    return (
      <WorkshopBookingPage
        workshopSlugOrId={activeWorkshopSlug}
        prefill={workshopBookingPrefill}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onBackToWorkshopDetail={navigateToWorkshopDetail}
        onViewBookingDetail={navigateToBookingDetail}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToProfile={() => {
          setProfileInitialTab('workshops');
          navigateView('profile', '/profile');
        }}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'workshop-detail') {
    return (
      <WorkshopDetailPage
        workshopSlugOrId={activeWorkshopSlug}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onSelectVillage={navigateToVillageDetail}
        onSelectWorkshop={navigateToWorkshopDetail}
        onBookWorkshop={navigateToWorkshopBooking}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToProfile={() => navigateView('profile', '/profile')}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'product-detail') {
    return (
      <ProductDetailPage
        productSlugOrId={activeProductSlug}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onSelectVillage={navigateToVillageDetail}
        onSelectProduct={navigateToProductDetail}
        onNavigateToCheckout={navigateToCheckout}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToProfile={() => navigateView('profile', '/profile')}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'village-detail') {
    return (
      <VillageDetailPage
        villageSlugOrId={activeVillageSlug}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onSelectProduct={navigateToProductDetail}
        onSelectWorkshop={navigateToWorkshopDetail}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToProfile={() => navigateView('profile', '/profile')}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'villages') {
    return (
      <VillagesPage
        key={`villages-${villagesVisitKey}`}
        initialSearch={villagesSearch}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToRegister={() => navigateView('register', '/register')}
        onNavigateToProfile={() => navigateView('profile', '/profile')}
        onNavigateToExplore={navigateToExplore}
        onSelectVillage={navigateToVillageDetail}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'products') {
    return (
      <ProductsPage
        key={`products-${productsVisitKey}`}
        initialSearch={productsSearch}
        initialVillageId={productsVillageId}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onSelectVillage={navigateToVillageDetail}
        onSelectProduct={navigateToProductDetail}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToProfile={() => navigateView('profile', '/profile')}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'workshops') {
    return (
      <WorkshopsPage
        key={`workshops-${workshopsVisitKey}`}
        initialSearch={workshopsSearch}
        initialVillageId={workshopsVillageId}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onSelectVillage={navigateToVillageDetail}
        onSelectWorkshop={navigateToWorkshopDetail}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToRegister={() => navigateView('register', '/register')}
        onNavigateToProfile={() => navigateView('profile', '/profile')}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'explore') {
    return (
      <ExplorePage
        key={`explore-${exploreVisitKey}`}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToProfile={() => navigateView('profile', '/profile')}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onSelectVillage={navigateToVillageDetail}
        onSelectProduct={navigateToProductDetail}
        onSelectWorkshop={navigateToWorkshopDetail}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        initialSection={exploreSection}
        initialSearch={exploreSearch}
        initialVillageId={exploreVillageId}
        initialStoryId={exploreStoryId}
      />
    );
  }

  if (currentView === 'notifications') {
    if (!getAccessToken() && !isLoggedIn) {
      return null;
    }
    if (currentUser?.roles?.includes('CRAFT_VILLAGE') && !currentUser?.roles?.includes('ADMIN')) {
      return null;
    }
    return (
      <NotificationsPage
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onNavigateToProfile={(tab) => {
          setProfileInitialTab(tab || 'profile');
          navigateView('profile', '/profile');
        }}
        onSelectBooking={navigateToBookingDetail}
        onSelectOrder={navigateToOrderDetail}
        onSelectVillage={navigateToVillageDetail}
        onSelectProduct={navigateToProductDetail}
        onSelectWorkshop={navigateToWorkshopDetail}
        onSelectStory={navigateToStory}
        onNavigateToLogin={navigateToLoginWithReturn}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'profile') {
    if (!getAccessToken() && !isLoggedIn) {
      return null;
    }
    if (currentUser?.roles?.includes('ADMIN')) {
      return (
        <AdminPage
          initialSection="profile"
          currentUser={currentUser}
          onProfileUpdated={(updated) => setCurrentUser(updated)}
          onBackToHome={() => navigateView('landing', '/')}
          onOpenNotifications={() => navigateView('notifications', '/notifications')}
          onNavigateToLogin={navigateToLoginWithReturn}
          onLogout={handleLogout}
        />
      );
    }
    if (currentUser?.roles?.includes('CRAFT_VILLAGE') && !currentUser?.roles?.includes('ADMIN')) {
      return null;
    }
    return (
      <ProfilePage
        initialTab={profileInitialTab}
        userEmail={currentUser?.email}
        userFullName={currentUser?.fullName}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToLogin={handleLogout}
        onExploreWorkshops={() => navigateToExplore('workshops')}
        onSelectBooking={navigateToBookingDetail}
        onSelectOrder={navigateToOrderDetail}
        onSelectVillage={navigateToVillageDetail}
        onSelectProduct={navigateToProductDetail}
        onSelectWorkshop={navigateToWorkshopDetail}
        onSelectStory={navigateToStory}
        onProfileUpdated={(u) =>
          setCurrentUser((prev) => ({
            ...prev,
            ...u,
          }))
        }
        onNavigateToExplore={navigateToExplore}
      />
    );
  }

  if (currentView === 'village-onboarding') {
    if (!getAccessToken() && !isLoggedIn) {
      return null;
    }
    if (
      authHydrated &&
      currentUser?.roles?.includes('CRAFT_VILLAGE') &&
      !currentUser?.roles?.includes('ADMIN') &&
      Boolean(currentUser?.managedVillageId) &&
      currentUser?.managedVillageStatus === 'ACTIVE'
    ) {
      return null;
    }
    return (
      <VillageOnboardingPage
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onNavigateToProfile={() => {
          setProfileInitialTab('profile');
          navigateView('profile', '/profile');
        }}
        onNavigateToLogin={navigateToLoginWithReturn}
        onNavigateToRegister={() => navigateView('register', '/register')}
        onSelectVillage={navigateToVillageDetail}
        onVillageSubmitted={(village) => {
          setCurrentUser((prev) =>
            prev
              ? {
                  ...prev,
                  managedVillageId: village.village_id,
                  managedVillageStatus: village.status,
                }
              : prev
          );
        }}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        authLoading={!authHydrated}
        initialViewMode={villageOnboardingViewMode}
        onProfileUpdated={(u) =>
          setCurrentUser((prev) => (prev ? { ...prev, ...u } : prev))
        }
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'onboarding') {
    if (!getAccessToken() && !isLoggedIn) {
      return null;
    }
    const finishOnboarding = () => {
      const next = postOnboardingPath;
      setPostOnboardingPath(null);
      navigateToPathOrExplore(next);
    };
    return (
      <TouristOnboardingPage
        onComplete={finishOnboarding}
        onSkip={finishOnboarding}
        onBackToHome={() => navigateView('landing', '/')}
        onNavigateToExplore={navigateToExplore}
        onNavigateToVillages={navigateToVillages}
        onNavigateToProducts={() => navigateToProducts()}
        onNavigateToWorkshops={() => navigateToWorkshops()}
        onNavigateToProfile={() => {
          setProfileInitialTab('profile');
          navigateView('profile', '/profile');
        }}
        onNavigateToLogin={navigateToLoginWithReturn}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
      />
    );
  }

  if (currentView === 'login') {
    return (
      <LoginPage
        onBackToHome={() => navigateView('landing', '/')}
        onSwitchToRegister={() => navigateView('register', '/register')}
        onForgotPassword={() => navigateView('forgot-password', '/forgot-password')}
        onLoginSuccess={(user) => {
          setIsLoggedIn(true);
          setCurrentUser(user);
          let intended: string | null = null;
          try {
            intended = sessionStorage.getItem('lc_intended_path');
            sessionStorage.removeItem('lc_intended_path');
          } catch {
            intended = null;
          }

          const roles = user.roles || [];
          if (roles.includes('ADMIN') && (!intended || intended === '/' || intended.startsWith('/admin'))) {
            navigateView('admin', '/admin');
            return;
          }

          if (
            roles.includes('CRAFT_VILLAGE') &&
            !roles.includes('ADMIN') &&
            (!intended ||
              intended === '/' ||
              intended.startsWith('/village-onboarding') ||
              intended.startsWith('/artisan-dashboard'))
          ) {
            if (user.managedVillageId && user.managedVillageStatus === 'ACTIVE') {
              navigateView('artisan-dashboard', '/artisan-dashboard');
            } else {
              navigateView('village-onboarding', '/village-onboarding');
            }
            return;
          }

          const isTouristOnly =
            !roles.includes('ADMIN') && !roles.includes('CRAFT_VILLAGE');

          if (isTouristOnly && !isOnboardingMarkedDone(user.email)) {
            recommendationsApi
              .getUserPreferences()
              .then((prefRes) => {
                if (prefRes.success && hasConfiguredPreferences(prefRes.data)) {
                  markOnboardingDone(user.email);
                  navigateToPathOrExplore(intended);
                } else {
                  setPostOnboardingPath(intended);
                  navigateView('onboarding', '/onboarding');
                }
              })
              .catch(() => {
                navigateToPathOrExplore(intended);
              });
            return;
          }

          navigateToPathOrExplore(intended);
        }}
      />
    );
  }

  if (currentView === 'register') {
    return (
      <RegisterPage
        onBackToHome={() => navigateView('landing', '/')}
        onSwitchToLogin={() => navigateView('login', '/login')}
        onRegisterSuccess={(data) => {
          setIsLoggedIn(true);
          setCurrentUser({
            email: data.email,
            fullName: data.fullName,
            roles: [data.accountRole],
          });
          authApi
            .getMe()
            .then((res) => {
              if (res.success && res.data) {
                setCurrentUser({
                  email: res.data.email,
                  fullName: res.data.full_name,
                  avatarUrl: res.data.avatar_url || undefined,
                  roles: res.data.roles || [],
                  managedVillageId: res.data.managed_village_id ?? null,
                  managedVillageStatus: res.data.managed_village_status ?? null,
                });
              }
            })
            .catch(() => {});

          if (data.accountRole === 'TOURIST') {
            setPostOnboardingPath(null);
            navigateView('onboarding', '/onboarding');
          } else {
            navigateView('village-onboarding', '/village-onboarding');
          }
        }}
      />
    );
  }

  if (currentView === 'forgot-password') {
    return (
      <ForgotPasswordPage
        onBackToHome={() => navigateView('landing', '/')}
        onBackToLogin={() => navigateView('login', '/login')}
        onOtpVerified={(email, otp) => {
          setRecoveryEmail(email);
          setRecoveryOtp(otp);
          try {
            sessionStorage.setItem('lc_reset_email', email);
            sessionStorage.setItem('lc_reset_otp', otp);
          } catch {
            // ignore storage errors
          }
          navigateView('reset-password', '/reset-password');
        }}
      />
    );
  }

  if (currentView === 'reset-password') {
    return (
      <ResetPasswordPage
        email={recoveryEmail}
        otpCode={recoveryOtp}
        onBackToHome={() => navigateView('landing', '/')}
        onBackToLogin={() => navigateView('login', '/login')}
        onResetSuccess={() => {
          setRecoveryEmail('');
          setRecoveryOtp('');
          try {
            sessionStorage.removeItem('lc_reset_email');
            sessionStorage.removeItem('lc_reset_otp');
          } catch {
            // ignore storage errors
          }
          navigateView('login', '/login');
        }}
      />
    );
  }

  if (currentView === 'not-found') {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#FCF9F3',
          color: '#002720',
          padding: 24,
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.14em', color: '#984628', textTransform: 'uppercase' }}>
          Lỗi 404 · Không tìm thấy trang
        </div>
        <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: 36, margin: '10px 0 8px' }}>
          Trang bạn tìm không tồn tại
        </h1>
        <p style={{ maxWidth: 460, color: '#5D6663', fontSize: 15, lineHeight: 1.6, marginBottom: 24 }}>
          Đường dẫn <code>{window.location.pathname}</code> có thể đã thay đổi hoặc không còn khả dụng trên LocalCraft.
        </p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            type="button"
            onClick={() => navigateView('landing', '/')}
            style={{
              background: '#002720',
              color: '#FCF9F3',
              border: 'none',
              borderRadius: 10,
              padding: '11px 22px',
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Về trang chủ
          </button>
          <button
            type="button"
            onClick={() => navigateToExplore('explore')}
            style={{
              background: '#FFFFFF',
              color: '#002720',
              border: '1px solid #002720',
              borderRadius: 10,
              padding: '11px 22px',
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Khám phá làng nghề
          </button>
        </div>
      </div>
    );
  }

  return (
    <LandingPage
      onNavigateToLogin={navigateToLoginWithReturn}
      onNavigateToRegister={() => navigateView('register', '/register')}
      onNavigateToProfile={() => navigateView('profile', '/profile')}
      onNavigateToExplore={navigateToExplore}
      onSelectVillage={navigateToVillageDetail}
      onLogout={handleLogout}
      isLoggedIn={isLoggedIn}
      currentUser={currentUser}
    />
  );
};

export default App;
