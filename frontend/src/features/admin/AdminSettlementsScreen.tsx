import React, { useCallback, useEffect, useState } from 'react';
import Modal from '@/components/ui/Modal';
import { uploadApi } from '@/services/api';
import {
  AdminSettlementListDto,
  VillageSettlementDto,
  adminSettlementsApi,
} from '@/services/api/adminReports';
import '@/styles/admin/admin-reports.css';

interface AdminSettlementsScreenProps {
  onDataChanged: () => void;
  onShowToast: (msg: string) => void;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  REQUESTED: { label: 'Chờ duyệt', cls: 'requested' },
  PROCESSING: { label: 'Đang chuyển khoản', cls: 'processing' },
  COMPLETED: { label: 'Đã tất toán', cls: 'completed' },
  REJECTED: { label: 'Đã từ chối', cls: 'rejected' },
  CANCELLED: { label: 'Đã hủy', cls: 'cancelled' },
};

const VN_BANK_CODE_MAP: Array<{ code: string; keywords: string[] }> = [
  { code: 'VCB', keywords: ['vietcombank', 'vcb'] },
  { code: 'ICB', keywords: ['vietinbank', 'icb'] },
  { code: 'BIDV', keywords: ['bidv'] },
  { code: 'VBA', keywords: ['agribank', 'vba'] },
  { code: 'TCB', keywords: ['techcombank', 'tcb'] },
  { code: 'MB', keywords: ['mbbank', 'mb bank', 'mb'] },
  { code: 'ACB', keywords: ['acb'] },
  { code: 'VPB', keywords: ['vpbank', 'vpb'] },
  { code: 'TPB', keywords: ['tpbank', 'tpb'] },
  { code: 'STB', keywords: ['sacombank', 'stb'] },
  { code: 'HDB', keywords: ['hdbank', 'hdb'] },
  { code: 'SHB', keywords: ['shb'] },
  { code: 'VIB', keywords: ['vib'] },
  { code: 'OCB', keywords: ['ocb'] },
  { code: 'MSB', keywords: ['msb'] },
  { code: 'LPB', keywords: ['lpbank', 'lpb'] },
];

