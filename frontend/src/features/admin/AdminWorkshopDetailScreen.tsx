import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdminProductModerationAction,
  AdminWorkshopDetailDto,
  AdminWorkshopStatusCode,
  adminApi,
} from '@/services/api';

interface AdminWorkshopDetailScreenProps {
  workshopId: number;
  onBack: () => void;
  onDataChanged: () => void;
  onShowToast: (msg: string) => void;
}

const STATUS_META: Record<AdminWorkshopStatusCode, { label: string; cls: string }> = {
  PENDING: { label: 'Chờ kiểm duyệt', cls: 'pending' },
  APPROVED: { label: 'Đang hiển thị công khai', cls: 'approved' },
  REJECTED: { label: 'Đã từ chối', cls: 'rejected' },
  HIDDEN: { label: 'Đang tạm ẩn', cls: 'hidden' },
  DRAFT: { label: 'Bản nháp', cls: 'draft' },
};

const SESSION_STATUS_LABEL: Record<string, { label: string; color: string; bg: string }> = {
  OPEN: { label: 'Mở đăng ký', color: '#0f6b47', bg: '#e7f6ef' },
  FULL: { label: 'Đã kín chỗ', color: '#9a3412', bg: '#fff7ed' },
  COMPLETED: { label: 'Đã kết thúc', color: '#4b5653', bg: '#f1f3f2' },
  CANCELLED: { label: 'Đã hủy', color: '#b42318', bg: '#feecec' },
};

