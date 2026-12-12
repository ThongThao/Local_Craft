import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdminProductDetailDto,
  AdminProductModerationAction,
  AdminProductStatusCode,
  adminApi,
} from '@/services/api';

interface AdminProductDetailScreenProps {
  productId: number;
  onBack: () => void;
  onDataChanged: () => void;
  onShowToast: (msg: string) => void;
}

const STATUS_META: Record<AdminProductStatusCode, { label: string; cls: string }> = {
  PENDING: { label: 'Chờ kiểm duyệt', cls: 'pending' },
  APPROVED: { label: 'Đang hiển thị công khai', cls: 'approved' },
  REJECTED: { label: 'Đã từ chối', cls: 'rejected' },
  HIDDEN: { label: 'Đang tạm ẩn', cls: 'hidden' },
  DRAFT: { label: 'Bản nháp', cls: 'draft' },
};

const QUICK_REJECTION_REASONS = [
  'Hình ảnh sản phẩm mờ, thiếu sáng hoặc chưa rõ chi tiết thủ công.',
  'Mô tả chưa nêu rõ chất liệu, kích thước và quy trình chế tác.',
  'Giá bán hoặc thông tin biến thể/tồn kho chưa nhất quán.',
  'Nội dung hoặc hình ảnh không phù hợp tiêu chuẩn di sản LocalCraft.',
];

const formatVND = (val?: number | null): string =>
  `${Math.round(Number(val || 0)).toLocaleString('vi-VN')} ₫`;