const buildVietQrUrl = (s: VillageSettlementDto): string | null => {
  const raw = (s.bank_name || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
  const accNo = (s.bank_account_number || '').replace(/\s+/g, '');
  if (!raw || !accNo) return null;

  let code = '';
  for (const item of VN_BANK_CODE_MAP) {
    if (item.keywords.some((kw) => raw === kw || raw.includes(kw))) {
      code = item.code;
      break;
    }
  }
  if (!code) {
    const clean = raw.replace(/[^a-z0-9]/g, '').toUpperCase();
    if (clean.length < 2) return null;
    code = clean;
  }

  const query = new URLSearchParams();
  const amt = Math.round(Number(s.payout_amount || 0));
  if (amt > 0) query.set('amount', String(amt));
  query.set('addInfo', `Tat toan ${s.settlement_code}`);
  if (s.bank_account_holder?.trim()) query.set('accountName', s.bank_account_holder.trim());
  return `https://img.vietqr.io/image/${encodeURIComponent(code)}-${encodeURIComponent(accNo)}-compact2.png?${query.toString()}`;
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

export const AdminSettlementsScreen: React.FC<AdminSettlementsScreenProps> = ({
  onDataChanged,
  onShowToast,
}) => {
  const [data, setData] = useState<AdminSettlementListDto | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const [selected, setSelected] = useState<VillageSettlementDto | null>(null);
  const [adminNote, setAdminNote] = useState<string>('');
  const [proofUrl, setProofUrl] = useState<string>('');
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const loadList = useCallback(async (st: string, q: string) => {
    setIsLoading(true);
    try {
      const res = await adminSettlementsApi.list({ status: st, search: q });
      if (res.success && res.data) {
        setData(res.data);
      }
    } catch {
      onShowToast('Không thể tải danh sách yêu cầu tất toán.');
    } finally {
      setIsLoading(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadList(statusFilter, search);
    }, 200);
    return () => window.clearTimeout(t);
  }, [statusFilter, search, loadList]);

  const openModal = (item: VillageSettlementDto) => {
    setSelected(item);
    setAdminNote(item.admin_note || '');
    setProofUrl(item.transfer_proof_url || '');
  };

  const handleUploadProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const res = await uploadApi.uploadImage(file, 'localcraft/settlements');
      if (res.success && res.data) {
        setProofUrl(res.data.secure_url || res.data.url);
        onShowToast('Đã tải ảnh bill chuyển khoản lên thành công.');
      } else {
        onShowToast(res.message || 'Tải ảnh thất bại.');
      }
    } catch {
      onShowToast('Lỗi tải ảnh chứng từ.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleAction = async (action: 'APPROVE' | 'COMPLETE' | 'REJECT') => {
    if (!selected) return;
    if (action === 'REJECT' && !adminNote.trim()) {
      onShowToast('Vui lòng nhập lý do từ chối yêu cầu tất toán.');
      return;
    }
    if (action === 'COMPLETE' && !proofUrl.trim()) {
      onShowToast('Vui lòng tải ảnh bill xác nhận chuyển khoản trước khi hoàn tất.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await adminSettlementsApi.action(selected.settlement_id, {
        action,
        admin_note: adminNote.trim() || undefined,
        transfer_proof_url: action === 'COMPLETE' ? proofUrl : undefined,
      });
      if (res.success && res.data) {
        onShowToast(res.message || 'Cập nhật trạng thái tất toán thành công.');
        if (action === 'APPROVE') {
          // Stay in modal and immediately show VietQR for transfer
          setSelected(res.data);
        } else {
          setSelected(null);
        }
        await loadList(statusFilter, search);
        onDataChanged();
      } else {
        onShowToast(res.message || 'Không thể xử lý yêu cầu tất toán.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Lỗi khi xử lý yêu cầu tất toán.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const sum = data?.summary;
  const rows = data?.settlements || [];

  return (
    <div className="arp-root">
      {/* 4 Focused KPIs (Page Title rendered by AdminHeader) */}
      <div className="arp-kpi-grid">
        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Yêu cầu chờ duyệt</span>
            <span className="arp-kpi-badge neutral">Mới gửi</span>
          </div>
          <div className="arp-kpi-value accent">{isLoading ? '—' : sum?.requested_count || 0}</div>
          <div className="arp-kpi-sub">Đang chờ Admin kiểm tra &amp; duyệt</div>
        </div>

        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Đang chuyển khoản</span>
            <span className="arp-kpi-badge neutral">VietQR</span>
          </div>
          <div className="arp-kpi-value">{isLoading ? '—' : sum?.processing_count || 0}</div>
          <div className="arp-kpi-sub">Tổng chờ chi: {formatVND(sum?.pending_payout_total)}</div>
        </div>

        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Tổng đã tất toán</span>
            <span className="arp-kpi-badge up">{sum?.completed_count || 0} phiếu</span>
          </div>
          <div className="arp-kpi-value">{isLoading ? '—' : formatVND(sum?.total_settled_payout)}</div>
          <div className="arp-kpi-sub">Số tiền thực đã chuyển về làng nghề</div>
        </div>

        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Phí nền tảng đã thu</span>
            <span className="arp-kpi-badge neutral">10%</span>
          </div>
          <div className="arp-kpi-value">{isLoading ? '—' : formatVND(sum?.total_platform_fee_collected)}</div>
          <div className="arp-kpi-sub">Khấu trừ từ các phiếu đã hoàn tất</div>
        </div>
      </div>

      <div className="arp-notice">
        <strong>Quy trình tất toán:</strong> Chỉ Làng nghề mới có thể gửi yêu cầu tất toán dựa trên doanh thu (VNPay + COD) của{' '}
        <strong>đơn hàng đã hoàn tất (COMPLETED)</strong> và <strong>workshop đã kết thúc</strong>. Admin kiểm tra, nhấn{' '}
        <strong>Chấp nhận duyệt</strong> để hiện mã VietQR chuyển khoản, sau đó đính kèm bill xác nhận để đánh dấu{' '}
        <strong>Đã tất toán</strong>.
      </div>

      <section className="arp-card">
        <div className="arp-toolbar">
          <div className="arp-toolbar-left">
            <input
              type="text"
              className="arp-search"
              placeholder="Tìm mã phiếu, tên làng nghề, STK..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="arp-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACTIONABLE">Cần xử lý (Chờ duyệt + Đang CK)</option>
              <option value="REQUESTED">Chờ duyệt</option>
              <option value="PROCESSING">Đang chuyển khoản</option>
              <option value="COMPLETED">Đã tất toán</option>
              <option value="REJECTED">Đã từ chối</option>
            </select>
          </div>
        </div>

        <div className="arp-table-wrap">
          <table className="arp-table">
            <thead>
              <tr>
                <th>Mã phiếu</th>
                <th>Làng nghề yêu cầu</th>
                <th className="arp-num">DT đối soát</th>
                <th className="arp-num">Phí nền tảng</th>
                <th className="arp-num">Thực chuyển</th>
                <th>Tài khoản nhận</th>
                <th>Trạng thái</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="arp-empty">
                    Chưa có yêu cầu tất toán nào từ các làng nghề.
                  </td>
                </tr>
              ) : (
                rows.map((s) => {
                  const meta = STATUS_META[s.status] || { label: s.status, cls: 'cancelled' };
                  return (
                    <tr key={s.settlement_id}>
                      <td>
                        <div className="arp-village-name">{s.settlement_code}</div>
                        <div className="arp-village-sub">{formatDateVN(s.created_at)}</div>
                      </td>
                      <td>
                        <div className="arp-village-name">{s.village_name}</div>
                        <div className="arp-village-sub">{s.requested_by_name}</div>
                      </td>
                      <td className="arp-num">
                        {formatVND(s.total_settlement_base || (s.gross_revenue + (s.cod_revenue || 0)))}
                        <div className="arp-village-sub">
                          VNPay {formatVND(s.gross_revenue)} · COD {formatVND(s.cod_revenue)}
                        </div>
                      </td>
                      <td className="arp-num">
                        −{formatVND(s.platform_fee_amount)}
                        <div className="arp-village-sub">({s.platform_fee_rate}%)</div>
                      </td>
                      <td className="arp-num">
                        <strong style={{ color: '#002720' }}>{formatVND(s.payout_amount)}</strong>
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
                        <button
                          type="button"
                          className={`arp-btn arp-btn-sm ${
                            s.status === 'REQUESTED'
                              ? 'arp-btn-primary'
                              : s.status === 'PROCESSING'
                              ? 'arp-btn-clay'
                              : 'arp-btn-secondary'
                          }`}
                          onClick={() => openModal(s)}
                        >
                          {s.status === 'REQUESTED'
                            ? 'Xem & Duyệt'
                            : s.status === 'PROCESSING'
                            ? 'VietQR & Hoàn tất'
                            : 'Xem chi tiết'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Review / VietQR / Complete Modal */}
      <Modal
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={
          selected ? `Xử lý tất toán ${selected.settlement_code} — ${selected.village_name}` : 'Chi tiết tất toán'
        }
      >
        {selected && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="arp-kv-panel">
              <div className="arp-kv-row">
                <span>Doanh thu VNPay đã hoàn thành</span>
                <strong>{formatVND(selected.gross_revenue)}</strong>
              </div>
              <div className="arp-kv-row">
                <span>Doanh thu COD đã hoàn thành</span>
                <strong>{formatVND(selected.cod_revenue)}</strong>
              </div>
              <div className="arp-kv-row">
                <span>Tổng doanh thu đối soát (VNPay + COD)</span>
                <strong>{formatVND(selected.total_settlement_base || (selected.gross_revenue + (selected.cod_revenue || 0)))}</strong>
              </div>
              <div className="arp-kv-row">
                <span>Khấu trừ phí nền tảng ({selected.platform_fee_rate}%)</span>
                <strong style={{ color: '#984628' }}>−{formatVND(selected.platform_fee_amount)}</strong>
              </div>
              <div className="arp-kv-divider" />
              <div className="arp-kv-row highlight">
                <span>Số tiền thực chuyển cho làng nghề</span>
                <span>{formatVND(selected.payout_amount)}</span>
              </div>
            </div>

            {selected.note && (
              <div className="arp-notice">
                <strong>Ghi chú từ Làng nghề:</strong> {selected.note}
              </div>
            )}

            {/* Step 1: REQUESTED -> Review & Approve/Reject (NO QR yet until approved) */}
            {selected.status === 'REQUESTED' && (
              <>
                <div className="arp-kv-panel">
                  <div className="arp-kv-row">
                    <span>Ngân hàng nhận</span>
                    <strong>{selected.bank_name}</strong>
                  </div>
                  <div className="arp-kv-row">
                    <span>Số tài khoản</span>
                    <strong>{selected.bank_account_number}</strong>
                  </div>
                  <div className="arp-kv-row">
                    <span>Chủ tài khoản</span>
                    <strong>{selected.bank_account_holder}</strong>
                  </div>
                </div>

                <div className="arp-field">
                  <label>Ghi chú của Admin (bắt buộc nếu từ chối)</label>
                  <textarea
                    rows={2}
                    placeholder="Nhập ghi chú duyệt hoặc lý do từ chối..."
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                  />
                </div>

                <div className="arp-modal-actions">
                  <button
                    type="button"
                    className="arp-btn arp-btn-danger"
                    disabled={isSubmitting}
                    onClick={() => handleAction('REJECT')}
                  >
                    Từ chối yêu cầu
                  </button>
                  <button
                    type="button"
                    className="arp-btn arp-btn-primary"
                    disabled={isSubmitting}
                    onClick={() => handleAction('APPROVE')}
                  >
                    {isSubmitting ? 'Đang duyệt...' : 'Chấp nhận duyệt & Hiện VietQR'}
                  </button>
                </div>
              </>
            )}

            {/* Step 2: PROCESSING -> Display VietQR + Upload Bill + Confirm Completed */}
            {selected.status === 'PROCESSING' && (
              <>
                <div className="arp-qr-box">
                  {buildVietQrUrl(selected) ? (
                    <img
                      src={buildVietQrUrl(selected) as string}
                      alt="VietQR tất toán làng nghề"
                      className="arp-qr-img"
                    />
                  ) : (
                    <div className="arp-village-sub">Không tạo được mã QR tự động, vui lòng chuyển theo thông tin dưới.</div>
                  )}
                  <div style={{ fontSize: 12.5, textAlign: 'center', color: '#46504d' }}>
                    <strong>{selected.bank_name}</strong> · STK: <strong>{selected.bank_account_number}</strong>
                    <br />
                    Chủ TK: <strong>{selected.bank_account_holder}</strong>
                  </div>
                </div>

                <div className="arp-field">
                  <label>Đính kèm ảnh bill xác nhận chuyển khoản (bắt buộc)</label>
                  <input type="file" accept="image/*" onChange={handleUploadProof} disabled={isUploading} />
                  {proofUrl && (
                    <a href={proofUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12.5, color: '#002720', fontWeight: 600 }}>
                      Xem ảnh bill đã tải lên ↗
                    </a>
                  )}
                </div>

                <div className="arp-field">
                  <label>Ghi chú xác nhận</label>
                  <textarea
                    rows={2}
                    placeholder="VD: Đã chuyển khoản tất toán thành công qua VietQR..."
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                  />
                </div>

                <div className="arp-modal-actions">
                  <button
                    type="button"
                    className="arp-btn arp-btn-danger"
                    disabled={isSubmitting}
                    onClick={() => handleAction('REJECT')}
                  >
                    Từ chối
                  </button>
                  <button
                    type="button"
                    className="arp-btn arp-btn-primary"
                    disabled={isSubmitting || isUploading || !proofUrl.trim()}
                    onClick={() => handleAction('COMPLETE')}
                  >
                    {isSubmitting ? 'Đang xác nhận...' : 'Xác nhận đã tất toán'}
                  </button>
                </div>
              </>
            )}

            {/* Step 3: COMPLETED or REJECTED -> Read-only summary */}
            {(selected.status === 'COMPLETED' || selected.status === 'REJECTED') && (
              <>
                <div className="arp-kv-panel">
                  <div className="arp-kv-row">
                    <span>Trạng thái</span>
                    <span className={`arp-pill ${STATUS_META[selected.status]?.cls || 'cancelled'}`}>
                      {STATUS_META[selected.status]?.label || selected.status}
                    </span>
                  </div>
                  <div className="arp-kv-row">
                    <span>Tài khoản nhận</span>
                    <strong>{selected.bank_name} · {selected.bank_account_number}</strong>
                  </div>
                  {selected.settled_at && (
                    <div className="arp-kv-row">
                      <span>Thời gian xử lý</span>
                      <strong>{formatDateVN(selected.settled_at)}</strong>
                    </div>
                  )}
                  {selected.admin_note && (
                    <div className="arp-kv-row">
                      <span>Ghi chú Admin</span>
                      <strong>{selected.admin_note}</strong>
                    </div>
                  )}
                </div>
                {selected.transfer_proof_url && (
                  <a
                    href={selected.transfer_proof_url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: 13, color: '#002720', fontWeight: 600 }}
                  >
                    Mở ảnh bill chuyển khoản xác nhận ↗
                  </a>
                )}
                <div className="arp-modal-actions">
                  <button type="button" className="arp-btn arp-btn-secondary" onClick={() => setSelected(null)}>
                    Đóng
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default AdminSettlementsScreen;
