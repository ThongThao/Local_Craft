import React, { useState, useEffect, useMemo } from 'react';
import Navbar from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import {
  HeroSection,
  HeritageRegionsSection,
  HeritageMissionSection,
  HeritageJourneyStepsSection,
  HeritageCoreValuesSection,
  ArtisanPartnerCtaSection,
} from '@/components/sections/landing';
import Modal from '@/components/ui/Modal';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import heroVideo from '@/assets/Videos/hero.mp4';
import {
  authApi,
  discoveryApi,
  getAccessToken,
  VillageDto,
  ProductDto,
  WorkshopDto,
} from '@/services/api';

interface LandingPageProps {
  onNavigateToLogin?: () => void;
  onNavigateToRegister?: () => void;
  onNavigateToProfile?: (subTab?: 'profile' | 'workshops' | 'orders' | 'favorites') => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string) => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onLogout?: () => void;
  isLoggedIn?: boolean;
  currentUser?: {
    email?: string;
    fullName?: string;
    full_name?: string;
    avatarUrl?: string;
    avatar_url?: string;
  } | null;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onNavigateToLogin,
  onNavigateToRegister,
  onNavigateToProfile,
  onNavigateToExplore,
  onSelectVillage,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  // Modal states
  const [videoModalOpen, setVideoModalOpen] = useState<boolean>(false);
  const [searchModalOpen, setSearchModalOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPinInfo, setSelectedPinInfo] = useState<{
    name: string;
    craft: string;
    image?: string;
  } | null>(null);
  const [artisanModalOpen, setArtisanModalOpen] = useState<boolean>(false);

  // Live catalog data from backend
  const [liveVillages, setLiveVillages] = useState<VillageDto[]>([]);
  const [liveProducts, setLiveProducts] = useState<ProductDto[]>([]);
  const [liveWorkshops, setLiveWorkshops] = useState<WorkshopDto[]>([]);
  const [liveArtisanCount, setLiveArtisanCount] = useState<number>(0);
  const [isSubmittingArtisan, setIsSubmittingArtisan] = useState<boolean>(false);

  // Artisan form states
  const [artisanForm, setArtisanForm] = useState({
    name: '',
    phone: '',
    craft: '',
    location: '',
  });

  // Toast notification
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  // Load live stats & catalog items from backend
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      discoveryApi.getVillages().catch(() => null),
      discoveryApi.getProducts().catch(() => null),
      discoveryApi.getWorkshops().catch(() => null),
      discoveryApi.getArtisans().catch(() => null),
    ]).then(([vRes, pRes, wRes, aRes]) => {
      if (cancelled) return;
      if (vRes?.success && Array.isArray(vRes.data)) setLiveVillages(vRes.data);
      if (pRes?.success && Array.isArray(pRes.data)) setLiveProducts(pRes.data);
      if (wRes?.success && Array.isArray(wRes.data)) setLiveWorkshops(wRes.data);
      if (aRes?.success && Array.isArray(aRes.data)) setLiveArtisanCount(aRes.data.length);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const liveHeroStats = useMemo(() => {
    if (liveVillages.length === 0 && liveProducts.length === 0 && liveWorkshops.length === 0) {
      return null;
    }
    return {
      villageCount: liveVillages.length,
      productCount: liveProducts.length,
      workshopCount: liveWorkshops.length,
      artisanCount: liveArtisanCount,
    };
  }, [liveVillages.length, liveProducts.length, liveWorkshops.length, liveArtisanCount]);

  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const items: Array<{ title: string; sub: string; section: FooterSectionKey }> = [
      ...liveVillages.map((v) => ({
        title: v.village_name,
        sub: `${v.province} · Làng nghề di sản`,
        section: 'villages' as FooterSectionKey,
      })),
      ...liveProducts.map((p) => ({
        title: p.product_name,
        sub: `${p.village_name || 'LocalCraft'} · Sản phẩm thủ công`,
        section: 'products' as FooterSectionKey,
      })),
      ...liveWorkshops.map((w) => ({
        title: w.workshop_name,
        sub: `${w.village_name || 'LocalCraft'} · Workshop trải nghiệm`,
        section: 'workshops' as FooterSectionKey,
      })),
    ];
    return items
      .filter(
        (item) =>
          !q ||
          item.title.toLowerCase().includes(q) ||
          item.sub.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [liveVillages, liveProducts, liveWorkshops, searchQuery]);

  // Scroll Reveal Intersection Observer (reveals elements once and preserves state until page reload)
  React.useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target); // Giữ nguyên cho đến khi load lại trang
          }
        });
      },
      {
        threshold: 0.12,
        rootMargin: '0px 0px -40px 0px',
      }
    );

    const elements = document.querySelectorAll('.reveal-on-scroll');
    elements.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, []);

  const handleOpenExplore = () => {
    if (onNavigateToExplore) {
      onNavigateToExplore('explore');
      return;
    }
    const el = document.getElementById('hanh-trinh-3-mien');
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleArtisanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!artisanForm.name.trim() || !artisanForm.location.trim()) {
      showToast('Vui lòng điền tên làng nghề/xưởng và tỉnh/thành phố.');
      return;
    }
    if (!getAccessToken()) {
      setArtisanModalOpen(false);
      showToast('Vui lòng đăng ký tài khoản vai trò Làng nghề và hoàn tất hồ sơ khởi tạo làng nghề.');
      (onNavigateToRegister || onNavigateToLogin)?.();
      return;
    }
    setIsSubmittingArtisan(true);
    try {
      const meRes = await authApi.getMe();
      const roles = meRes.data?.roles || [];
      if (!roles.includes('CRAFT_VILLAGE') && !roles.includes('ADMIN')) {
        setArtisanModalOpen(false);
        showToast('Vui lòng tạo tài khoản với vai trò Làng nghề để khởi tạo hồ sơ làng nghề gửi Quản trị viên phê duyệt.');
        (onNavigateToRegister || onNavigateToLogin)?.();
        return;
      }
      const slugBase = artisanForm.name
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const descParts = [
        artisanForm.craft.trim() ? `Nghề truyền thống: ${artisanForm.craft.trim()}` : '',
        artisanForm.phone.trim() ? `Liên hệ đại diện: ${artisanForm.phone.trim()}` : '',
      ].filter(Boolean);
      const res = await discoveryApi.createVillage({
        village_name: artisanForm.name.trim(),
        slug: slugBase || `lang-nghe-${Date.now()}`,
        province: artisanForm.location.trim(),
        description: descParts.join(' · ') || undefined,
      });
      if (res.success) {
        setArtisanModalOpen(false);
        setArtisanForm({ name: '', phone: '', craft: '', location: '' });
        showToast('Đã gửi hồ sơ làng nghề tới Quản trị viên phê duyệt!');
      } else {
        showToast(res.message || 'Không thể gửi hồ sơ làng nghề lúc này.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể gửi hồ sơ đăng ký làng nghề.');
    } finally {
      setIsSubmittingArtisan(false);
    }
  };

  return (
    <div className="localcraft-landing-page">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="toast-container">
          <span>🌿</span>
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Shared Navigation Bar */}
      <Navbar
        isLanding={true}
        onBackToHome={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        onOpenSearch={() => setSearchModalOpen(true)}
        onOpenLogin={onNavigateToLogin || (() => showToast('Cổng đăng nhập tài khoản đang sẵn sàng.'))}
        onOpenProfile={onNavigateToProfile}
        onLogout={onLogout}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onOpenExplore={handleOpenExplore}
        onNavigateSection={(section) => onNavigateToExplore?.(section)}
      />

      {/* Main Visual Storytelling Flow */}
      <main className="landing-main-content">
        {/* 1. Hero Section: Parallax & 3D Interactive Bàn Xoay Nghệ Nhân */}
        <HeroSection
          onExploreClick={handleOpenExplore}
          onWatchVideoClick={() => setVideoModalOpen(true)}
          liveStats={liveHeroStats}
        />

        {/* 2. Sứ Mệnh Gìn Giữ & Kết Nối Đương Đại */}
        <HeritageMissionSection />

        {/* 3. Hành Trình Di Sản 3 Miền (Heritage Regions Parallax Showcase) */}
        <div id="hanh-trinh-3-mien">
          <HeritageRegionsSection
            villages={liveVillages}
            onSelectPin={(pinName, craft, image) => {
              setSelectedPinInfo({ name: pinName, craft, image });
            }}
          />
        </div>

        {/* 4. Hành Trình Trải Nghiệm — Ba Bước Đồng Hành Cùng Di Sản */}
        <HeritageJourneyStepsSection
          onStepClick={(step) => {
            if (step === 1) {
              onNavigateToExplore?.('villages');
            } else if (step === 2) {
              onNavigateToExplore?.('workshops');
            } else {
              onNavigateToExplore?.('products');
            }
          }}
        />

        {/* 5. Giá Trị Cốt Lõi — Tại Sao LocalCraft Tạo Nên Sự Khác Biệt? */}
        <HeritageCoreValuesSection />

        {/* 6. Đồng Hành Cùng Nghệ Nhân */}
        <ArtisanPartnerCtaSection
          onJoinArtisanClick={() => setArtisanModalOpen(true)}
        />
      </main>

      {/* Shared Footer */}
      <Footer
        onBackToHome={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        onNavigateSection={(section) => onNavigateToExplore?.(section)}
      />

      {/* ---------------- MODALS ---------------- */}

      {/* Video Documentary Modal */}
      <Modal
        isOpen={videoModalOpen}
        onClose={() => setVideoModalOpen(false)}
        title="Ký Sự Thị Giác: Hồn Cốt Bách Nghệ"
        subtitle="Thước phim di sản ghi hình tại các làng nghề thủ công truyền thống Việt Nam"
        maxWidth="760px"
      >
        <div className="video-modal-wrap">
          <div className="video-frame" style={{ background: '#001a15' }}>
            <video
              src={heroVideo}
              controls
              autoPlay
              playsInline
              style={{ width: '100%', height: '100%', maxHeight: '420px', objectFit: 'cover', display: 'block' }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <span style={{ fontSize: 13, color: '#414846' }}>
              Khám phá câu chuyện các nghệ nhân giữ lửa di sản trên khắp 3 miền.
            </span>
            <button
              type="button"
              className="product-modal-order-btn"
              style={{ width: 'auto', padding: '9px 18px', fontSize: 13 }}
              onClick={() => {
                setVideoModalOpen(false);
                onNavigateToExplore?.('stories');
              }}
            >
              Đọc ký sự di sản →
            </button>
          </div>
        </div>
      </Modal>

      {/* Interactive Pin Craft Insight Modal */}
      <Modal
        isOpen={!!selectedPinInfo}
        onClose={() => setSelectedPinInfo(null)}
        title={selectedPinInfo?.name || 'Điểm Di Sản'}
        subtitle={`Dòng kỹ nghệ: ${selectedPinInfo?.craft || 'Thủ công truyền thống'}`}
        maxWidth="580px"
      >
        {selectedPinInfo && (() => {
          const matchedVillage = liveVillages.find((v) => {
            const vLow = v.village_name.toLowerCase();
            const pinTokens = selectedPinInfo.name
              .toLowerCase()
              .replace(/^(gốm|lụa|hương|đá|sơn mài|chiếu)\s+/i, '')
              .trim();
            return vLow.includes(pinTokens) || pinTokens.includes(vLow);
          });
          const pinImg =
            matchedVillage?.cover_image_url ||
            selectedPinInfo.image ||
            'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=800&q=80';
          return (
            <div style={{ padding: '8px 0' }}>
              <div
                style={{
                  borderRadius: '16px',
                  overflow: 'hidden',
                  marginBottom: '20px',
                  height: '200px',
                }}
              >
                <img
                  src={pinImg}
                  alt={selectedPinInfo.name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </div>

              <p style={{ color: '#4A5652', lineHeight: '1.7', fontSize: '14.5px', marginBottom: '20px' }}>
                {matchedVillage?.description || (
                  <>
                    Điểm đến di sản <strong>{selectedPinInfo.name}</strong> lưu giữ kỹ thuật{' '}
                    <strong>{selectedPinInfo.craft}</strong> độc bản được trao truyền qua nhiều thế hệ. Du khách có thể trực tiếp gặp gỡ nghệ nhân, tham quan lò nung hoặc xưởng chế tác thủ công để cảm nhận trọn vẹn hồn cốt làng nghề.
                  </>
                )}
              </p>

              <button
                onClick={() => {
                  const targetName = selectedPinInfo.name;
                  setSelectedPinInfo(null);
                  if (matchedVillage && onSelectVillage) {
                    onSelectVillage(matchedVillage.slug || matchedVillage.village_id);
                  } else if (onNavigateToExplore) {
                    onNavigateToExplore('explore', targetName);
                  }
                }}
                className="product-modal-order-btn"
                style={{ width: '100%' }}
              >
                Khám phá điểm đến này ngay →
              </button>
            </div>
          );
        })()}
      </Modal>

      {/* Artisan Partner Onboarding Modal */}
      <Modal
        isOpen={artisanModalOpen}
        onClose={() => setArtisanModalOpen(false)}
        title="Đồng Hành Cùng Mạng Lưới LocalCraft"
        subtitle="Cổng kết nối dành riêng cho gia đình nghệ nhân, xưởng thủ công và làng nghề cổ truyền"
        maxWidth="580px"
      >
        <form onSubmit={handleArtisanSubmit} style={{ padding: '8px 0', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#002720', marginBottom: '6px' }}>
              Tên làng nghề / Xưởng thủ công *
            </label>
            <input
              type="text"
              required
              placeholder="Ví dụ: Làng gốm Bát Tràng / Xưởng gốm An Nhiên"
              value={artisanForm.name}
              onChange={(e) => setArtisanForm({ ...artisanForm, name: e.target.value })}
              style={{
                width: '100%',
                padding: '12px 14px',
                borderRadius: '10px',
                border: '1px solid #D1D5DB',
                fontSize: '14px',
                fontFamily: 'Inter, sans-serif',
              }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#002720', marginBottom: '6px' }}>
                Số điện thoại liên hệ *
              </label>
              <input
                type="tel"
                required
                placeholder="0912 345 678"
                value={artisanForm.phone}
                onChange={(e) => setArtisanForm({ ...artisanForm, phone: e.target.value })}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '1px solid #D1D5DB',
                  fontSize: '14px',
                  fontFamily: 'Inter, sans-serif',
                }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#002720', marginBottom: '6px' }}>
                Dòng kỹ nghệ / Lĩnh vực
              </label>
              <input
                type="text"
                placeholder="Gốm sứ, Trầm hương, Lụa..."
                value={artisanForm.craft}
                onChange={(e) => setArtisanForm({ ...artisanForm, craft: e.target.value })}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '1px solid #D1D5DB',
                  fontSize: '14px',
                  fontFamily: 'Inter, sans-serif',
                }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#002720', marginBottom: '6px' }}>
              Tỉnh / Thành phố *
            </label>
            <input
              type="text"
              required
              placeholder="Ví dụ: Hà Nội, Thừa Thiên Huế, Quảng Nam..."
              value={artisanForm.location}
              onChange={(e) => setArtisanForm({ ...artisanForm, location: e.target.value })}
              style={{
                width: '100%',
                padding: '12px 14px',
                borderRadius: '10px',
                border: '1px solid #D1D5DB',
                fontSize: '14px',
                fontFamily: 'Inter, sans-serif',
              }}
            />
          </div>

          <div style={{ background: '#F6F3ED', padding: '12px 14px', borderRadius: '10px', fontSize: '12px', color: '#414846', lineHeight: 1.5 }}>
            🛡️ <strong>Chính sách cam kết:</strong> LocalCraft không thu phí đăng ký, tôn trọng quyền sở hữu trí tuệ và hỗ trợ quảng bá câu chuyện di sản đến cộng đồng du khách trong nước &amp; quốc tế.
          </div>

          <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
            <button
              type="button"
              onClick={() => setArtisanModalOpen(false)}
              style={{
                flex: 1,
                padding: '12px',
                borderRadius: '10px',
                border: '1px solid #E0DCD3',
                background: '#FFFFFF',
                color: '#414846',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmittingArtisan}
              className="artisan-partner-btn"
              style={{ flex: 2, justifyContent: 'center', margin: 0 }}
            >
              {isSubmittingArtisan ? 'Đang gửi hồ sơ...' : 'Gửi yêu cầu đồng hành'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Global Quick Search Modal */}
      <Modal
        isOpen={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        title="Tìm kiếm di sản LocalCraft"
        subtitle="Tìm nhanh thông tin làng nghề hoặc dòng kỹ nghệ cổ truyền"
        maxWidth="600px"
      >
        <div className="search-modal-wrap">
          <input
            type="text"
            placeholder="Nhập tên di sản (ví dụ: Bát Tràng, men rạn, tơ lụa, trầm hương)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            autoFocus
            className="search-modal-input"
          />

          <div className="search-modal-suggestions">
            <div className="search-modal-suggestions-label">
              {searchQuery.trim() ? 'Kết quả từ hệ thống LocalCraft:' : 'Gợi ý di sản nổi bật:'}
            </div>
            {searchSuggestions.length === 0 ? (
              <div style={{ padding: '16px 8px', fontSize: 13.5, color: '#717976' }}>
                Không tìm thấy gợi ý khớp trực tiếp.{' '}
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      const q = searchQuery.trim();
                      setSearchModalOpen(false);
                      onNavigateToExplore?.('explore', q);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#984628',
                      fontWeight: 700,
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                  >
                    Tìm &ldquo;{searchQuery.trim()}&rdquo; trong trang Khám phá →
                  </button>
                )}
              </div>
            ) : (
              searchSuggestions.map((item, idx) => (
                <div
                  key={`${item.section}-${item.title}-${idx}`}
                  onClick={() => {
                    setSearchModalOpen(false);
                    if (onNavigateToExplore) {
                      onNavigateToExplore(item.section, item.title);
                    } else {
                      showToast(`Đã chọn: ${item.title}`);
                    }
                  }}
                  className="search-suggestion-item"
                >
                  <div>
                    <div className="search-suggestion-title">{item.title}</div>
                    <div className="search-suggestion-sub">{item.sub}</div>
                  </div>
                  <span className="search-suggestion-arrow">Khám phá →</span>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* Floating Action Bubbles (Scroll to Top, Heritage Chat, Craft Cart) */}
      <FloatingActionBubbles />
    </div>
  );
};

export default LandingPage;