const formatDateTimeVN = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const AdminProductDetailScreen: React.FC<AdminProductDetailScreenProps> = ({
  productId,
  onBack,
  onDataChanged,
  onShowToast,
}) => {
  const [product, setProduct] = useState<AdminProductDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeImageUrl, setActiveImageUrl] = useState<string | null>(null);
  const [moderationNote, setModerationNote] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const fetchDetail = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await adminApi.getProductDetail(productId);
      if (res.success && res.data) {
        setProduct(res.data);
        setModerationNote(res.data.moderation_note || '');
        const first = res.data.cover_image_url || res.data.images?.[0]?.image_url || null;
        setActiveImageUrl(first);
      } else {
        setLoadError(res.message || 'Không thể tải thông tin chi tiết tác phẩm.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Lỗi kết nối khi tải chi tiết tác phẩm.');
    } finally {
      setIsLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    fetchDetail();
  }, [fetchDetail]);

  const galleryImages = useMemo(() => {
    if (!product) return [];
    const urls: string[] = [];
    if (product.cover_image_url) urls.push(product.cover_image_url);
    for (const img of product.images || []) {
      if (img.image_url && !urls.includes(img.image_url)) {
        urls.push(img.image_url);
      }
    }
    return urls;
  }, [product]);

  const handleAction = async (action: AdminProductModerationAction) => {
    if (!product) return;
    const note = moderationNote.trim();
    if (action === 'REJECT' && note.length < 5) {
      setActionError('Vui lòng nhập lý do từ chối cụ thể (tối thiểu 5 ký tự) để làng nghề chỉnh sửa.');
      return;
    }

    const confirmMsg =
      action === 'APPROVE'
        ? `Xác nhận phê duyệt và hiển thị công khai tác phẩm "${product.product_name}"?`
        : action === 'REJECT'
        ? `Xác nhận từ chối tác phẩm "${product.product_name}" và gửi ghi chú tới làng nghề?`
        : action === 'HIDE'
        ? `Xác nhận tạm ẩn tác phẩm "${product.product_name}" khỏi danh mục công khai?`
        : `Xác nhận khôi phục hiển thị công khai tác phẩm "${product.product_name}"?`;

    if (!window.confirm(confirmMsg)) return;

    setActionError(null);
    setIsSubmitting(true);
    try {
      const res = await adminApi.moderateProduct(product.product_id, action, note || undefined);
      if (res.success && res.data) {
        setProduct(res.data);
        setModerationNote(res.data.moderation_note || '');
        onShowToast(res.message || 'Đã cập nhật trạng thái kiểm duyệt sản phẩm.');
        onDataChanged();
      } else {
        setActionError(res.message || 'Không thể cập nhật trạng thái kiểm duyệt.');
      }
    } catch (err: any) {
      setActionError(err?.message || 'Đã xảy ra lỗi khi cập nhật trạng thái kiểm duyệt.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="adm-prd-detail-page">
        <div className="adm-vd-topbar">
          <button type="button" className="adm-vd-back-btn" onClick={onBack}>
            ← Quay lại danh sách sản phẩm
          </button>
        </div>
        <div className="adm-prd-detail-card">
          <div className="adm-prd-empty">Đang tải toàn bộ chi tiết tác phẩm thủ công...</div>
        </div>
      </div>
    );
  }

  if (loadError || !product) {
    return (
      <div className="adm-prd-detail-page">
        <div className="adm-vd-topbar">
          <button type="button" className="adm-vd-back-btn" onClick={onBack}>
            ← Quay lại danh sách sản phẩm
          </button>
        </div>
        <div className="adm-prd-detail-card">
          <div className="adm-prd-empty">
            <p style={{ color: '#b42318', fontWeight: 700, marginBottom: 12 }}>
              {loadError || 'Không tìm thấy sản phẩm.'}
            </p>
            <button type="button" className="adm-prd-btn approve" onClick={fetchDetail}>
              Thử tải lại
            </button>
          </div>
        </div>
      </div>
    );
  }

  const st = STATUS_META[product.status] || { label: product.status, cls: 'draft' };
  const priceDisplay =
    product.min_price !== product.max_price
      ? `${formatVND(product.min_price)} – ${formatVND(product.max_price)}`
      : formatVND(product.base_price);

  return (
    <div className="adm-prd-detail-page">
      {/* 1. Top Navigation Bar (same pattern as AdminVillageDetailScreen) */}
      <div className="adm-vd-topbar">
        <div className="adm-vd-topbar-left">
          <button type="button" className="adm-vd-back-btn" onClick={onBack}>
            ← Quay lại danh sách sản phẩm
          </button>
          <span className="adm-vd-crumb-id">Sản phẩm #{product.product_id}</span>
          <span className={`adm-prd-status-pill ${st.cls}`}>
            <span className="dot" />
            {st.label}
          </span>
        </div>

        <div className="adm-vd-topbar-actions">
          <button
            type="button"
            className="adm-prd-btn inspect"
            onClick={fetchDetail}
            disabled={isSubmitting}
          >
            Làm mới dữ liệu
          </button>
        </div>
      </div>

      {/* 2. Editorial Heritage Hero Card */}
      <section className="adm-vd-hero">
        <div className="adm-vd-hero-cover">
          {product.cover_image_url ? (
            <img src={product.cover_image_url} alt={product.product_name} />
          ) : (
            <span>Chưa ảnh</span>
          )}
        </div>

        <div className="adm-vd-hero-body">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <span className="adm-prd-cat-chip">{product.category_name || 'Thủ công mỹ nghệ'}</span>
              <span style={{ fontSize: 12.5, color: '#64706c', fontWeight: 600 }}>
                Làng nghề: <strong style={{ color: '#002720' }}>{product.village_name}</strong>
                {product.village_province ? ` (${product.village_province})` : ''}
              </span>
            </div>

            <h2
              style={{
                margin: 0,
                fontFamily: "var(--font-heading, 'Plus Jakarta Sans', sans-serif)",
                fontSize: 24,
                fontWeight: 800,
                color: '#002720',
                lineHeight: 1.25,
              }}
            >
              {product.product_name}
            </h2>

            <div style={{ marginTop: 6, fontSize: 13, color: '#5c6763' }}>
              Slug: <code>{product.slug}</code> · Nghệ nhân:{' '}
              <strong style={{ color: '#002720' }}>{product.artisan_name || 'Chưa gán nghệ nhân'}</strong>
            </div>
          </div>

          <div className="adm-prd-hero-stats">
            <div className="adm-prd-hero-stat">
              <div className="adm-prd-hero-stat-label">Khoảng giá bán</div>
              <div className="adm-prd-hero-stat-val" style={{ color: '#984628' }}>
                {priceDisplay}
              </div>
            </div>
            <div className="adm-prd-hero-stat">
              <div className="adm-prd-hero-stat-label">Biến thể &amp; Tồn kho</div>
              <div className="adm-prd-hero-stat-val">
                {product.variants_count} biến thể · {product.total_available} sẵn sàng
              </div>
            </div>
            <div className="adm-prd-hero-stat">
              <div className="adm-prd-hero-stat-label">Đã bán &amp; Doanh thu</div>
              <div className="adm-prd-hero-stat-val">
                {product.sold_count} SP · {formatVND(product.revenue_total)}
              </div>
            </div>
            <div className="adm-prd-hero-stat">
              <div className="adm-prd-hero-stat-label">Đánh giá</div>
              <div className="adm-prd-hero-stat-val">
                {product.reviews_count > 0
                  ? `${product.average_rating} ★ (${product.reviews_count})`
                  : 'Chưa có'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {product.village_status !== 'ACTIVE' && (
        <div
          style={{
            padding: '13px 18px',
            borderRadius: 14,
            background: '#fff7ed',
            border: '1px solid #fed7aa',
            color: '#9a3412',
            fontSize: 13.5,
            fontWeight: 600,
          }}
        >
          ⚠ Làng nghề sở hữu "{product.village_name}" hiện đang ở trạng thái{' '}
          <strong>{product.village_status}</strong>. Hệ thống chỉ cho phép phê duyệt hiển thị công khai tác phẩm khi làng nghề đang hoạt động (ACTIVE).
        </div>
      )}

      {/* 3. Two-Column Full-Page Inspection Workspace */}
      <div className="adm-prd-detail-grid">
        {/* Left: Gallery, Description, Origin Info, Variants Table */}
        <div className="adm-prd-detail-main">
          {/* Gallery */}
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">
                Hình ảnh tác phẩm ({galleryImages.length})
              </h3>
            </div>
            <div className="adm-prd-detail-card-body">
              <div className="adm-prd-gallery-main" style={{ maxHeight: 420 }}>
                {activeImageUrl ? (
                  <img src={activeImageUrl} alt={product.product_name} />
                ) : (
                  <span style={{ color: '#8c9692', fontWeight: 600 }}>
                    Sản phẩm chưa có hình ảnh
                  </span>
                )}
              </div>
              {galleryImages.length > 1 && (
                <div className="adm-prd-gallery-thumbs">
                  {galleryImages.map((url, idx) => (
                    <button
                      key={url}
                      type="button"
                      className={`adm-prd-gallery-thumb ${activeImageUrl === url ? 'active' : ''}`}
                      onClick={() => setActiveImageUrl(url)}
                    >
                      <img src={url} alt={`Ảnh ${idx + 1}`} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Description */}
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">Mô tả chi tiết tác phẩm</h3>
            </div>
            <div className="adm-prd-detail-card-body">
              <p
                style={{
                  margin: 0,
                  fontSize: 14,
                  lineHeight: 1.75,
                  color: '#24312d',
                  whiteSpace: 'pre-line',
                }}
              >
                {product.description || 'Làng nghề chưa nhập mô tả chi tiết cho tác phẩm này.'}
              </p>
            </div>
          </div>

          {/* Origin & Metadata */}
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">Nguồn gốc chế tác &amp; Thông tin kỹ thuật</h3>
            </div>
            <div className="adm-prd-detail-card-body">
              <div className="adm-prd-kv-grid">
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Làng nghề sở hữu</div>
                  <div className="adm-prd-kv-val">
                    {product.village_name}
                    {product.village_province ? ` · ${product.village_province}` : ''}
                  </div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Nghệ nhân chế tác</div>
                  <div className="adm-prd-kv-val">
                    {product.artisan_name || 'Chưa gán nghệ nhân'}
                    {product.artisan_verification_status
                      ? ` (${product.artisan_verification_status})`
                      : ''}
                  </div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Danh mục sản phẩm</div>
                  <div className="adm-prd-kv-val">{product.category_name || '—'}</div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Giá niêm yết gốc</div>
                  <div className="adm-prd-kv-val" style={{ color: '#984628' }}>
                    {formatVND(product.base_price)}
                    {product.detail?.compare_at_price ? (
                      <span style={{ fontSize: 12, color: '#8a928f', textDecoration: 'line-through', marginLeft: 8 }}>
                        {formatVND(product.detail.compare_at_price)}
                      </span>
                    ) : null}
                  </div>
                </div>
                {product.detail?.heritage_code && (
                  <div className="adm-prd-kv-item">
                    <div className="adm-prd-kv-label">Mã di sản</div>
                    <div className="adm-prd-kv-val">{product.detail.heritage_code}</div>
                  </div>
                )}
                {product.detail?.shipping_note && (
                  <div className="adm-prd-kv-item">
                    <div className="adm-prd-kv-label">Vận chuyển &amp; Đóng gói</div>
                    <div className="adm-prd-kv-val">{product.detail.shipping_note}</div>
                  </div>
                )}
                {product.detail?.gift_packaging_note && (
                  <div className="adm-prd-kv-item">
                    <div className="adm-prd-kv-label">Đóng gói quà tặng</div>
                    <div className="adm-prd-kv-val">{product.detail.gift_packaging_note}</div>
                  </div>
                )}
                {product.artisan_experience_years ? (
                  <div className="adm-prd-kv-item">
                    <div className="adm-prd-kv-label">Kinh nghiệm nghệ nhân</div>
                    <div className="adm-prd-kv-val">{product.artisan_experience_years} năm làm nghề</div>
                  </div>
                ) : null}
              </div>

              {product.detail?.specifications && product.detail.specifications.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#6b7672', marginBottom: 8 }}>
                    THÔNG SỐ CHI TIẾT
                  </div>
                  <div className="adm-prd-kv-grid">
                    {product.detail.specifications.map((spec, idx) => {
                      const label =
                        typeof spec === 'string'
                          ? `Thông số ${idx + 1}`
                          : String(spec.label || spec.name || spec.title || `Thông số ${idx + 1}`);
                      const val =
                        typeof spec === 'string'
                          ? spec
                          : String(spec.value || spec.detail || spec.description || '—');
                      return (
                        <div key={idx} className="adm-prd-kv-item">
                          <div className="adm-prd-kv-label">{label}</div>
                          <div className="adm-prd-kv-val" style={{ fontSize: 13.5 }}>{val}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {product.detail?.care_guides && product.detail.care_guides.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#6b7672', marginBottom: 6 }}>
                    HƯỚNG DẪN BẢO QUẢN
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: '#37413d', lineHeight: 1.65 }}>
                    {product.detail.care_guides.map((g, idx) => (
                      <li key={idx}>
                        {typeof g === 'string'
                          ? g
                          : String(g.description || g.title || g.text || JSON.stringify(g))}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          {/* Variants & Inventory Table */}
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">
                Danh sách biến thể &amp; Tồn kho ({product.variants?.length || 0})
              </h3>
              <span style={{ fontSize: 12.5, color: '#64706c', fontWeight: 600 }}>
                Tổng tồn: <strong>{product.total_stock}</strong> · Khả dụng:{' '}
                <strong>{product.total_available}</strong>
              </span>
            </div>
            {!product.variants || product.variants.length === 0 ? (
              <div className="adm-prd-detail-card-body" style={{ color: '#6b7672', fontSize: 13.5 }}>
                Sản phẩm hiện chưa có biến thể nào được cấu hình.
              </div>
            ) : (
              <div className="adm-prd-table-wrap">
                <table className="adm-prd-table" style={{ minWidth: 620 }}>
                  <thead>
                    <tr>
                      <th>SKU / Biến thể</th>
                      <th>Màu sắc &amp; Kích thước</th>
                      <th>Khối lượng</th>
                      <th>Giá bán</th>
                      <th>Tồn kho (Khả dụng / Tổng)</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {product.variants.map((v) => (
                      <tr key={v.variant_id}>
                        <td>
                          <div style={{ fontWeight: 700, color: '#002720' }}>{v.variant_name}</div>
                          <div style={{ fontSize: 12, color: '#6b7672' }}>{v.sku}</div>
                        </td>
                        <td style={{ fontSize: 13, color: '#4b5653' }}>
                          {[v.color, v.size].filter(Boolean).join(' · ') || 'Tiêu chuẩn'}
                        </td>
                        <td style={{ fontSize: 13, color: '#4b5653' }}>
                          {v.weight_gram ? `${v.weight_gram} g` : '—'}
                        </td>
                        <td style={{ fontWeight: 800, color: '#984628' }}>{formatVND(v.price)}</td>
                        <td>
                          <strong>{v.available_quantity}</strong> / {v.stock_quantity}
                          {v.reserved_quantity > 0 && (
                            <span style={{ fontSize: 11.5, color: '#b45309', marginLeft: 6 }}>
                              (giữ {v.reserved_quantity})
                            </span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`adm-prd-status-pill ${v.is_active ? 'approved' : 'hidden'}`}
                          >
                            <span className="dot" />
                            {v.is_active ? 'Đang bán' : 'Tạm ngưng'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent Reviews for this Product */}
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">
                Đánh giá từ du khách ({product.recent_reviews?.length || 0})
              </h3>
            </div>
            <div className="adm-prd-detail-card-body">
              {!product.recent_reviews || product.recent_reviews.length === 0 ? (
                <div style={{ color: '#6b7672', fontSize: 13.5 }}>
                  Chưa có đánh giá nào cho sản phẩm này.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {product.recent_reviews.map((rv) => (
                    <div key={rv.review_id} className="adm-prd-kv-item">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ color: '#002720', fontSize: 13.5 }}>
                          {rv.user_name} · <span style={{ color: '#d97706' }}>{'★'.repeat(rv.rating)}</span>
                        </strong>
                        <span style={{ fontSize: 12, color: '#6b7672' }}>
                          {formatDateTimeVN(rv.created_at)}
                        </span>
                      </div>
                      {rv.title && (
                        <div style={{ fontWeight: 700, fontSize: 13, color: '#002720', marginTop: 4 }}>
                          {rv.title}
                        </div>
                      )}
                      <p style={{ margin: '4px 0 0', fontSize: 13, color: '#37413d', lineHeight: 1.55 }}>
                        {rv.content}
                      </p>
                      {rv.reply_content && (
                        <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 8, background: '#ffffff', border: '1px solid #e7dfd1', fontSize: 12.5, color: '#002720' }}>
                          <strong>Phản hồi làng nghề:</strong> {rv.reply_content}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Sticky Column: Moderation Decision + Timeline */}
        <aside className="adm-prd-detail-aside">
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">Quyết định kiểm duyệt</h3>
            </div>
            <div className="adm-prd-detail-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {product.status === 'DRAFT' ? (
                <div style={{ fontSize: 13.5, color: '#64706c', lineHeight: 1.6 }}>
                  Tác phẩm đang ở trạng thái <strong>Bản nháp (DRAFT)</strong> và chưa được Làng nghề gửi lên kiểm duyệt.
                </div>
              ) : (
                <>
                  {product.moderation_note && (
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 10,
                        background: '#faf6ee',
                        border: '1px solid #e7dcc8',
                        fontSize: 12.5,
                        color: '#4b5653',
                      }}
                    >
                      <strong style={{ color: '#002720' }}>Ghi chú gần nhất:</strong>{' '}
                      {product.moderation_note}
                    </div>
                  )}

                  <div style={{ fontSize: 12.5, color: '#64706c' }}>
                    Chọn nhanh lý do từ chối mẫu hoặc nhập ghi chú chi tiết gửi về Làng nghề:
                  </div>

                  <div className="adm-prd-reason-chips">
                    {QUICK_REJECTION_REASONS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="adm-prd-reason-chip"
                        onClick={() => {
                          setModerationNote(preset);
                          setActionError(null);
                        }}
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>

                  <textarea
                    className="adm-prd-note-textarea"
                    rows={4}
                    placeholder="Nhập ghi chú kiểm duyệt (bắt buộc ≥ 5 ký tự nếu Từ chối)..."
                    value={moderationNote}
                    onChange={(e) => {
                      setModerationNote(e.target.value);
                      if (actionError) setActionError(null);
                    }}
                  />

                  {actionError && (
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: '#b42318' }}>
                      {actionError}
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {(product.status === 'PENDING' || product.status === 'REJECTED') && (
                      <button
                        type="button"
                        className="adm-prd-btn approve"
                        style={{ width: '100%', height: 40, justifyContent: 'center' }}
                        disabled={isSubmitting || product.village_status !== 'ACTIVE'}
                        onClick={() => handleAction('APPROVE')}
                      >
                        {isSubmitting ? 'Đang xử lý...' : 'Phê duyệt hiển thị công khai'}
                      </button>
                    )}

                    {product.status === 'HIDDEN' && (
                      <button
                        type="button"
                        className="adm-prd-btn approve"
                        style={{ width: '100%', height: 40, justifyContent: 'center' }}
                        disabled={isSubmitting || product.village_status !== 'ACTIVE'}
                        onClick={() => handleAction('UNHIDE')}
                      >
                        {isSubmitting ? 'Đang xử lý...' : 'Khôi phục hiển thị công khai'}
                      </button>
                    )}

                    {product.status === 'APPROVED' && (
                      <button
                        type="button"
                        className="adm-prd-btn hide"
                        style={{ width: '100%', height: 38, justifyContent: 'center' }}
                        disabled={isSubmitting}
                        onClick={() => handleAction('HIDE')}
                      >
                        {isSubmitting ? 'Đang xử lý...' : 'Tạm ẩn khỏi danh mục công khai'}
                      </button>
                    )}

                    {(product.status === 'PENDING' || product.status === 'APPROVED') && (
                      <button
                        type="button"
                        className="adm-prd-btn reject"
                        style={{ width: '100%', height: 38, justifyContent: 'center' }}
                        disabled={isSubmitting}
                        onClick={() => handleAction('REJECT')}
                      >
                        {isSubmitting ? 'Đang xử lý...' : 'Từ chối & Gửi ghi chú cho Làng nghề'}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">Mốc thời gian</h3>
            </div>
            <div className="adm-prd-detail-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: '#64706c' }}>Ngày tạo:</span>
                <strong style={{ color: '#002720' }}>{formatDateTimeVN(product.created_at)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: '#64706c' }}>Cập nhật gần nhất:</span>
                <strong style={{ color: '#002720' }}>{formatDateTimeVN(product.updated_at)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: '#64706c' }}>Ngày công khai:</span>
                <strong style={{ color: '#002720' }}>{formatDateTimeVN(product.published_at)}</strong>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default AdminProductDetailScreen;