const QUICK_REJECTION_REASONS = [
  'Ảnh bìa workshop mờ, chưa thể hiện rõ không gian trải nghiệm thực tế.',
  'Mô tả chương trình trải nghiệm, thời lượng và sản phẩm mang về chưa rõ ràng.',
  'Địa điểm tổ chức hoặc giá vé/người chưa hợp lý, cần bổ sung chi tiết.',
  'Nội dung workshop chưa phù hợp tiêu chuẩn trải nghiệm di sản LocalCraft.',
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

const formatDuration = (mins?: number | null): string => {
  const m = Number(mins || 0);
  if (m <= 0) return '—';
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h} giờ ${rem} phút` : `${h} giờ`;
};

export const AdminWorkshopDetailScreen: React.FC<AdminWorkshopDetailScreenProps> = ({
  workshopId,
  onBack,
  onDataChanged,
  onShowToast,
}) => {
  const [workshop, setWorkshop] = useState<AdminWorkshopDetailDto | null>(null);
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
      const res = await adminApi.getWorkshopDetail(workshopId);
      if (res.success && res.data) {
        setWorkshop(res.data);
        const first = res.data.cover_image_url || res.data.gallery_images?.[0] || null;
        setActiveImageUrl(first);
      } else {
        setLoadError(res.message || 'Không thể tải thông tin chi tiết workshop.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Lỗi kết nối khi tải chi tiết workshop.');
    } finally {
      setIsLoading(false);
    }
  }, [workshopId]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    fetchDetail();
  }, [fetchDetail]);

  const galleryImages = useMemo(() => {
    if (!workshop) return [];
    const urls: string[] = [];
    if (workshop.cover_image_url) urls.push(workshop.cover_image_url);
    for (const url of workshop.gallery_images || []) {
      if (url && !urls.includes(url)) urls.push(url);
    }
    return urls;
  }, [workshop]);

  const handleAction = async (action: AdminProductModerationAction) => {
    if (!workshop) return;
    const note = moderationNote.trim();
    if (action === 'REJECT' && note.length < 5) {
      setActionError('Vui lòng nhập lý do từ chối cụ thể (tối thiểu 5 ký tự) để làng nghề chỉnh sửa.');
      return;
    }

    const confirmMsg =
      action === 'APPROVE'
        ? `Xác nhận phê duyệt và hiển thị công khai workshop "${workshop.workshop_name}"?`
        : action === 'REJECT'
        ? `Xác nhận từ chối workshop "${workshop.workshop_name}" và gửi ghi chú tới làng nghề?`
        : action === 'HIDE'
        ? `Xác nhận tạm ẩn workshop "${workshop.workshop_name}" khỏi danh mục công khai?`
        : `Xác nhận khôi phục hiển thị công khai workshop "${workshop.workshop_name}"?`;

    if (!window.confirm(confirmMsg)) return;

    setActionError(null);
    setIsSubmitting(true);
    try {
      const res = await adminApi.moderateWorkshop(workshop.workshop_id, action, note || undefined);
      if (res.success && res.data) {
        setWorkshop(res.data);
        onShowToast(res.message || 'Đã cập nhật trạng thái kiểm duyệt workshop.');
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
            ← Quay lại danh sách workshop
          </button>
        </div>
        <div className="adm-prd-detail-card">
          <div className="adm-prd-empty">Đang tải toàn bộ chi tiết workshop &amp; lịch tổ chức...</div>
        </div>
      </div>
    );
  }

  if (loadError || !workshop) {
    return (
      <div className="adm-prd-detail-page">
        <div className="adm-vd-topbar">
          <button type="button" className="adm-vd-back-btn" onClick={onBack}>
            ← Quay lại danh sách workshop
          </button>
        </div>
        <div className="adm-prd-detail-card">
          <div className="adm-prd-empty">
            <p style={{ color: '#b42318', fontWeight: 700, marginBottom: 12 }}>
              {loadError || 'Không tìm thấy workshop.'}
            </p>
            <button type="button" className="adm-prd-btn approve" onClick={fetchDetail}>
              Thử tải lại
            </button>
          </div>
        </div>
      </div>
    );
  }

  const st = STATUS_META[workshop.status] || { label: workshop.status, cls: 'draft' };

  return (
    <div className="adm-prd-detail-page">
      {/* 1. Top Navigation Bar */}
      <div className="adm-vd-topbar">
        <div className="adm-vd-topbar-left">
          <button type="button" className="adm-vd-back-btn" onClick={onBack}>
            ← Quay lại danh sách workshop
          </button>
          <span className="adm-vd-crumb-id">Workshop #{workshop.workshop_id}</span>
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
          {workshop.cover_image_url ? (
            <img src={workshop.cover_image_url} alt={workshop.workshop_name} />
          ) : (
            <span>Chưa ảnh</span>
          )}
        </div>

        <div className="adm-vd-hero-body">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <span className="adm-prd-cat-chip">{workshop.category_name || 'Trải nghiệm di sản'}</span>
              <span style={{ fontSize: 12.5, color: '#64706c', fontWeight: 600 }}>
                Làng nghề: <strong style={{ color: '#002720' }}>{workshop.village_name}</strong>
                {workshop.village_province ? ` (${workshop.village_province})` : ''}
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
              {workshop.workshop_name}
            </h2>

            <div style={{ marginTop: 6, fontSize: 13, color: '#5c6763' }}>
              Nghệ nhân hướng dẫn:{' '}
              <strong style={{ color: '#002720' }}>{workshop.artisan_name || 'Chưa gán nghệ nhân'}</strong> · Địa điểm:{' '}
              <strong style={{ color: '#002720' }}>{workshop.location_address || '—'}</strong>
            </div>
          </div>

          <div className="adm-prd-hero-stats">
            <div className="adm-prd-hero-stat">
              <div className="adm-prd-hero-stat-label">Giá vé / khách</div>
              <div className="adm-prd-hero-stat-val" style={{ color: '#984628' }}>
                {formatVND(workshop.price_per_person)}
              </div>
            </div>
            <div className="adm-prd-hero-stat">
              <div className="adm-prd-hero-stat-label">Thời lượng &amp; Tối thiểu</div>
              <div className="adm-prd-hero-stat-val">
                {formatDuration(workshop.duration_minutes)} · ≥ {workshop.min_participants} khách
              </div>
            </div>
            <div className="adm-prd-hero-stat">
              <div className="adm-prd-hero-stat-label">Lượt đặt &amp; Doanh thu</div>
              <div className="adm-prd-hero-stat-val">
                {workshop.total_bookings} lượt · {formatVND(workshop.revenue_total)}
              </div>
            </div>
            <div className="adm-prd-hero-stat">
              <div className="adm-prd-hero-stat-label">Đánh giá</div>
              <div className="adm-prd-hero-stat-val">
                {workshop.reviews_count > 0
                  ? `${workshop.average_rating} ★ (${workshop.reviews_count})`
                  : 'Chưa có'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {workshop.village_status !== 'ACTIVE' && (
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
          ⚠ Làng nghề "{workshop.village_name}" hiện đang ở trạng thái{' '}
          <strong>{workshop.village_status}</strong>. Chỉ có thể phê duyệt hiển thị công khai workshop khi làng nghề đang hoạt động (ACTIVE).
        </div>
      )}

      {/* 3. Two-Column Full-Page Inspection Workspace */}
      <div className="adm-prd-detail-grid">
        {/* Left: Gallery, Description, Organization Info, Sessions Schedule */}
        <div className="adm-prd-detail-main">
          {/* Gallery */}
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">
                Hình ảnh không gian trải nghiệm ({galleryImages.length})
              </h3>
            </div>
            <div className="adm-prd-detail-card-body">
              <div className="adm-prd-gallery-main" style={{ maxHeight: 420 }}>
                {activeImageUrl ? (
                  <img src={activeImageUrl} alt={workshop.workshop_name} />
                ) : (
                  <span style={{ color: '#8c9692', fontWeight: 600 }}>
                    Workshop chưa có ảnh bìa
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
              <h3 className="adm-prd-detail-card-title">Mô tả chương trình trải nghiệm</h3>
            </div>
            <div className="adm-prd-detail-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p
                style={{
                  margin: 0,
                  fontSize: 14,
                  lineHeight: 1.75,
                  color: '#24312d',
                  whiteSpace: 'pre-line',
                }}
              >
                {workshop.description || 'Làng nghề chưa nhập mô tả chương trình workshop.'}
              </p>

              {(workshop.takeaway_summary || workshop.included_summary || workshop.participant_eligibility) && (
                <div className="adm-prd-kv-grid">
                  {workshop.takeaway_summary && (
                    <div className="adm-prd-kv-item">
                      <div className="adm-prd-kv-label">Sản phẩm mang về</div>
                      <div className="adm-prd-kv-val" style={{ color: '#0f6b47' }}>
                        {workshop.takeaway_summary}
                      </div>
                    </div>
                  )}
                  {workshop.included_summary && (
                    <div className="adm-prd-kv-item">
                      <div className="adm-prd-kv-label">Bao gồm trong vé</div>
                      <div className="adm-prd-kv-val">{workshop.included_summary}</div>
                    </div>
                  )}
                  {workshop.participant_eligibility && (
                    <div className="adm-prd-kv-item">
                      <div className="adm-prd-kv-label">Đối tượng phù hợp</div>
                      <div className="adm-prd-kv-val">{workshop.participant_eligibility}</div>
                    </div>
                  )}
                  {workshop.detail?.booking_policy_note && (
                    <div className="adm-prd-kv-item">
                      <div className="adm-prd-kv-label">Chính sách đặt chỗ</div>
                      <div className="adm-prd-kv-val">{workshop.detail.booking_policy_note}</div>
                    </div>
                  )}
                </div>
              )}

              {workshop.detail?.agenda_steps && workshop.detail.agenda_steps.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#6b7672', marginBottom: 8 }}>
                    LỘ TRÌNH TRẢI NGHIỆM ({workshop.detail.agenda_steps.length} BƯỚC)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {workshop.detail.agenda_steps.map((step, idx) => {
                      const title =
                        typeof step === 'string'
                          ? step
                          : String(step.title || step.step || step.name || `Bước ${idx + 1}`);
                      const desc =
                        typeof step === 'string'
                          ? ''
                          : String(step.description || step.detail || '');
                      return (
                        <div key={idx} className="adm-prd-kv-item">
                          <div style={{ fontWeight: 700, color: '#002720', fontSize: 13.5 }}>
                            {idx + 1}. {title}
                          </div>
                          {desc && (
                            <div style={{ fontSize: 13, color: '#525f5b', marginTop: 3 }}>{desc}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {workshop.detail?.preparation_notes && workshop.detail.preparation_notes.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#6b7672', marginBottom: 6 }}>
                    LƯU Ý CHUẨN BỊ CHO DU KHÁCH
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: '#37413d', lineHeight: 1.65 }}>
                    {workshop.detail.preparation_notes.map((n, idx) => (
                      <li key={idx}>
                        {typeof n === 'string'
                          ? n
                          : String(n.description || n.title || n.text || JSON.stringify(n))}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {workshop.detail?.artisan_quote && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 12,
                    background: '#faf6ee',
                    borderLeft: '3px solid #984628',
                    fontSize: 13.5,
                    fontStyle: 'italic',
                    color: '#2c3834',
                  }}
                >
                  “{workshop.detail.artisan_quote}”
                  {workshop.detail.artisan_lineage && (
                    <div style={{ fontStyle: 'normal', fontSize: 12, color: '#64706c', marginTop: 4, fontWeight: 600 }}>
                      — {workshop.artisan_name} ({workshop.detail.artisan_lineage})
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Organization Info */}
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">Thông tin tổ chức &amp; Địa điểm</h3>
            </div>
            <div className="adm-prd-detail-card-body">
              <div className="adm-prd-kv-grid">
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Làng nghề tổ chức</div>
                  <div className="adm-prd-kv-val">
                    {workshop.village_name}
                    {workshop.village_province ? ` · ${workshop.village_province}` : ''}
                  </div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Nghệ nhân hướng dẫn</div>
                  <div className="adm-prd-kv-val">
                    {workshop.artisan_name || 'Chưa gán nghệ nhân'}
                    {workshop.artisan_verification_status
                      ? ` (${workshop.artisan_verification_status})`
                      : ''}
                  </div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Địa điểm tổ chức</div>
                  <div className="adm-prd-kv-val">{workshop.location_address || '—'}</div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Đường dẫn (Slug)</div>
                  <div className="adm-prd-kv-val">
                    <code>{workshop.slug}</code>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Sessions Schedule Table (Auto-synced statuses) */}
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head" style={{ flexWrap: 'wrap' }}>
              <div>
                <h3 className="adm-prd-detail-card-title">
                  Lịch các buổi tổ chức ({workshop.sessions?.length || 0})
                </h3>
                <div style={{ fontSize: 12, color: '#64706c', marginTop: 2 }}>
                  Trạng thái tự động cập nhật khi quá giờ (Đã kết thúc) hoặc kín chỗ (Đã kín chỗ)
                </div>
              </div>
              {workshop.session_stats && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className="adm-prd-vstat approved">Mở: {workshop.session_stats.open}</span>
                  <span className="adm-prd-vstat pending">Kín chỗ: {workshop.session_stats.full}</span>
                  <span className="adm-prd-vstat other">Kết thúc: {workshop.session_stats.completed}</span>
                  {workshop.session_stats.cancelled > 0 && (
                    <span className="adm-prd-vstat other">Hủy: {workshop.session_stats.cancelled}</span>
                  )}
                </div>
              )}
            </div>
            {!workshop.sessions || workshop.sessions.length === 0 ? (
              <div className="adm-prd-detail-card-body" style={{ color: '#6b7672', fontSize: 13.5 }}>
                Làng nghề chưa lên lịch buổi học nào cho workshop này.
              </div>
            ) : (
              <div className="adm-prd-table-wrap">
                <table className="adm-prd-table" style={{ minWidth: 620 }}>
                  <thead>
                    <tr>
                      <th>Thời gian bắt đầu</th>
                      <th>Kết thúc</th>
                      <th>Ca / Nội dung</th>
                      <th>Sức chứa</th>
                      <th>Giá vé buổi</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workshop.sessions.map((s) => {
                      const ss = SESSION_STATUS_LABEL[s.status] || {
                        label: s.status,
                        color: '#4b5653',
                        bg: '#f1f3f2',
                      };
                      return (
                        <tr key={s.session_id}>
                          <td style={{ fontWeight: 700, color: '#002720', whiteSpace: 'nowrap' }}>
                            {formatDateTimeVN(s.start_at)}
                          </td>
                          <td style={{ color: '#5c6763', whiteSpace: 'nowrap', fontSize: 13 }}>
                            {formatDateTimeVN(s.end_at)}
                          </td>
                          <td style={{ fontSize: 13, color: '#4b5653' }}>
                            {s.shift_label || s.session_focus || 'Tiêu chuẩn'}
                          </td>
                          <td>
                            <strong>{s.booked_participants}</strong> / {s.capacity} khách
                            <div style={{ fontSize: 11.5, color: '#64706c' }}>
                              Còn {s.remaining_seats} chỗ
                            </div>
                          </td>
                          <td style={{ fontWeight: 800, color: '#984628' }}>
                            {formatVND(s.price_per_person)}
                          </td>
                          <td>
                            <span
                              style={{
                                fontSize: 11.5,
                                fontWeight: 700,
                                padding: '3px 9px',
                                borderRadius: 999,
                                background: ss.bg,
                                color: ss.color,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {ss.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent Reviews for this Workshop */}
          <div className="adm-prd-detail-card">
            <div className="adm-prd-detail-card-head">
              <h3 className="adm-prd-detail-card-title">
                Đánh giá từ du khách ({workshop.recent_reviews?.length || 0})
              </h3>
            </div>
            <div className="adm-prd-detail-card-body">
              {!workshop.recent_reviews || workshop.recent_reviews.length === 0 ? (
                <div style={{ color: '#6b7672', fontSize: 13.5 }}>
                  Chưa có đánh giá nào cho workshop này.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {workshop.recent_reviews.map((rv) => (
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
              {workshop.status === 'DRAFT' ? (
                <div style={{ fontSize: 13.5, color: '#64706c', lineHeight: 1.6 }}>
                  Workshop đang ở trạng thái <strong>Bản nháp (DRAFT)</strong> và chưa được Làng nghề gửi lên kiểm duyệt.
                </div>
              ) : (
                <>
                  <div style={{ fontSize: 12.5, color: '#64706c' }}>
                    Chọn nhanh lý do từ chối mẫu hoặc nhập ghi chú chi tiết gửi thông báo realtime về Làng nghề:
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
                    {(workshop.status === 'PENDING' || workshop.status === 'REJECTED') && (
                      <button
                        type="button"
                        className="adm-prd-btn approve"
                        style={{ width: '100%', height: 40, justifyContent: 'center' }}
                        disabled={isSubmitting || workshop.village_status !== 'ACTIVE'}
                        onClick={() => handleAction('APPROVE')}
                      >
                        {isSubmitting ? 'Đang xử lý...' : 'Phê duyệt hiển thị công khai'}
                      </button>
                    )}

                    {workshop.status === 'HIDDEN' && (
                      <button
                        type="button"
                        className="adm-prd-btn approve"
                        style={{ width: '100%', height: 40, justifyContent: 'center' }}
                        disabled={isSubmitting || workshop.village_status !== 'ACTIVE'}
                        onClick={() => handleAction('UNHIDE')}
                      >
                        {isSubmitting ? 'Đang xử lý...' : 'Khôi phục hiển thị công khai'}
                      </button>
                    )}

                    {workshop.status === 'APPROVED' && (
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

                    {(workshop.status === 'PENDING' || workshop.status === 'APPROVED') && (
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
                <strong style={{ color: '#002720' }}>{formatDateTimeVN(workshop.created_at)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: '#64706c' }}>Cập nhật gần nhất:</span>
                <strong style={{ color: '#002720' }}>{formatDateTimeVN(workshop.updated_at)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: '#64706c' }}>Buổi sắp tới gần nhất:</span>
                <strong style={{ color: '#002720' }}>{formatDateTimeVN(workshop.next_session_at)}</strong>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default AdminWorkshopDetailScreen;
