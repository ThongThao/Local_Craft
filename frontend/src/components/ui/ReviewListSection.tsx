import React, { useEffect, useMemo, useRef, useState } from 'react';
import { authApi, getAccessToken, ordersApi, ReviewDto, uploadApi } from '@/services/api';
import Pagination from '@/components/ui/Pagination';

const REVIEW_PAGE_SIZE = 5;
const MAX_EDIT_PHOTOS = 5;

interface ReviewListSectionProps {
  productId?: number;
  workshopId?: number;
  averageRating?: number | null;
  reviewCount?: number;
  eyebrow?: string;
  title?: string;
  emptyHint?: string;
}

const formatDateVN = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

const getInitials = (name?: string): string => {
  const parts = (name || 'K').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const ReviewListSection: React.FC<ReviewListSectionProps> = ({
  productId,
  workshopId,
  averageRating,
  reviewCount,
  eyebrow = 'CẢM NHẬN TỪ DU KHÁCH & NGƯỜI SƯU TẦM',
  title = 'Đánh giá đã xác thực',
  emptyHint = 'Chưa có đánh giá nào. Sau khi hoàn tất đơn hàng hoặc trải nghiệm, bạn có thể gửi đánh giá tại Hồ sơ cá nhân.',
}) => {
  const [reviews, setReviews] = useState<ReviewDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const [editingReviewId, setEditingReviewId] = useState<number | null>(null);
  const [editRating, setEditRating] = useState<number>(5);
  const [editTitle, setEditTitle] = useState<string>('');
  const [editContent, setEditContent] = useState<string>('');
  const [editImageUrls, setEditImageUrls] = useState<string[]>([]);
  const [isUploadingEditPhotos, setIsUploadingEditPhotos] = useState<boolean>(false);
  const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);
  const [deletingReviewId, setDeletingReviewId] = useState<number | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const editFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!getAccessToken()) return;
    let active = true;
    authApi
      .getMe()
      .then((res) => {
        if (active && res.success && res.data?.user_id) {
          setCurrentUserId(res.data.user_id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleStartEdit = (rev: ReviewDto) => {
    setEditingReviewId(rev.review_id);
    setEditRating(rev.rating || 5);
    setEditTitle(rev.title || '');
    setEditContent(rev.content || '');
    setEditImageUrls(Array.isArray(rev.image_urls) ? rev.image_urls : []);
    setFeedbackMsg(null);
  };

  const handleUploadEditPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining = MAX_EDIT_PHOTOS - editImageUrls.length;
    if (remaining <= 0) {
      setFeedbackMsg(`Tối đa ${MAX_EDIT_PHOTOS} ảnh cho mỗi đánh giá.`);
      return;
    }
    const selected = Array.from(files).slice(0, remaining);
    setIsUploadingEditPhotos(true);
    setFeedbackMsg(null);
    const uploaded: string[] = [];
    try {
      for (const file of selected) {
        if (!file.type.startsWith('image/')) continue;
        if (file.size > 10 * 1024 * 1024) {
          setFeedbackMsg('Mỗi ảnh cần nhỏ hơn 10MB.');
          continue;
        }
        const res = await uploadApi.uploadImage(file, 'localcraft/reviews');
        const url = res.data?.secure_url || res.data?.url;
        if (url) uploaded.push(url);
      }
      if (uploaded.length > 0) {
        setEditImageUrls((prev) => [...prev, ...uploaded].slice(0, MAX_EDIT_PHOTOS));
      }
    } catch (err: any) {
      setFeedbackMsg(err?.message || 'Không thể tải ảnh lên. Vui lòng thử lại.');
    } finally {
      setIsUploadingEditPhotos(false);
      if (editFileInputRef.current) editFileInputRef.current.value = '';
    }
  };

  const handleSaveEdit = async (reviewId: number) => {
    if (!editContent.trim()) {
      setFeedbackMsg('Vui lòng nhập nội dung đánh giá.');
      return;
    }
    setIsSavingEdit(true);
    try {
      const res = await ordersApi.updateReview(reviewId, {
        rating: editRating,
        title: editTitle.trim(),
        content: editContent.trim(),
        image_urls: editImageUrls,
      });
      if (res.success && res.data) {
        setReviews((prev) => prev.map((r) => (r.review_id === reviewId ? res.data : r)));
        setEditingReviewId(null);
        setFeedbackMsg('Đã cập nhật đánh giá của bạn.');
      } else {
        setFeedbackMsg(res.message || 'Không thể cập nhật đánh giá.');
      }
    } catch (err: any) {
      setFeedbackMsg(err?.message || 'Không thể cập nhật đánh giá.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteReview = async (reviewId: number) => {
    if (!window.confirm('Bạn có chắc muốn xóa đánh giá này không?')) return;
    setDeletingReviewId(reviewId);
    try {
      const res = await ordersApi.deleteReview(reviewId);
      if (res.success) {
        setReviews((prev) => prev.filter((r) => r.review_id !== reviewId));
        setFeedbackMsg('Đã xóa đánh giá của bạn.');
      }
    } catch (err: any) {
      setFeedbackMsg(err?.message || 'Không thể xóa đánh giá.');
    } finally {
      setDeletingReviewId(null);
    }
  };

  useEffect(() => {
    if (!productId && !workshopId) return;
    let cancelled = false;
    setIsLoading(true);
    ordersApi
      .getReviews({ product_id: productId, workshop_id: workshopId })
      .then((res) => {
        if (!cancelled && res.success && Array.isArray(res.data)) {
          setReviews(res.data);
          setCurrentPage(1);
        }
      })
      .catch(() => {
        if (!cancelled) setReviews([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productId, workshopId]);

  const totalCount = isLoading ? (reviewCount || 0) : reviews.length;
  const computedAvg = useMemo(() => {
    if (isLoading) return averageRating ?? null;
    if (reviews.length > 0) {
      const sum = reviews.reduce((acc, r) => acc + Number(r.rating || 0), 0);
      return sum / reviews.length;
    }
    return null;
  }, [reviews, averageRating, isLoading]);

  const distribution = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0];
    reviews.forEach((r) => {
      const star = Math.min(5, Math.max(1, Math.round(Number(r.rating || 0))));
      counts[star] += 1;
    });
    return [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: counts[star],
      pct: reviews.length > 0 ? Math.round((counts[star] / reviews.length) * 100) : 0,
    }));
  }, [reviews]);

  return (
    <section
      id="lc-reviews-section"
      style={{
        padding: '44px 0',
        borderTop: '1px solid rgba(230, 216, 197, 0.7)',
        background: '#FCF9F3',
      }}
    >
      <div style={{ maxWidth: 1200, margin: '0 auto', padding: '0 24px' }}>
        <div
          style={{
            marginBottom: 24,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                letterSpacing: '0.12em',
                color: '#984628',
                textTransform: 'uppercase',
                marginBottom: 6,
              }}
            >
              {eyebrow}
            </div>
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--font-heading)',
                fontSize: 28,
                color: '#002720',
              }}
            >
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('lc:open-profile-tab', {
                  detail: { tab: workshopId ? 'workshops' : 'orders' },
                })
              );
            }}
            style={{
              background: '#FFFFFF',
              color: '#002720',
              border: '1px solid rgba(0, 39, 32, 0.25)',
              borderRadius: 10,
              padding: '9px 16px',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            ★ Viết đánh giá từ {workshopId ? 'lịch sử Workshop' : 'đơn hàng đã mua'}
          </button>
        </div>

        {feedbackMsg && (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 14px',
              borderRadius: 10,
              background: '#EDF5F1',
              color: '#15573E',
              fontSize: 13.5,
              fontWeight: 600,
            }}
          >
            {feedbackMsg}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(240px, 310px) 1fr',
            gap: 24,
            alignItems: 'start',
          }}
        >
          {/* Left Summary Box */}
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: 16,
              padding: 22,
              border: '1px solid rgba(230, 216, 197, 0.85)',
              boxShadow: '0 2px 10px rgba(0, 39, 32, 0.04)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <span
                style={{
                  fontSize: 42,
                  fontWeight: 800,
                  color: '#002720',
                  lineHeight: 1,
                }}
              >
                {computedAvg !== null ? computedAvg.toFixed(1) : '—'}
              </span>
              <span style={{ fontSize: 15, color: '#717976', fontWeight: 600 }}>/ 5.0</span>
            </div>

            <div style={{ display: 'flex', gap: 3, marginTop: 8, color: '#C98A2E' }}>
              {[1, 2, 3, 4, 5].map((s) => (
                <svg
                  key={s}
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill={computedAvg !== null && s <= Math.round(computedAvg) ? 'currentColor' : 'none'}
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                </svg>
              ))}
            </div>

            <div style={{ fontSize: 13, color: '#5D6663', marginTop: 6 }}>
              {totalCount > 0 ? `${totalCount} đánh giá đã xác thực` : 'Chưa có đánh giá nào'}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 16 }}>
              {distribution.map((row) => (
                <div
                  key={row.star}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#414846' }}
                >
                  <span style={{ width: 28, fontWeight: 600 }}>{row.star} ★</span>
                  <div
                    style={{
                      flex: 1,
                      height: 7,
                      borderRadius: 999,
                      background: '#F2ECE1',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${row.pct}%`,
                        height: '100%',
                        background: '#984628',
                        borderRadius: 999,
                      }}
                    />
                  </div>
                  <span style={{ width: 24, textAlign: 'right', color: '#717976' }}>{row.count}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right Reviews List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {isLoading ? (
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: 16,
                  padding: 24,
                  border: '1px solid rgba(230, 216, 197, 0.85)',
                  color: '#717976',
                  fontSize: 14,
                }}
              >
                Đang tải danh sách đánh giá...
              </div>
            ) : reviews.length === 0 ? (
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: 16,
                  padding: 28,
                  border: '1px dashed rgba(230, 216, 197, 0.95)',
                  color: '#5D6663',
                  fontSize: 14,
                  lineHeight: 1.6,
                }}
              >
                {emptyHint}
              </div>
            ) : (() => {
              const totalReviewPages = Math.max(1, Math.ceil(reviews.length / REVIEW_PAGE_SIZE));
              const safeReviewPage = Math.min(currentPage, totalReviewPages);
              const pagedReviews = reviews.slice(
                (safeReviewPage - 1) * REVIEW_PAGE_SIZE,
                safeReviewPage * REVIEW_PAGE_SIZE
              );
              return (
              <>
              {pagedReviews.map((rev) => (
                <article
                  key={rev.review_id}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: 16,
                    padding: 20,
                    border: '1px solid rgba(230, 216, 197, 0.85)',
                    boxShadow: '0 2px 8px rgba(0, 39, 32, 0.03)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {rev.user_avatar ? (
                        <img
                          src={rev.user_avatar}
                          alt={rev.user_name}
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            objectFit: 'cover',
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            background: '#002720',
                            color: '#FCF9F3',
                            fontSize: 12.5,
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {getInitials(rev.user_name)}
                        </div>
                      )}
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14, color: '#002720' }}>
                          {rev.user_name || 'Khách hàng LocalCraft'}
                        </div>
                        <div style={{ fontSize: 12, color: '#717976' }}>
                          {formatDateVN(rev.created_at)} · Đã xác thực
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 2, color: '#C98A2E' }}>
                      {[1, 2, 3, 4, 5].map((s) => (
                        <svg
                          key={s}
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill={s <= rev.rating ? 'currentColor' : 'none'}
                          stroke="currentColor"
                          strokeWidth="1.8"
                        >
                          <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                        </svg>
                      ))}
                    </div>
                  </div>

                  {editingReviewId === rev.review_id ? (
                    <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', gap: 4 }}>
                        {[1, 2, 3, 4, 5].map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setEditRating(s)}
                            style={{
                              background: 'none',
                              border: 'none',
                              cursor: 'pointer',
                              fontSize: 20,
                              color: s <= editRating ? '#C98A2E' : '#D5D2CA',
                              padding: 2,
                            }}
                          >
                            ★
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="Tiêu đề ngắn..."
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          border: '1px solid #D5CEC2',
                          fontSize: 13.5,
                        }}
                      />
                      <textarea
                        rows={3}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        placeholder="Nội dung cảm nhận..."
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          border: '1px solid #D5CEC2',
                          fontSize: 13.5,
                        }}
                      />
                      <div className="rm-photo-strip">
                        {editImageUrls.map((url, idx) => (
                          <div key={`${url}-${idx}`} className="rm-photo-thumb">
                            <img src={url} alt={`Ảnh đánh giá ${idx + 1}`} />
                            <button
                              type="button"
                              className="rm-photo-remove"
                              aria-label="Xóa ảnh"
                              onClick={() =>
                                setEditImageUrls((prev) => prev.filter((_, i) => i !== idx))
                              }
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        {editImageUrls.length < MAX_EDIT_PHOTOS && (
                          <>
                            <input
                              ref={editFileInputRef}
                              type="file"
                              accept="image/*"
                              multiple
                              style={{ display: 'none' }}
                              onChange={(e) => handleUploadEditPhotos(e.target.files)}
                            />
                            <button
                              type="button"
                              className="rm-upload-tile"
                              disabled={isUploadingEditPhotos}
                              onClick={() => editFileInputRef.current?.click()}
                            >
                              <span>{isUploadingEditPhotos ? 'Đang tải...' : '+ Thêm ảnh'}</span>
                            </button>
                          </>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          disabled={isSavingEdit}
                          onClick={() => setEditingReviewId(null)}
                          style={{
                            padding: '6px 14px',
                            borderRadius: 8,
                            border: '1px solid #D5CEC2',
                            background: '#fff',
                            fontSize: 12.5,
                            cursor: 'pointer',
                          }}
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          disabled={isSavingEdit}
                          onClick={() => handleSaveEdit(rev.review_id)}
                          style={{
                            padding: '6px 14px',
                            borderRadius: 8,
                            border: 'none',
                            background: '#002720',
                            color: '#fff',
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {isSavingEdit ? 'Đang lưu...' : 'Lưu chỉnh sửa'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {rev.title && (
                        <h4
                          style={{
                            margin: '12px 0 6px',
                            fontSize: 15,
                            fontWeight: 700,
                            color: '#002720',
                          }}
                        >
                          {rev.title}
                        </h4>
                      )}

                      {rev.content && (
                        <p
                          style={{
                            margin: rev.title ? 0 : '10px 0 0',
                            fontSize: 14,
                            lineHeight: 1.6,
                            color: '#414846',
                          }}
                        >
                          {rev.content}
                        </p>
                      )}

                      {Array.isArray(rev.image_urls) && rev.image_urls.length > 0 && (
                        <div className="rm-list-photos">
                          {rev.image_urls.map((url, idx) => (
                            <button
                              key={`${rev.review_id}-img-${idx}`}
                              type="button"
                              className="rm-list-photo-btn"
                              aria-label={`Xem ảnh đánh giá ${idx + 1}`}
                              onClick={() => setPreviewPhotoUrl(url)}
                            >
                              <img src={url} alt={`Ảnh đánh giá ${idx + 1}`} loading="lazy" />
                            </button>
                          ))}
                        </div>
                      )}

                      {rev.reply_content && (
                        <div
                          style={{
                            marginTop: 12,
                            padding: '11px 14px',
                            borderRadius: 12,
                            background: '#faf7f1',
                            borderLeft: '3px solid #002720',
                            border: '1px solid #ece4d6',
                            borderLeftWidth: 3,
                            borderLeftColor: '#002720',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                              marginBottom: 4,
                              fontSize: 12,
                              fontWeight: 700,
                              color: '#002720',
                            }}
                          >
                            <span>🏛️ Phản hồi từ {rev.replied_by_name || 'Làng nghề'}</span>
                            {rev.replied_at && (
                              <span style={{ fontWeight: 500, color: '#717976', fontSize: 11 }}>
                                {new Date(rev.replied_at).toLocaleDateString('vi-VN')}
                              </span>
                            )}
                          </div>
                          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: '#3b4441' }}>
                            {rev.reply_content}
                          </p>
                        </div>
                      )}

                      {currentUserId && rev.user === currentUserId && (
                        <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(rev)}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: '#002720',
                              fontSize: 12.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              padding: 0,
                              textDecoration: 'underline',
                            }}
                          >
                            Chỉnh sửa
                          </button>
                          <button
                            type="button"
                            disabled={deletingReviewId === rev.review_id}
                            onClick={() => handleDeleteReview(rev.review_id)}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: '#984628',
                              fontSize: 12.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              padding: 0,
                              textDecoration: 'underline',
                            }}
                          >
                            {deletingReviewId === rev.review_id ? 'Đang xóa...' : 'Xóa đánh giá'}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </article>
              ))}
              <Pagination
                currentPage={safeReviewPage}
                totalItems={reviews.length}
                pageSize={REVIEW_PAGE_SIZE}
                itemLabel="đánh giá"
                compact
                onPageChange={(page) => {
                  setCurrentPage(page);
                  document.getElementById('lc-reviews-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
              />
              </>
              );
            })()}
          </div>
        </div>
      </div>

      {previewPhotoUrl && (
        <div
          className="rm-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh đánh giá"
          onClick={() => setPreviewPhotoUrl(null)}
        >
          <div className="rm-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <img src={previewPhotoUrl} alt="Ảnh đánh giá phóng to" className="rm-lightbox-img" />
            <button
              type="button"
              className="rm-lightbox-close"
              aria-label="Đóng ảnh"
              onClick={() => setPreviewPhotoUrl(null)}
            >
              ×
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

export default ReviewListSection;
