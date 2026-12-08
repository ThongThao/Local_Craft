import React, { useEffect, useRef, useState } from 'react';
import Modal from '@/components/ui/Modal';
import { ReviewDto, uploadApi } from '@/services/api';

export interface ReviewModalProductOption {
  productId: number;
  name: string;
  variant?: string;
  image?: string | null;
}

export interface ReviewModalSubmitPayload {
  productId?: number;
  rating: number;
  title: string;
  content: string;
  image_urls: string[];
}

export interface ReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'product' | 'workshop';
  targetTitle: string;
  targetSubtitle?: string;
  targetImage?: string | null;
  productOptions?: ReviewModalProductOption[];
  initialProductId?: number;
  isSubmitting?: boolean;
  onSubmit?: (payload: ReviewModalSubmitPayload) => Promise<void>;
  /** View / Edit mode for already submitted review(s) */
  isViewMode?: boolean;
  existingReviews?: ReviewDto[];
  isLoadingExisting?: boolean;
  onUpdateReview?: (
    reviewId: number,
    payload: { rating: number; title: string; content: string; image_urls: string[] }
  ) => Promise<ReviewDto | void>;
  onDeleteReview?: (reviewId: number, review: ReviewDto) => Promise<void>;
}

const RATING_LABELS: Record<number, { label: string; hint: string }> = {
  1: { label: 'Rất chưa hài lòng', hint: 'Hãy chia sẻ để làng nghề cải thiện ngay' },
  2: { label: 'Chưa hài lòng', hint: 'Có điểm nào chưa như mong đợi của bạn?' },
  3: { label: 'Bình thường', hint: 'Trải nghiệm ổn, có thể hoàn thiện thêm' },
  4: { label: 'Hài lòng', hint: 'Chất lượng tốt và đáng trải nghiệm' },
  5: { label: 'Tuyệt vời · Xuất sắc!', hint: 'Cảm ơn bạn đã lan tỏa tinh hoa di sản Việt' },
};

const QUICK_TAGS: Record<'product' | 'workshop', string[]> = {
  product: [
    'Tinh xảo thủ công',
    'Đóng gói cẩn thận',
    'Đúng như mô tả',
    'Giao hàng nhanh',
    'Đáng sưu tầm',
  ],
  workshop: [
    'Nghệ nhân tận tâm',
    'Không gian đậm chất di sản',
    'Dễ làm & thú vị',
    'Thành phẩm mang về đẹp',
    'Rất đáng trải nghiệm',
  ],
};

const FALLBACK_IMG =
  'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=300&q=80';

const MAX_IMAGES = 5;
const EMPTY_PRODUCT_OPTIONS: ReviewModalProductOption[] = [];
const EMPTY_REVIEWS: ReviewDto[] = [];

