import React, { useEffect, useState } from 'react';
import Modal from '@/components/ui/Modal';
import {
  AdminDashboardDto,
  RefundDto,
  paymentsApi,
} from '@/services/api';
import { AdminSectionKey, getAdminSectionMeta } from './types';

interface AdminSectionScreenProps {
  section: Exclude<AdminSectionKey, 'dashboard'>;
  dashboardData: AdminDashboardDto | null;
  onDataChanged: () => void;
  onBackToDashboard: () => void;
  onShowToast: (msg: string) => void;
}

const formatVND = (val?: string | number | null): string =>
  `${Math.round(Number(val || 0)).toLocaleString('vi-VN')} ₫`;

export const AdminSectionScreen: React.FC<AdminSectionScreenProps> = ({
  section,
  dashboardData,
  onDataChanged,
  onBackToDashboard,
  onShowToast,
}) => {
  const meta = getAdminSectionMeta(section);

  // Live refund requests (used on 'transactions')
  const [refunds, setRefunds] = useState<RefundDto[]>([]);
  const [loadingRefunds, setLoadingRefunds] = useState(false);
  const [reviewingRefund, setReviewingRefund] = useState<RefundDto | null>(null);
  const [refundStatusChoice, setRefundStatusChoice] = useState<'COMPLETED' | 'PROCESSING' | 'REJECTED'>('COMPLETED');
  const [refundNote, setRefundNote] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  const fetchRefunds = async () => {
    setLoadingRefunds(true);
    try {
      const res = await paymentsApi.getRefunds();
      if (res.success && Array.isArray(res.data)) {
        setRefunds(res.data);
      }
    } catch {
      // ignore
    } finally {
      setLoadingRefunds(false);
    }
  };

  useEffect(() => {
    if (section === 'transactions') {
      fetchRefunds();
    }
  }, [section]);

  const handleSubmitRefundReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingRefund) return;
    setSubmittingRefund(true);
    try {
      const res = await paymentsApi.reviewRefund(reviewingRefund.refund_id, {
        status: refundStatusChoice,
        admin_note: refundNote.trim() || undefined,
      });
      if (res.success) {
        onShowToast('Đã cập nhật trạng thái hoàn tiền thành công!');
        setReviewingRefund(null);
        setRefundNote('');
        await fetchRefunds();
        onDataChanged();
      } else {
        onShowToast(res.message || 'Không thể cập nhật yêu cầu hoàn tiền.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Đã xảy ra lỗi khi cập nhật hoàn tiền.');
    } finally {
      setSubmittingRefund(false);
    }
  };

  // Live section: Transactions & Refunds Management
  if (section === 'transactions') {
    return (
      <>
        <div className="adm-panel">
          <div className="adm-panel-header bordered">
            <div>
              <h2 className="adm-panel-title">Yêu cầu hoàn tiền &amp; Đối soát ({refunds.length})</h2>
              <p className="adm-panel-subtitle">
                Tổng giao dịch hệ thống: {dashboardData?.kpis.total_transactions ?? 0} · Doanh thu:{' '}
                {formatVND(dashboardData?.kpis.total_revenue)}
              </p>
            </div>
            <button type="button" className="adm-act-btn outline" onClick={onBackToDashboard}>
              ← Quay lại Dashboard
            </button>
          </div>

          <div className="adm-panel-body">
            {loadingRefunds ? (
              <div className="adm-empty-box">Đang tải danh sách yêu cầu hoàn tiền...</div>
            ) : refunds.length === 0 ? (
              <div className="adm-empty-box">
                <strong style={{ color: '#002720' }}>Chưa có yêu cầu hoàn tiền nào</strong>
                <span>Mọi giao dịch thanh toán hiện đang ở trạng thái ổn định.</span>
              </div>
            ) : (
              <div className="adm-sec-list">
                {refunds.map((rf) => {
                  const st = (rf.status || '').toUpperCase();
                  const canAct = st === 'REQUESTED' || st === 'PROCESSING';
                  return (
                    <div key={rf.refund_id} className="adm-sec-card">
                      <div className="adm-sec-card-info">
                        <div className="adm-sec-card-title">
                          {rf.refund_code} · {formatVND(rf.amount_requested)}
                        </div>
                        <div className="adm-sec-card-meta">
                          Người yêu cầu: <strong>{rf.requester_name || rf.requester_email || 'Khách hàng'}</strong> · Trạng thái:{' '}
                          <span
                            className={`adm-badge-pill ${
                              st === 'COMPLETED'
                                ? 'positive'
                                : st === 'REJECTED'
                                  ? 'danger'
                                  : 'warning'
                            }`}
                          >
                            {st === 'COMPLETED'
                              ? 'Đã hoàn tiền'
                              : st === 'REJECTED'
                                ? 'Đã từ chối'
                                : st === 'PROCESSING'
                                  ? 'Đang chuyển khoản'
                                  : 'Chờ duyệt'}
                          </span>
                        </div>
                        <div className="adm-sec-card-meta">Lý do: {rf.reason || 'Không ghi chú'}</div>
                        {rf.bank_account_number && (
                          <div className="adm-sec-card-meta">
                            TK nhận hoàn: {rf.bank_name} · STK {rf.bank_account_number} ·{' '}
                            {rf.bank_account_holder}
                          </div>
                        )}
                      </div>

                      {canAct && (
                        <div className="adm-sec-card-actions">
                          <button
                            type="button"
                            className="adm-act-btn primary"
                            onClick={() => {
                              setReviewingRefund(rf);
                              setRefundStatusChoice('COMPLETED');
                              setRefundNote('');
                            }}
                          >
                            ✓ Xác nhận hoàn tiền
                          </button>
                          <button
                            type="button"
                            className="adm-act-btn clay"
                            onClick={() => {
                              setReviewingRefund(rf);
                              setRefundStatusChoice('REJECTED');
                              setRefundNote('');
                            }}
                          >
                            Từ chối
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <Modal
          isOpen={Boolean(reviewingRefund)}
          onClose={() => !submittingRefund && setReviewingRefund(null)}
          title={`Xử lý hoàn tiền ${reviewingRefund?.refund_code || ''}`}
          maxWidth="480px"
        >
          {reviewingRefund && (
            <form onSubmit={handleSubmitRefundReview} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="adm-detail-cell">
                <div className="adm-detail-key">Số tiền yêu cầu</div>
                <div className="adm-detail-val" style={{ color: '#984628' }}>
                  {formatVND(reviewingRefund.amount_requested)}
                </div>
              </div>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                Trạng thái xử lý
                <select
                  value={refundStatusChoice}
                  onChange={(e) =>
                    setRefundStatusChoice(e.target.value as 'COMPLETED' | 'PROCESSING' | 'REJECTED')
                  }
                  style={{ padding: '9px 12px', borderRadius: 9, border: '1px solid #d5cec2', fontSize: 13.5 }}
                >
                  <option value="COMPLETED">Đã hoàn tiền thành công</option>
                  <option value="PROCESSING">Đang xử lý chuyển khoản</option>
                  <option value="REJECTED">Từ chối yêu cầu</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                Ghi chú của Admin
                <textarea
                  rows={3}
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  placeholder="Nhập mã giao dịch hoàn hoặc lý do xử lý..."
                  style={{ padding: '9px 12px', borderRadius: 9, border: '1px solid #d5cec2', fontSize: 13.5 }}
                />
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="adm-act-btn outline"
                  disabled={submittingRefund}
                  onClick={() => setReviewingRefund(null)}
                >
                  Hủy
                </button>
                <button type="submit" className="adm-act-btn primary" disabled={submittingRefund}>
                  {submittingRefund ? 'Đang lưu...' : 'Xác nhận cập nhật'}
                </button>
              </div>
            </form>
          )}
        </Modal>
      </>
    );
  }

  // Other Admin screens: clean live summary + ready container for future dedicated screens
  const metricSummary = (() => {
    if (!dashboardData) return null;
    if (section === 'accounts') {
      return `Hiện có ${dashboardData.kpis.total_accounts} tài khoản trên hệ thống (+${dashboardData.kpis.new_accounts_month} trong 30 ngày qua).`;
    }
    if (section === 'products') {
      return `Hiện có ${dashboardData.content_stats.products_visible} sản phẩm đang hiển thị (${dashboardData.content_stats.products_pending} chờ kiểm duyệt).`;
    }
    if (section === 'workshops') {
      return `Hiện có ${dashboardData.content_stats.workshops_active} workshop đang hoạt động (${dashboardData.content_stats.workshops_pending} chờ kiểm duyệt).`;
    }
    if (section === 'reviews') {
      return `Hiện có ${dashboardData.content_stats.total_reviews} đánh giá đã xác thực trên toàn hệ thống.`;
    }
    return `Tổng doanh thu ghi nhận: ${formatVND(dashboardData.kpis.total_revenue)} từ ${dashboardData.kpis.total_transactions} giao dịch.`;
  })();

  return (
    <div className="adm-panel">
      <div className="adm-panel-header bordered">
        <div>
          <h2 className="adm-panel-title">{meta.title}</h2>
          <p className="adm-panel-subtitle">{meta.subtitle}</p>
        </div>
        <button type="button" className="adm-act-btn outline" onClick={onBackToDashboard}>
          ← Quay lại Dashboard
        </button>
      </div>
      <div className="adm-empty-box" style={{ padding: '48px 24px' }}>
        <strong style={{ color: '#002720', fontSize: 15 }}>{meta.title}</strong>
        {metricSummary && <span>{metricSummary}</span>}
        <span style={{ fontSize: 12.5, color: '#7b8682' }}>
          Màn hình quản trị chi tiết cho mục này sẵn sàng mở rộng trong thư mục <code>features/admin/</code>.
        </span>
      </div>
    </div>
  );
};

export default AdminSectionScreen;
