import React, { useMemo, useState } from 'react';
import Pagination from '@/components/ui/Pagination';
import { FavoriteItemDto } from '@/services/api';

type FavTypeFilter = 'ALL' | 'PRODUCT' | 'WORKSHOP' | 'VILLAGE' | 'STORY';
type FavLayoutMode = 'grid' | 'list';

interface FavoritesTabProps {
  favorites: FavoriteItemDto[];
  isLoading: boolean;
  removingFavoriteId: number | null;
  onRemoveFavorite: (item: FavoriteItemDto) => void;
  onSelectProduct?: (slugOrId: string | number) => void;
  onSelectWorkshop?: (slugOrId: string | number) => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectStory?: (storyId: number) => void;
  onNavigateToExplore?: (tab?: string) => void;
}

const PAGE_SIZE = 6;

const TYPE_META: Record<
  Exclude<FavTypeFilter, 'ALL'>,
  { label: string; tone: 'product' | 'workshop' | 'village' | 'story'; cta: string }
> = {
  PRODUCT: { label: 'Sản phẩm', tone: 'product', cta: 'Xem ngay' },
  WORKSHOP: { label: 'Workshop', tone: 'workshop', cta: 'Xem ngay' },
  VILLAGE: { label: 'Làng nghề', tone: 'village', cta: 'Khám phá' },
  STORY: { label: 'Câu chuyện', tone: 'story', cta: 'Đọc tiếp' },
};

const formatVND = (val?: string | number | null): string => {
  if (val === undefined || val === null || val === '') return '';
  const num = Number(val);
  if (Number.isNaN(num)) return '';
  return `${Math.round(num).toLocaleString('vi-VN')} ₫`;
};

