import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Modal from '@/components/ui/Modal';
import {
  VillageSettlementDto,
  VillageSettlementOverviewDto,
  villageSettlementsApi,
} from '@/services/api/adminReports';
import '@/styles/admin/admin-reports.css';

interface VillageSettlementsTabProps {
  villageName?: string;
  showToast: (msg: string) => void;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  REQUESTED: { label: 'Chờ Admin duyệt', cls: 'requested' },
  PROCESSING: { label: 'Đang chuyển khoản', cls: 'processing' },
  COMPLETED: { label: 'Đã tất toán', cls: 'completed' },
  REJECTED: { label: 'Bị từ chối', cls: 'rejected' },
  CANCELLED: { label: 'Đã hủy', cls: 'cancelled' },
};

const formatVND = (val?: number | null): string =>
  `${Math.round(Number(val || 0)).toLocaleString('vi-VN')} ₫`;

const formatDateVN = (iso?: string | null): string => {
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

export const VillageSettlementsTab: React.FC<VillageSettlementsTabProps> = ({
  villageName,
  showToast,
}) => {
  const [data, setData] = useState<VillageSettlementOverviewDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [detailItem, setDetailItem] = useState<VillageSettlementDto | null>(null);

  const [grossInput, setGrossInput] = useState<string>('');
  const [bankName, setBankName] = useState<string>('');
  const [bankAccount, setBankAccount] = useState<string>('');
  const [bankHolder, setBankHolder] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await villageSettlementsApi.getOverview();
      if (res.success && res.data) {
        setData(res.data);
      } else {
        showToast(res.message || 'Không thể tải thông tin tất toán.');
      }
    } catch {
      showToast('Lỗi kết nối khi tải thông tin tất toán.');
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const bal = data?.balance;
  const feeRate = bal?.platform_fee_rate ?? 10;

  const preview = useMemo(() => {
    const totalGross = Math.max(0, Number(grossInput || 0));
    const fee = Math.round((totalGross * feeRate) / 100);
    const payout = Math.max(0, totalGross - fee);
    return { totalGross, fee, payout };
  }, [grossInput, feeRate]);

  const openRequestModal = () => {
    setGrossInput(String(Math.round(bal?.available_gross || 0)));
    setBankHolder(villageName || data?.village_name || '');
    setNote('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await villageSettlementsApi.createRequest({
        gross_revenue: grossInput ? Number(grossInput) : undefined,
        bank_name: bankName.trim(),
        bank_account_number: bankAccount.trim(),
        bank_account_holder: bankHolder.trim(),
        note: note.trim(),
      });
      if (res.success) {
        showToast(res.message || 'Đã gửi yêu cầu tất toán đến Quản trị viên.');
        setModalOpen(false);
        await loadData();
      } else {
        showToast(res.message || 'Không thể gửi yêu cầu tất toán.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Lỗi khi gửi yêu cầu tất toán.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancel = async (item: VillageSettlementDto) => {
    try {
      const res = await villageSettlementsApi.cancelRequest(item.settlement_id);
      if (res.success) {
        showToast(res.message || 'Đã hủy yêu cầu tất toán.');
        await loadData();
      } else {
        showToast(res.message || 'Không thể hủy yêu cầu.');
      }
    } catch {
      showToast('Lỗi khi hủy yêu cầu tất toán.');
    }
  };

  return (
    <div className="arp-root">
      <div className="arp-header">
        <div>
          <h1 className="arp-title">Tất toán doanh thu làng nghề</h1>
          <p className="arp-desc">
            Theo dõi số dư đủ điều kiện rút và gửi yêu cầu tất toán doanh thu về tài khoản ngân hàng của làng nghề.
          </p>
        </div>

        <button
          type="button"
          className="arp-btn arp-btn-primary"
          disabled={!bal || bal.available_payout <= 0}
          onClick={openRequestModal}
        >
          + Gửi yêu cầu tất toán
        </button>
      </div>

      <div className="arp-notice">
        <strong>Điều kiện tất toán:</strong> Tính trên toàn bộ <strong>đơn hàng đã hoàn tất (VNPay + COD)</strong> và{' '}
        <strong>buổi workshop đã kết thúc</strong>. Số tiền thực chuyển = <strong>(VNPay + COD đã hoàn thành) − {feeRate}% phí nền tảng</strong>.
      </div>

      {/* 4 Clear Balance KPIs */}
      <div className="arp-kpi-grid">
        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Thực nhận có thể rút</span>
            <span className="arp-kpi-badge up">Sau -{feeRate}% phí</span>
          </div>
          <div className="arp-kpi-value accent">
            {isLoading ? '—' : formatVND(bal?.available_payout)}
          </div>
          <div className="arp-kpi-sub">
            Tổng gốc {formatVND(bal?.available_gross)} − Phí {formatVND(bal?.estimated_fee)}
          </div>
        </div>

        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">DT đã hoàn thành (VNPay + COD)</span>
            <span className="arp-kpi-badge neutral">Đủ điều kiện</span>
          </div>
          <div className="arp-kpi-value">
            {isLoading ? '—' : formatVND(bal?.eligible_total_revenue)}
          </div>
          <div className="arp-kpi-sub">
            VNPay {formatVND(bal?.eligible_vnpay_revenue)} · COD {formatVND(bal?.completed_order_cod_revenue)}
          </div>
        </div>

        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Chưa đến hạn tất toán</span>
            <span className="arp-kpi-badge neutral">Đang xử lý</span>
          </div>
          <div className="arp-kpi-value">
            {isLoading ? '—' : formatVND(bal?.pending_completion_revenue)}
          </div>
          <div className="arp-kpi-sub">
            Đơn chưa hoàn tất / Workshop chưa diễn ra
          </div>
        </div>

        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Đã tất toán thành công</span>
            <span className="arp-kpi-badge neutral">COD: {formatVND(bal?.cod_revenue)}</span>
          </div>
          <div className="arp-kpi-value">
            {isLoading ? '—' : formatVND(bal?.settled_payout)}
          </div>
          <div className="arp-kpi-sub">
            Đang chờ duyệt/CK: {formatVND(bal?.in_progress_payout)}
          </div>
        </div>
      </div>

      {/* Request History Table */}
      <section className="arp-card">
        <div className="arp-card-head">
          <div>
            <h2 className="arp-card-title">Lịch sử yêu cầu tất toán</h2>
            <p className="arp-card-sub">Theo dõi tiến trình duyệt và chứng từ chuyển khoản từ LocalCraft</p>
          </div>
        </div>

        <div className="arp-table-wrap">
          <table className="arp-table">
            <thead>
              <tr>
                <th>Mã yêu cầu</th>
                <th className="arp-num">DT đối soát</th>
                <th className="arp-num">Phí nền tảng</th>
                <th className="arp-num">Thực nhận</th>
                <th>Tài khoản nhận</th>
                <th>Trạng thái</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {(data?.settlements || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="arp-empty">
                    Làng nghề chưa gửi yêu cầu tất toán nào.
                  </td>
                </tr>
              ) : (
                (data?.settlements || []).map((s) => {
                  const meta = STATUS_META[s.status] || { label: s.status, cls: 'cancelled' };
                  return (
                    <tr key={s.settlement_id}>
                      <td>
                        <div className="arp-village-name">{s.settlement_code}</div>
                        <div className="arp-village-sub">{formatDateVN(s.created_at)}</div>
                      </td>
                      <td className="arp-num">
                        {formatVND(s.total_settlement_base || (s.gross_revenue + (s.cod_revenue || 0)))}
                        <div className="arp-village-sub">
                          VNPay {formatVND(s.gross_revenue)} · COD {formatVND(s.cod_revenue)}
                        </div>
                      </td>
                      <td className="arp-num">
                        −{formatVND(s.platform_fee_amount)} ({s.platform_fee_rate}%)
                      </td>
                      <td className="arp-num">
                        <strong>{formatVND(s.payout_amount)}</strong>
                      </td>
                      <td>
                        <div className="arp-village-name">{s.bank_name}</div>
                        <div className="arp-village-sub">
                          {s.bank_account_number} · {s.bank_account_holder}
                        </div>
                      </td>
                      <td>
                        <span className={`arp-pill ${meta.cls}`}>{meta.label}</span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          {s.status === 'REQUESTED' && (
                            <button
                              type="button"
                              className="arp-btn arp-btn-danger arp-btn-sm"
                              onClick={() => handleCancel(s)}
                            >
                              Hủy
                            </button>
                          )}
                          <button
                            type="button"
                            className="arp-btn arp-btn-secondary arp-btn-sm"
                            onClick={() => setDetailItem(s)}
                          >
                            Chi tiết
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Submit Request Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Gửi yêu cầu tất toán doanh thu"
      >
        <form onSubmit={handleSubmit}>
          <div className="arp-form-grid">
            <div className="arp-field full">
              <label>Tổng doanh thu đã hoàn thành yêu cầu rút (tối đa {formatVND(bal?.available_gross)})</label>
              <input
                type="number"
                min={1}
                max={Math.round(bal?.available_gross || 0)}
                value={grossInput}
                onChange={(e) => setGrossInput(e.target.value)}
                required
              />
            </div>

            <div className="arp-field full">
              <div className="arp-kv-panel">
                <div className="arp-kv-row">
                  <span>Tổng doanh thu đối soát (VNPay + COD)</span>
                  <strong>{formatVND(preview.totalGross)}</strong>
                </div>
                <div className="arp-kv-row">
                  <span>Phí nền tảng ({feeRate}%)</span>
                  <strong style={{ color: '#984628' }}>−{formatVND(preview.fee)}</strong>
                </div>
                <div className="arp-kv-divider" />
                <div className="arp-kv-row highlight">
                  <span>Số tiền thực chuyển về tài khoản</span>
                  <span>{formatVND(preview.payout)}</span>
                </div>
              </div>
            </div>

            <div className="arp-field">
              <label>Ngân hàng nhận</label>
              <input
                type="text"
                placeholder="VD: Vietcombank, MB Bank, BIDV..."
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                required
              />
            </div>

            <div className="arp-field">
              <label>Số tài khoản</label>
              <input
                type="text"
                placeholder="Nhập số tài khoản"
                value={bankAccount}
                onChange={(e) => setBankAccount(e.target.value)}
                required
              />
            </div>

            <div className="arp-field full">
              <label>Tên chủ tài khoản</label>
              <input
                type="text"
                placeholder="Nhập tên chủ tài khoản nhận tiền"
                value={bankHolder}
                onChange={(e) => setBankHolder(e.target.value)}
                required
              />
            </div>

            <div className="arp-field full">
              <label>Ghi chú gửi Quản trị viên (không bắt buộc)</label>
              <textarea
                rows={2}
                placeholder="VD: Yêu cầu tất toán doanh thu tháng 12..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>

          <div className="arp-modal-actions">
            <button type="button" className="arp-btn arp-btn-secondary" onClick={() => setModalOpen(false)}>
              Đóng
            </button>
            <button type="submit" className="arp-btn arp-btn-primary" disabled={isSubmitting || preview.payout <= 0}>
              {isSubmitting ? 'Đang gửi...' : 'Gửi yêu cầu đến Admin'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        isOpen={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title={detailItem ? `Chi tiết phiếu ${detailItem.settlement_code}` : 'Chi tiết'}
      >
        {detailItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="arp-kv-panel">
              <div className="arp-kv-row">
                <span>Trạng thái</span>
                <span className={`arp-pill ${STATUS_META[detailItem.status]?.cls || 'cancelled'}`}>
                  {STATUS_META[detailItem.status]?.label || detailItem.status}
                </span>
              </div>
              <div className="arp-kv-row">
                <span>Doanh thu VNPay đối soát</span>
                <strong>{formatVND(detailItem.gross_revenue)}</strong>
              </div>
              <div className="arp-kv-row">
                <span>Doanh thu COD đã hoàn thành</span>
                <strong>{formatVND(detailItem.cod_revenue)}</strong>
              </div>
              <div className="arp-kv-row">
                <span>Tổng doanh thu đối soát (VNPay + COD)</span>
                <strong>
                  {formatVND(detailItem.total_settlement_base || detailItem.gross_revenue + (detailItem.cod_revenue || 0))}
                </strong>
              </div>
              <div className="arp-kv-row">
                <span>Phí nền tảng ({detailItem.platform_fee_rate}%)</span>
                <strong style={{ color: '#984628' }}>−{formatVND(detailItem.platform_fee_amount)}</strong>
              </div>
              <div className="arp-kv-divider" />
              <div className="arp-kv-row highlight">
                <span>Thực nhận</span>
                <span>{formatVND(detailItem.payout_amount)}</span>
              </div>
            </div>

            <div className="arp-kv-panel">
              <div className="arp-kv-row">
                <span>Tài khoản nhận</span>
                <strong>
                  {detailItem.bank_name} · {detailItem.bank_account_number}
                </strong>
              </div>
              <div className="arp-kv-row">
                <span>Chủ tài khoản</span>
                <strong>{detailItem.bank_account_holder}</strong>
              </div>
              {detailItem.admin_note && (
                <div className="arp-kv-row">
                  <span>Phản hồi từ Admin</span>
                  <strong>{detailItem.admin_note}</strong>
                </div>
              )}
              {detailItem.settled_at && (
                <div className="arp-kv-row">
                  <span>Thời gian xử lý</span>
                  <strong>{formatDateVN(detailItem.settled_at)}</strong>
                </div>
              )}
            </div>

            {detailItem.transfer_proof_url && (
              <a
                href={detailItem.transfer_proof_url}
                target="_blank"
                rel="noreferrer"
                style={{ fontSize: 13, fontWeight: 600, color: '#002720' }}
              >
                Xem ảnh bill chuyển khoản từ LocalCraft ↗
              </a>
            )}

            <div className="arp-modal-actions">
              <button type="button" className="arp-btn arp-btn-secondary" onClick={() => setDetailItem(null)}>
                Đóng
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default VillageSettlementsTab;
