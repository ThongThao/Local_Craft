import React, { useState } from 'react';
import Modal from '../ui/Modal';
import brandFullLogo from '@/assets/Logo/LocalCraft Emblem Logo.png';

export type FooterSectionKey = 'explore' | 'villages' | 'products' | 'workshops' | 'stories' | 'artisans';

interface FooterProps {
  onBackToHome?: () => void;
  onNavigateSection?: (section: FooterSectionKey) => void;
}

export const Footer: React.FC<FooterProps> = ({ onBackToHome, onNavigateSection }) => {
  const [infoModal, setInfoModal] = useState<'mission' | 'contact' | 'terms' | 'privacy' | null>(null);

  const handleBrandClick = () => {
    if (onBackToHome) {
      onBackToHome();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <footer className="app-footer">
      <div className="footer-container">
        {/* Top Grid: Brand + 3 Links Columns + Newsletter */}
        <div className="footer-grid">
          {/* Brand info */}
          <div className="footer-brand-col">
            <div
              onClick={handleBrandClick}
              className="footer-brand-header"
              title="Về trang chủ LocalCraft"
            >
              <img
                src={brandFullLogo}
                alt="LocalCraft"
                className="footer-brand-logo-img"
              />
            </div>

            <p className="footer-brand-desc">
              Nền tảng kết nối tinh hoa nghệ nhân và gìn giữ văn hóa làng nghề truyền thống Việt Nam. Đưa giá trị di sản bản địa đến gần hơn với cuộc sống hiện đại và cộng đồng tinh hoa toàn cầu.
            </p>

            <div>
              <div className="footer-mission-badge">
                <span className="footer-mission-dot" />
                <span className="footer-mission-text">
                  Bảo tồn Văn hóa Nghệ nhân
                </span>
              </div>
            </div>

            <div style={{ marginTop: 12, fontSize: 13, color: 'rgba(252, 249, 243, 0.78)', lineHeight: 1.6 }}>
              Hotline hỗ trợ du khách &amp; nghệ nhân: <strong>1900 6868</strong> · support@localcraft.vn
            </div>
          </div>

          {/* Column 1: Khám phá */}
          <div className="footer-nav-col">
            <h4 className="footer-nav-title">Khám phá</h4>
            <div className="footer-nav-links">
              {[
                { label: 'Bản đồ Làng nghề', href: '#lang-nghe', section: 'villages' as FooterSectionKey },
                { label: 'Bộ sưu tập Thủ công', href: '#san-pham', section: 'products' as FooterSectionKey },
                { label: 'Workshop Trải nghiệm', href: '#trai-nghiem', section: 'workshops' as FooterSectionKey },
              ].map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={(e) => {
                    if (onNavigateSection) {
                      e.preventDefault();
                      onNavigateSection(link.section);
                    }
                  }}
                  className="footer-nav-link"
                >
                  {link.label}
                </a>
              ))}
            </div>
          </div>

          {/* Column 2: Nghệ nhân */}
          <div className="footer-nav-col">
            <h4 className="footer-nav-title">Nghệ nhân</h4>
            <div className="footer-nav-links">
              {[
                { label: 'Hồ sơ Nghệ nhân', href: '#nghe-nhan', section: 'artisans' as FooterSectionKey },
                { label: 'Chuyện nghề & Ký sự', href: '#ky-su', section: 'stories' as FooterSectionKey },
                { label: 'Chứng nhận Di sản', href: '#kham-pha', section: 'explore' as FooterSectionKey },
              ].map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={(e) => {
                    if (onNavigateSection) {
                      e.preventDefault();
                      onNavigateSection(link.section);
                    }
                  }}
                  className="footer-nav-link"
                >
                  {link.label}
                </a>
              ))}
            </div>
          </div>

          {/* Column 3: Về LocalCraft */}
          <div className="footer-nav-col">
            <h4 className="footer-nav-title">Về LocalCraft</h4>
            <div className="footer-nav-links">
              <button
                type="button"
                onClick={() => setInfoModal('mission')}
                className="footer-nav-link"
                style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
              >
                Sứ mệnh bảo tồn
              </button>
              <button
                type="button"
                onClick={() => setInfoModal('contact')}
                className="footer-nav-link"
                style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
              >
                Liên hệ cộng tác
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection?.('villages')}
                className="footer-nav-link"
                style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
              >
                Cổng Làng nghề &amp; Nghệ nhân
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Bar: Copyright & Policies */}
        <div className="footer-bottom-bar">
          <p className="footer-copyright">
            © {new Date().getFullYear()} LocalCraft. Bảo tồn và lan tỏa tinh hoa văn hóa truyền thống Việt Nam.
          </p>

          <div className="footer-legal-links">
            <button
              type="button"
              onClick={() => setInfoModal('terms')}
              className="footer-legal-link"
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
            >
              Điều khoản dịch vụ
            </button>
            <button
              type="button"
              onClick={() => setInfoModal('privacy')}
              className="footer-legal-link"
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
            >
              Chính sách bảo mật di sản
            </button>
          </div>
        </div>
      </div>

      <Modal
        isOpen={Boolean(infoModal)}
        onClose={() => setInfoModal(null)}
        title={
          infoModal === 'mission'
            ? 'Sứ mệnh bảo tồn LocalCraft'
            : infoModal === 'contact'
              ? 'Liên hệ & Cộng tác Làng nghề'
              : infoModal === 'terms'
                ? 'Điều khoản dịch vụ LocalCraft'
                : 'Chính sách bảo mật di sản & dữ liệu'
        }
        maxWidth="540px"
      >
        <div style={{ fontSize: 14, lineHeight: 1.7, color: '#414846' }}>
          {infoModal === 'mission' && (
            <p style={{ margin: 0 }}>
              LocalCraft kết nối trực tiếp du khách với các làng nghề thủ công truyền thống trên khắp 3 miền Việt Nam — minh bạch nguồn gốc tác phẩm, bảo vệ bản quyền nghệ nhân và lan tỏa trải nghiệm workshop bản địa bền vững.
            </p>
          )}
          {infoModal === 'contact' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p style={{ margin: 0 }}>
                Bạn là đại diện làng nghề hoặc nghệ nhân muốn mở gian hàng &amp; lịch workshop trên LocalCraft?
              </p>
              <p style={{ margin: 0 }}>
                • Hotline: <strong>1900 6868</strong> (08:00 – 20:00 hàng ngày)<br />
                • Email đối tác: <strong>partner@localcraft.vn</strong><br />
                • Hoặc chọn vai trò <strong>Làng nghề</strong> ngay khi đăng ký tài khoản.
              </p>
            </div>
          )}
          {infoModal === 'terms' && (
            <p style={{ margin: 0 }}>
              Mỗi đơn hàng từ các làng nghề khác nhau được tạo và vận chuyển độc lập trực tiếp từ xưởng nghệ nhân. Các lượt đặt workshop được giữ chỗ theo chính sách hoàn/hủy minh bạch hiển thị tại trang đặt trải nghiệm.
            </p>
          )}
          {infoModal === 'privacy' && (
            <p style={{ margin: 0 }}>
              LocalCraft cam kết bảo mật tuyệt đối thông tin cá nhân, số điện thoại và lịch sử giao dịch của du khách. Dữ liệu thanh toán được xử lý trực tiếp qua cổng thanh toán chuẩn bảo mật quốc tế VNPay.
            </p>
          )}
        </div>
      </Modal>
    </footer>
  );
};

export default Footer;