const formatReviewDateVN = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export const ReviewModal: React.FC<ReviewModalProps> = ({
  isOpen,
  onClose,
  mode,
  targetTitle,
  targetSubtitle,
  targetImage,
  productOptions = EMPTY_PRODUCT_OPTIONS,
  initialProductId,
  isSubmitting = false,
  onSubmit,
  isViewMode = false,
  existingReviews = EMPTY_REVIEWS,
  isLoadingExisting = false,
  onUpdateReview,
  onDeleteReview,
}) => {
  const firstProductId = initialProductId || productOptions[0]?.productId || 0;
  const [selectedProductId, setSelectedProductId] = useState<number>(firstProductId);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);

  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [title, setTitle] = useState<string>('');
  const [content, setContent] = useState<string>('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setSelectedProductId(firstProductId);
      setIsEditing(false);
      setConfirmDelete(false);
      setPreviewPhotoUrl(null);
      setRating(5);
      setHoverRating(0);
      setTitle('');
      setContent('');
      setImageUrls([]);
      setLocalError(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, firstProductId]);

  // Keep selectedProductId valid if productOptions shrinks (e.g., after deleting one review in multi-product order)
  useEffect(() => {
    if (isOpen && mode === 'product' && productOptions.length > 0) {
      const stillExists = productOptions.some((p) => p.productId === selectedProductId);
      if (!stillExists) {
        setSelectedProductId(productOptions[0].productId);
        setIsEditing(false);
        setConfirmDelete(false);
      }
    }
  }, [isOpen, mode, productOptions, selectedProductId]);

  const activeProductOption =
    mode === 'product' && productOptions.length > 0
      ? productOptions.find((p) => p.productId === selectedProductId) || productOptions[0]
      : null;

  const activeExistingReview: ReviewDto | null = isViewMode
    ? mode === 'product'
      ? existingReviews.find((r) => r.product === (activeProductOption?.productId ?? selectedProductId)) ||
        existingReviews[0] ||
        null
      : existingReviews[0] || null
    : null;

  const displayTitle = activeProductOption ? activeProductOption.name : targetTitle;
  const displaySubtitle = activeProductOption?.variant
    ? `${activeProductOption.variant}${targetSubtitle ? ` · ${targetSubtitle}` : ''}`
    : targetSubtitle;
  const displayImage = activeProductOption?.image || targetImage || FALLBACK_IMG;

  const activeRating = hoverRating || rating;
  const ratingMeta = RATING_LABELS[activeRating] || RATING_LABELS[5];

  const handleEnterEditMode = () => {
    if (!activeExistingReview) return;
    setRating(activeExistingReview.rating || 5);
    setHoverRating(0);
    setTitle(activeExistingReview.title || '');
    setContent(activeExistingReview.content || '');
    setImageUrls(
      Array.isArray(activeExistingReview.image_urls) ? [...activeExistingReview.image_urls] : []
    );
    setLocalError(null);
    setConfirmDelete(false);
    setIsEditing(true);
  };

  const handleQuickTagClick = (tag: string) => {
    setLocalError(null);
    const normalizedTag = tag.toLowerCase();
    const alreadyUsed = content.toLowerCase().includes(normalizedTag);

    if (alreadyUsed) {
      setContent((prev) => {
        const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return prev
          .replace(new RegExp(`(?:^|\\.\\s*)${escaped}\\.?`, 'gi'), '')
          .replace(/^\s*[.,;]\s*/, '')
          .replace(/\s{2,}/g, ' ')
          .trim();
      });
      if (title.trim().toLowerCase() === normalizedTag) {
        setTitle('');
      }
      return;
    }

    setContent((prev) => {
      const cleaned = prev.trim().replace(/\.+$/, '');
      return cleaned ? `${cleaned}. ${tag}.` : `${tag}.`;
    });
    if (!title.trim()) {
      setTitle(tag);
    }
  };

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = MAX_IMAGES - imageUrls.length;
    if (remainingSlots <= 0) {
      setLocalError(`Bạn chỉ có thể tải tối đa ${MAX_IMAGES} ảnh cho mỗi đánh giá.`);
      return;
    }

    const filesToUpload = files.slice(0, remainingSlots);
    const invalidFile = filesToUpload.find(
      (f) => !f.type.startsWith('image/') || f.size > 10 * 1024 * 1024
    );
    if (invalidFile) {
      setLocalError('Chỉ hỗ trợ tệp ảnh (JPG, PNG, WEBP) dung lượng dưới 10MB.');
      return;
    }

    setLocalError(null);
    setIsUploading(true);
    try {
      const uploaded: string[] = [];
      for (const file of filesToUpload) {
        const res = await uploadApi.uploadImage(file, 'localcraft/reviews');
        const url = res.data?.secure_url || res.data?.url;
        if (res.success && url) {
          uploaded.push(url);
        }
      }
      if (uploaded.length > 0) {
        setImageUrls((prev) => [...prev, ...uploaded].slice(0, MAX_IMAGES));
      } else {
        setLocalError('Không thể tải ảnh lên. Vui lòng thử lại.');
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Lỗi tải ảnh lên máy chủ. Vui lòng thử lại.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveImage = (url: string) => {
    setImageUrls((prev) => prev.filter((item) => item !== url));
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploading || isSubmitting) return;
    if (!content.trim() || content.trim().length < 5) {
      setLocalError('Vui lòng chia sẻ cảm nhận tối thiểu 5 ký tự.');
      return;
    }

    if (isViewMode && isEditing) {
      if (!activeExistingReview || !onUpdateReview) return;
      setLocalError(null);
      await onUpdateReview(activeExistingReview.review_id, {
        rating,
        title: title.trim() || ratingMeta.label,
        content: content.trim(),
        image_urls: imageUrls,
      });
      setIsEditing(false);
      return;
    }

    if (mode === 'product' && productOptions.length > 0 && !selectedProductId) {
      setLocalError('Vui lòng chọn sản phẩm cần đánh giá.');
      return;
    }
    setLocalError(null);
    await onSubmit?.({
      productId: mode === 'product' ? selectedProductId : undefined,
      rating,
      title: title.trim() || ratingMeta.label,
      content: content.trim(),
      image_urls: imageUrls,
    });
  };

  const handleConfirmDelete = async () => {
    if (!activeExistingReview || !onDeleteReview || isDeleting) return;
    setIsDeleting(true);
    try {
      await onDeleteReview(activeExistingReview.review_id, activeExistingReview);
      setConfirmDelete(false);
      setIsEditing(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const modalTitle = isViewMode
    ? isEditing
      ? 'Chỉnh sửa đánh giá của bạn'
      : mode === 'product'
        ? 'Đánh giá tác phẩm của bạn'
        : 'Đánh giá trải nghiệm của bạn'
    : mode === 'product'
      ? 'Đánh giá tác phẩm thủ công'
      : 'Đánh giá trải nghiệm Workshop';

  const isEdited =
    activeExistingReview?.updated_at &&
    activeExistingReview?.created_at &&
    Math.abs(
      new Date(activeExistingReview.updated_at).getTime() -
        new Date(activeExistingReview.created_at).getTime()
    ) > 60_000;

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={() => !isSubmitting && !isUploading && !isDeleting && onClose()}
        title={modalTitle}
        maxWidth="580px"
      >
        <div className="rm-form">
          {/* 1. Target Preview Card */}
          <div className="rm-target-card">
            <img src={displayImage} alt={displayTitle} className="rm-target-thumb" />
            <div className="rm-target-info">
              <span className="rm-target-eyebrow">
                {mode === 'product' ? 'Tác phẩm đã nhận hàng' : 'Workshop đã hoàn thành'}
              </span>
              <h4 className="rm-target-title">{displayTitle}</h4>
              {displaySubtitle && <p className="rm-target-sub">{displaySubtitle}</p>}
            </div>
          </div>

          {/* Multi-product selector if order has > 1 products */}
          {mode === 'product' && productOptions.length > 1 && (
            <div className="rm-field">
              <label className="rm-label">
                {isViewMode ? 'Chọn tác phẩm muốn xem đánh giá' : 'Chọn tác phẩm muốn đánh giá'}
              </label>
              <div className="rm-product-pills">
                {productOptions.map((opt) => {
                  const active = opt.productId === selectedProductId;
                  return (
                    <button
                      key={opt.productId}
                      type="button"
                      className={`rm-product-pill ${active ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedProductId(opt.productId);
                        if (isViewMode) {
                          setIsEditing(false);
                          setConfirmDelete(false);
                        }
                      }}
                    >
                      {opt.image && <img src={opt.image} alt={opt.name} />}
                      <span>{opt.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* =============== VIEW EXISTING REVIEW MODE =============== */}
          {isViewMode && !isEditing ? (
            <>
              {isLoadingExisting ? (
                <div className="rm-view-empty">Đang tải nội dung đánh giá của bạn...</div>
              ) : !activeExistingReview ? (
                <div className="rm-view-empty">
                  Không tìm thấy nội dung đánh giá cho mục này.
                </div>
              ) : (
                <div className="rm-view-card">
                  <div className="rm-view-rating-row">
                    <div className="rm-view-stars-group">
                      <div className="rm-view-stars" aria-label={`${activeExistingReview.rating} sao`}>
                        {[1, 2, 3, 4, 5].map((s) => (
                          <svg
                            key={s}
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill={s <= activeExistingReview.rating ? '#D99324' : '#E2DBD0'}
                            stroke={s <= activeExistingReview.rating ? '#D99324' : '#D5CCC0'}
                            strokeWidth="1.2"
                          >
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                          </svg>
                        ))}
                      </div>
                      <span className="rm-view-rating-badge">
                        {(RATING_LABELS[activeExistingReview.rating] || RATING_LABELS[5]).label}
                      </span>
                    </div>

                    <span className="rm-view-date">
                      {formatReviewDateVN(activeExistingReview.created_at)}
                      {isEdited ? ' · Đã chỉnh sửa' : ''}
                    </span>
                  </div>

                  {activeExistingReview.title && (
                    <h4 className="rm-view-title">{activeExistingReview.title}</h4>
                  )}

                  {activeExistingReview.content && (
                    <p className="rm-view-content">{activeExistingReview.content}</p>
                  )}

                  {Array.isArray(activeExistingReview.image_urls) &&
                    activeExistingReview.image_urls.length > 0 && (
                      <div className="rm-list-photos">
                        {activeExistingReview.image_urls.map((url, idx) => (
                          <button
                            key={`${activeExistingReview.review_id}-view-img-${idx}`}
                            type="button"
                            className="rm-list-photo-btn"
                            aria-label={`Xem ảnh đánh giá ${idx + 1}`}
                            onClick={() => setPreviewPhotoUrl(url)}
                          >
                            <img src={url} alt={`Ảnh đánh giá ${idx + 1}`} />
                          </button>
                        ))}
                      </div>
                    )}
                </div>
              )}

              <div className="rm-footer-between">
                {activeExistingReview && onDeleteReview && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {confirmDelete ? (
                      <>
                        <button
                          type="button"
                          className="rm-btn danger-solid"
                          disabled={isDeleting}
                          onClick={handleConfirmDelete}
                        >
                          {isDeleting ? 'Đang xóa...' : 'Xác nhận xóa?'}
                        </button>
                        <button
                          type="button"
                          className="rm-btn outline"
                          style={{ padding: '0 12px', fontSize: 12.5 }}
                          disabled={isDeleting}
                          onClick={() => setConfirmDelete(false)}
                        >
                          Giữ lại
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="rm-btn danger-ghost"
                        disabled={isDeleting}
                        onClick={() => setConfirmDelete(true)}
                      >
                        Xóa đánh giá
                      </button>
                    )}
                  </div>
                )}

                <div className="rm-footer-right">
                  <button
                    type="button"
                    className="rm-btn outline"
                    disabled={isDeleting}
                    onClick={onClose}
                  >
                    Đóng
                  </button>
                  {activeExistingReview && onUpdateReview && (
                    <button
                      type="button"
                      className="rm-btn primary"
                      disabled={isDeleting}
                      onClick={handleEnterEditMode}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                      </svg>
                      <span>Chỉnh sửa đánh giá</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* =============== CREATE OR EDIT REVIEW FORM =============== */
            <form onSubmit={handleFormSubmit} className="rm-form">
              {/* 2. Interactive Star Rating Stage */}
              <div className="rm-star-stage">
                <div className="rm-stars-row" role="radiogroup" aria-label="Chọn số sao đánh giá">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const filled = star <= activeRating;
                    return (
                      <button
                        key={star}
                        type="button"
                        role="radio"
                        aria-checked={rating === star}
                        aria-label={`${star} sao`}
                        className={`rm-star-btn ${filled ? 'filled' : ''}`}
                        onMouseEnter={() => setHoverRating(star)}
                        onMouseLeave={() => setHoverRating(0)}
                        onClick={() => setRating(star)}
                      >
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.4">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                      </button>
                    );
                  })}
                </div>
                <div className="rm-rating-label">{ratingMeta.label}</div>
                <div className="rm-rating-hint">{ratingMeta.hint}</div>
              </div>

              {/* 3. Quick Tag Helpers */}
              <div className="rm-field">
                <span className="rm-label">Gợi ý nhanh</span>
                <div className="rm-quick-tags">
                  {QUICK_TAGS[mode].map((tag) => {
                    const used = content.toLowerCase().includes(tag.toLowerCase());
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`rm-quick-tag ${used ? 'used' : ''}`}
                        onClick={() => handleQuickTagClick(tag)}
                      >
                        <span>{used ? '✓' : '+'}</span>
                        <span>{tag}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Title & Content */}
              <div className="rm-field">
                <label htmlFor="rm-title-input" className="rm-label">
                  Tiêu đề ngắn gọn <span className="rm-label-opt">(tùy chọn)</span>
                </label>
                <input
                  id="rm-title-input"
                  type="text"
                  maxLength={120}
                  className="rm-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    mode === 'product'
                      ? 'VD: Nước men tinh xảo, đóng gói rất kỹ!'
                      : 'VD: Buổi thực hành tuyệt vời cùng nghệ nhân!'
                  }
                />
              </div>

              <div className="rm-field">
                <div className="rm-label-row">
                  <label htmlFor="rm-content-input" className="rm-label">
                    Cảm nhận chi tiết <span className="rm-req">*</span>
                  </label>
                  <span className="rm-char-count">{content.length}/500</span>
                </div>
                <textarea
                  id="rm-content-input"
                  rows={3}
                  maxLength={500}
                  required
                  className="rm-textarea"
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    if (localError) setLocalError(null);
                  }}
                  placeholder={
                    mode === 'product'
                      ? 'Chia sẻ cảm nhận về chất liệu, đường nét thủ công, đóng gói và độ hoàn thiện...'
                      : 'Chia sẻ cảm nhận về hướng dẫn của nghệ nhân, không gian xưởng và thành phẩm của bạn...'
                  }
                />
              </div>

              {/* 5. Photo Upload Section */}
              <div className="rm-field">
                <div className="rm-label-row">
                  <span className="rm-label">
                    Hình ảnh thực tế <span className="rm-label-opt">(tối đa {MAX_IMAGES} ảnh)</span>
                  </span>
                  <span className="rm-char-count">
                    {imageUrls.length}/{MAX_IMAGES} ảnh
                  </span>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleSelectFiles}
                  style={{ display: 'none' }}
                />

                <div className="rm-photo-strip">
                  {imageUrls.map((url) => (
                    <div key={url} className="rm-photo-thumb">
                      <img src={url} alt="Ảnh đánh giá" />
                      <button
                        type="button"
                        className="rm-photo-remove"
                        onClick={() => handleRemoveImage(url)}
                        aria-label="Xóa ảnh này"
                        title="Xóa ảnh"
                      >
                        ×
                      </button>
                    </div>
                  ))}

                  {imageUrls.length < MAX_IMAGES && (
                    <button
                      type="button"
                      className={`rm-upload-tile ${isUploading ? 'uploading' : ''}`}
                      disabled={isUploading}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                        <circle cx="12" cy="13" r="4" />
                      </svg>
                      <span>{isUploading ? 'Đang tải...' : 'Tải ảnh lên'}</span>
                    </button>
                  )}
                </div>
              </div>

              {localError && (
                <div className="rm-error-banner" role="alert">
                  {localError}
                </div>
              )}

              {/* 6. Footer Actions */}
              <div className="rm-footer">
                <button
                  type="button"
                  className="rm-btn outline"
                  disabled={isSubmitting || isUploading}
                  onClick={() => {
                    if (isViewMode && isEditing) {
                      setIsEditing(false);
                      setLocalError(null);
                    } else {
                      onClose();
                    }
                  }}
                >
                  {isViewMode && isEditing ? 'Hủy chỉnh sửa' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  className="rm-btn primary"
                  disabled={isSubmitting || isUploading}
                >
                  <span>
                    {isUploading
                      ? 'Đang tải ảnh...'
                      : isSubmitting
                        ? isEditing
                          ? 'Đang lưu...'
                          : 'Đang gửi đánh giá...'
                        : isEditing
                          ? 'Lưu thay đổi'
                          : '★ Gửi đánh giá'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </Modal>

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
    </>
  );
};

export default ReviewModal;