const formatSavedDate = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export const FavoritesTab: React.FC<FavoritesTabProps> = ({
  favorites,
  isLoading,
  removingFavoriteId,
  onRemoveFavorite,
  onSelectProduct,
  onSelectWorkshop,
  onSelectVillage,
  onSelectStory,
  onNavigateToExplore,
}) => {
  const [typeFilter, setTypeFilter] = useState<FavTypeFilter>('ALL');
  const [layoutMode, setLayoutMode] = useState<FavLayoutMode>('grid');
  const [currentPage, setCurrentPage] = useState<number>(1);

  const counts = useMemo(() => {
    const c: Record<FavTypeFilter, number> = {
      ALL: favorites.length,
      PRODUCT: 0,
      WORKSHOP: 0,
      VILLAGE: 0,
      STORY: 0,
    };
    favorites.forEach((item) => {
      if (item.target_type in c) {
        c[item.target_type] += 1;
      }
    });
    return c;
  }, [favorites]);

  const filteredFavorites = useMemo(() => {
    if (typeFilter === 'ALL') return favorites;
    return favorites.filter((item) => item.target_type === typeFilter);
  }, [favorites, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredFavorites.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredFavorites.slice(start, start + PAGE_SIZE);
  }, [filteredFavorites, safePage]);

  const handleOpenFavorite = (item: FavoriteItemDto) => {
    const slugOrId = item.target_data?.slug || item.target_id;
    if (item.target_type === 'PRODUCT') {
      onSelectProduct?.(slugOrId);
    } else if (item.target_type === 'WORKSHOP') {
      onSelectWorkshop?.(slugOrId);
    } else if (item.target_type === 'VILLAGE') {
      onSelectVillage?.(slugOrId);
    } else if (item.target_type === 'STORY') {
      if (onSelectStory) {
        onSelectStory(item.target_id);
      } else {
        onNavigateToExplore?.('stories');
      }
    }
  };

  const TYPE_PILLS: Array<{ key: FavTypeFilter; label: string }> = [
    { key: 'ALL', label: `Tất cả (${counts.ALL})` },
    { key: 'PRODUCT', label: `Sản phẩm (${counts.PRODUCT})` },
    { key: 'WORKSHOP', label: `Workshop (${counts.WORKSHOP})` },
    { key: 'VILLAGE', label: `Làng nghề (${counts.VILLAGE})` },
    { key: 'STORY', label: `Câu chuyện (${counts.STORY})` },
  ];

  const hasActiveFilters = typeFilter !== 'ALL';

  return (
    <div className="pbh-card fav-card-shell">
      {/* Header */}
      <div className="fav-header-row">
        <div>
          <h3 className="profile-card-section-title">Bộ sưu tập yêu thích</h3>
          <p className="profile-card-section-desc">
            Lưu giữ các tác phẩm thủ công, trải nghiệm workshop, làng nghề và câu chuyện di sản bạn quan tâm.
          </p>
        </div>
        <span className="fav-total-pill">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.8">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
          <span>{favorites.length} mục đã lưu</span>
        </span>
      </div>

      {/* Category Filter Pills + View Toggle */}
      {!isLoading && favorites.length > 0 && (
        <div className="fav-filter-bar">
          <div className="pbh-status-pills">
            {TYPE_PILLS.map((pill) => (
              <button
                key={pill.key}
                type="button"
                className={`pbh-filter-pill ${typeFilter === pill.key ? 'active' : ''}`}
                onClick={() => {
                  setTypeFilter(pill.key);
                  setCurrentPage(1);
                }}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="fav-layout-toggle" role="group" aria-label="Kiểu hiển thị">
            <button
              type="button"
              className={`fav-layout-btn ${layoutMode === 'grid' ? 'active' : ''}`}
              title="Hiển thị dạng lưới"
              aria-label="Hiển thị dạng lưới"
              onClick={() => setLayoutMode('grid')}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="3" y="3" width="7" height="7" rx="1.2" />
                <rect x="14" y="3" width="7" height="7" rx="1.2" />
                <rect x="3" y="14" width="7" height="7" rx="1.2" />
                <rect x="14" y="14" width="7" height="7" rx="1.2" />
              </svg>
            </button>
            <button
              type="button"
              className={`fav-layout-btn ${layoutMode === 'list' ? 'active' : ''}`}
              title="Hiển thị dạng danh sách"
              aria-label="Hiển thị dạng danh sách"
              onClick={() => setLayoutMode('list')}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <line x1="8" y1="6" x2="21" y2="6" />
                <line x1="8" y1="12" x2="21" y2="12" />
                <line x1="8" y1="18" x2="21" y2="18" />
                <circle cx="4" cy="6" r="1.3" fill="currentColor" />
                <circle cx="4" cy="12" r="1.3" fill="currentColor" />
                <circle cx="4" cy="18" r="1.3" fill="currentColor" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {/* Body States */}
      {isLoading ? (
        <div className="fav-grid">
          {[1, 2, 3].map((i) => (
            <div key={i} className="fav-skeleton-card">
              <div className="fav-skeleton-img" />
              <div className="fav-skeleton-body">
                <div className="fav-skeleton-line short" />
                <div className="fav-skeleton-line" />
                <div className="fav-skeleton-line med" />
              </div>
            </div>
          ))}
        </div>
      ) : favorites.length === 0 ? (
        <div className="profile-empty-state">
          <div className="fav-empty-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
          </div>
          <p className="profile-empty-title">Bộ sưu tập yêu thích đang trống</p>
          <p className="profile-empty-desc">
            Bấm biểu tượng trái tim trên tác phẩm, workshop hoặc làng nghề để lưu lại vào bộ sưu tập cá nhân của bạn.
          </p>
          {onNavigateToExplore && (
            <button
              type="button"
              className="pbh-btn forest"
              style={{ marginTop: 12 }}
              onClick={() => onNavigateToExplore('explore')}
            >
              Khám phá di sản ngay
            </button>
          )}
        </div>
      ) : filteredFavorites.length === 0 ? (
        <div className="profile-empty-state">
          <p className="profile-empty-title">Chưa có mục yêu thích nào trong danh mục này</p>
          <p className="profile-empty-desc">
            Hãy chọn danh mục khác hoặc khám phá thêm tác phẩm, workshop và làng nghề mới.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              className="pbh-btn white-outline"
              style={{ marginTop: 12 }}
              onClick={() => {
                setTypeFilter('ALL');
                setCurrentPage(1);
              }}
            >
              Xem tất cả mục yêu thích
            </button>
          )}
        </div>
      ) : (
        <>
          <div className={layoutMode === 'grid' ? 'fav-grid' : 'fav-list'}>
            {pagedItems.map((item) => {
              const meta = TYPE_META[item.target_type] || {
                label: item.target_type,
                tone: 'product' as const,
                cta: 'Xem chi tiết',
              };
              const td = item.target_data;
              const isRemoving = removingFavoriteId === item.favorite_id;
              const locationLine = [td?.village_name, td?.district, td?.province]
                .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
                .slice(0, 2)
                .join(' · ');
              const priceText = td?.price ? formatVND(td.price) : '';
              const savedDate = formatSavedDate(item.created_at);

              return (
                <article
                  key={item.favorite_id}
                  className={`fav-item-card ${layoutMode === 'list' ? 'is-list' : ''}`}
                >
                  {/* Visual Media Frame */}
                  <div
                    className="fav-item-media"
                    onClick={() => handleOpenFavorite(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenFavorite(item);
                      }
                    }}
                  >
                    {td?.image ? (
                      <img src={td.image} alt={td.title || 'Mục yêu thích'} loading="lazy" />
                    ) : (
                      <div className="fav-item-placeholder">
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                          <rect x="3" y="3" width="18" height="18" rx="2" />
                          <circle cx="8.5" cy="8.5" r="1.5" />
                          <polyline points="21 15 16 10 5 21" />
                        </svg>
                        <span>Chưa có ảnh</span>
                      </div>
                    )}

                    <div className="fav-item-media-overlay" />

                    <span className={`fav-type-pill ${meta.tone}`}>{meta.label}</span>

                    <button
                      type="button"
                      className="fav-heart-btn"
                      disabled={isRemoving}
                      title="Bỏ khỏi danh sách yêu thích"
                      aria-label="Bỏ khỏi danh sách yêu thích"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveFavorite(item);
                      }}
                    >
                      {isRemoving ? (
                        <span className="fav-heart-spinner" />
                      ) : (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.8">
                          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                      )}
                    </button>
                  </div>

                  {/* Card Content */}
                  <div className="fav-item-content">
                    <div className="fav-item-subrow">
                      <span className="fav-item-location">
                        {locationLine ? (
                          <>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                              <circle cx="12" cy="10" r="3" />
                            </svg>
                            <span>{locationLine}</span>
                          </>
                        ) : td?.category_name ? (
                          <span>{td.category_name}</span>
                        ) : (
                          <span>Di sản thủ công Việt</span>
                        )}
                      </span>
                      {savedDate && <span className="fav-item-date">Lưu {savedDate}</span>}
                    </div>

                    <h4
                      className="fav-item-title"
                      onClick={() => handleOpenFavorite(item)}
                      title={td?.title || 'Chưa có thông tin'}
                    >
                      {td?.title || 'Nội dung hiện không khả dụng'}
                    </h4>

                    {item.target_type === 'WORKSHOP' && td?.duration_minutes ? (
                      <div className="fav-item-extra">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 6 12 12 16 14" />
                        </svg>
                        <span>Thời lượng {td.duration_minutes} phút</span>
                      </div>
                    ) : td?.category_name && locationLine ? (
                      <div className="fav-item-extra">
                        <span>{td.category_name}</span>
                      </div>
                    ) : null}

                    <div className="fav-item-footer">
                      <div className="fav-item-price-block">
                        {priceText ? (
                          <>
                            <span className="fav-item-price">{priceText}</span>
                            {item.target_type === 'WORKSHOP' && (
                              <span className="fav-item-unit">/ khách</span>
                            )}
                          </>
                        ) : (
                          <span className="fav-item-tag-muted">
                            {item.target_type === 'VILLAGE'
                              ? 'Điểm đến di sản'
                              : 'Câu chuyện nghệ nhân'}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        className="fav-open-btn"
                        onClick={() => handleOpenFavorite(item)}
                      >
                        <span>{meta.cta}</span>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <Pagination
            currentPage={safePage}
            totalItems={filteredFavorites.length}
            pageSize={PAGE_SIZE}
            itemLabel="mục yêu thích"
            compact
            onPageChange={(page) => {
              setCurrentPage(page);
              window.scrollTo({ top: 120, behavior: 'smooth' });
            }}
          />
        </>
      )}
    </div>
  );
};

export default FavoritesTab;
