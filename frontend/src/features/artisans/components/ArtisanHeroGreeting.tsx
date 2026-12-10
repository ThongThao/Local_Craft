import React, { useRef } from 'react';
import heroVideo from '@/assets/Videos/hero.mp4';

interface ArtisanHeroGreetingProps {
  onOpenAddProduct?: () => void;
  onOpenAddWorkshop?: () => void;
  onExportReport?: () => void;
}

export const ArtisanHeroGreeting: React.FC<ArtisanHeroGreetingProps> = () => {
  const videoRef = useRef<HTMLVideoElement>(null);

  return (
    <div className="artisan-v2-hero-card">
      {/* Cinematic Background Video Layer */}
      <div className="artisan-v2-hero-video-wrap">
        <video
          ref={videoRef}
          className="artisan-v2-hero-bg-video"
          src={heroVideo}
          autoPlay
          loop
          muted
          playsInline
        />
        {/* Emerald Heritage Overlay Gradients */}
        <div className="artisan-v2-hero-video-overlay" />
      </div>

      {/* Main Heritage Text with Landing Page Typography */}
      <div
        className="artisan-v2-hero-details ap-u-004"
      >
        <h1 className="ap-u-003"
        >
          <span className="hero-heading-highlight">
            Tinh hoa
          </span>{' '}
          <span className="hero-heading-playball">
            di sản làng nghề thủ công Việt Nam
          </span>
        </h1>
        <p className="ap-u-002"
        >
          Quản lý toàn diện hoạt động sản phẩm, workshop và đơn hàng của làng nghề.
        </p>
      </div>
    </div>
  );
};

export default ArtisanHeroGreeting;
