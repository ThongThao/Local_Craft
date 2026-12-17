import React, { useState } from 'react';
import { RefundSummaryDto } from '@/services/api';
import { formatVND } from '@/features/workshops/bookingUtils';

export interface RefundFormState {
  reason: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
}

export const EMPTY_REFUND_FORM: RefundFormState = {
  reason: '',
  bank_name: '',
  bank_account_number: '',
  bank_account_holder: '',
};

const POPULAR_VN_BANKS = [
  'Vietcombank',
  'VietinBank',
  'BIDV',
  'Agribank',
  'Techcombank',
  'MB Bank',
  'ACB',
  'VPBank',
  'TPBank',
  'Sacombank',
  'VIB',
  'HDBank',
];

export const validateRefundForm = (form: RefundFormState): string | null => {
  if (form.reason.trim().length < 5) {
    return 'Vui lòng nhập lý do hoàn tiền chi tiết (tối thiểu 5 ký tự).';
  }
  if (form.bank_name.trim().length < 2) {
    return 'Vui lòng chọn hoặc nhập tên ngân hàng nhận hoàn tiền.';
  }
  const cleanAcc = form.bank_account_number.trim().replace(/\s+/g, '');
  if (cleanAcc.length < 6 || !/^[a-zA-Z0-9]+$/.test(cleanAcc)) {
    return 'Số tài khoản ngân hàng không hợp lệ (tối thiểu 6 ký tự chữ/số).';
  }
  if (form.bank_account_holder.trim().length < 2) {
    return 'Vui lòng nhập đầy đủ tên chủ tài khoản nhận tiền.';
  }
  return null;
};

interface RefundRequestFormFieldsProps {
  value: RefundFormState;
  onChange: (next: RefundFormState) => void;
  refundAmountPreview?: number | string | null;
  policyNote?: string | null;
  error?: string | null;
  reasonPlaceholder?: string;
}

export const RefundRequestFormFields: React.FC<RefundRequestFormFieldsProps> = ({
  value,
  onChange,
  refundAmountPreview,
  policyNote,
  error,
  reasonPlaceholder,
}) => {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: 14,
        borderRadius: 12,
        background: '#FCF9F3',
        border: '1px solid #E6D8C5',
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 700, color: '#002720' }}>
        Thông tin yêu cầu hoàn tiền gửi Quản trị viên
      </div>

      {policyNote && (
        <div
          style={{
            padding: '9px 12px',
            borderRadius: 8,
            background: '#FEF3C7',
            color: '#92400E',
            fontSize: 12.5,
            lineHeight: 1.5,
          }}
        >
          {policyNote}
          {refundAmountPreview !== undefined && refundAmountPreview !== null && (
            <>
              {' '}
              Số tiền dự kiến hoàn: <strong>{formatVND(refundAmountPreview)}</strong>.
            </>
          )}
        </div>
      )}

      {error && (
        <div
          style={{
            padding: '8px 12px',
            borderRadius: 8,
            background: '#FEE2E2',
            color: '#991B1B',
            fontSize: 12.5,
            fontWeight: 600,
          }}
        >
          {error}
        </div>
      )}

      <div>
        <label className="profile-input-label" style={{ display: 'block', marginBottom: 4 }}>
          Lý do hủy / yêu cầu hoàn tiền *
        </label>
        <textarea
          className="profile-input-field"
          rows={2}
          required
          value={value.reason}
          onChange={(e) => onChange({ ...value, reason: e.target.value })}
          placeholder={
            reasonPlaceholder ||
            'Nhập rõ lý do hủy hoặc yêu cầu hoàn tiền (tối thiểu 5 ký tự)...'
          }
          style={{ width: '100%', resize: 'vertical' }}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <label className="profile-input-label" style={{ display: 'block', marginBottom: 4 }}>
            Ngân hàng nhận tiền *
          </label>
          <input
            type="text"
            list="lc-vn-banks-list"
            className="profile-input-field"
            required
            value={value.bank_name}
            onChange={(e) => onChange({ ...value, bank_name: e.target.value })}
            placeholder="Ví dụ: Vietcombank, MB Bank..."
            style={{ width: '100%' }}
          />
          <datalist id="lc-vn-banks-list">
            {POPULAR_VN_BANKS.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="profile-input-label" style={{ display: 'block', marginBottom: 4 }}>
            Số tài khoản *
          </label>
          <input
            type="text"
            className="profile-input-field"
            required
            value={value.bank_account_number}
            onChange={(e) => onChange({ ...value, bank_account_number: e.target.value })}
            placeholder="Nhập số tài khoản ngân hàng"
            style={{ width: '100%' }}
          />
        </div>
      </div>

      <div>
        <label className="profile-input-label" style={{ display: 'block', marginBottom: 4 }}>
          Tên chủ tài khoản (viết in hoa không dấu) *
        </label>
        <input
          type="text"
          className="profile-input-field"
          required
          value={value.bank_account_holder}
          onChange={(e) => onChange({ ...value, bank_account_holder: e.target.value.toUpperCase() })}
          placeholder="NGUYEN VAN A"
          style={{ width: '100%' }}
        />
      </div>
    </div>
  );
};

const REFUND_STATUS_META: Record<string, { label: string; bg: string; color: string; border: string }> = {
  REQUESTED: { label: 'Chờ Admin duyệt hoàn tiền', bg: '#FEF3C7', color: '#92400E', border: '#F59E0B' },
  APPROVED: { label: 'Admin đã duyệt hoàn tiền', bg: '#E0F2FE', color: '#075985', border: '#38BDF8' },
  PROCESSING: { label: 'Đang chuyển khoản hoàn tiền', bg: '#E0F2FE', color: '#075985', border: '#38BDF8' },
  COMPLETED: { label: 'Đã hoàn tiền thành công', bg: '#DCFCE7', color: '#166534', border: '#22C55E' },
  REJECTED: { label: 'Yêu cầu hoàn tiền bị từ chối', bg: '#FEE2E2', color: '#991B1B', border: '#EF4444' },
  FAILED: { label: 'Hoàn tiền thất bại', bg: '#FEE2E2', color: '#991B1B', border: '#EF4444' },
};

const formatRefundDateTime = (iso?: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${hh}:${mm}, ${dd}/${mo}/${d.getFullYear()}`;
};

export const RefundStatusBanner: React.FC<{
  refund: RefundSummaryDto;
  onUpdateBankInfo?: () => void;
}> = ({ refund, onUpdateBankInfo }) => {
  const [showBillLightbox, setShowBillLightbox] = useState(false);
  const status = (refund.status || '').toUpperCase();
  const meta = REFUND_STATUS_META[status] || REFUND_STATUS_META.REQUESTED;
  const isCompleted = status === 'COMPLETED';
  const isRejected = status === 'REJECTED' || status === 'FAILED';
  const isProcessing = status === 'PROCESSING' || status === 'APPROVED';

  const approvedNum = Number(refund.amount_approved ?? 0);
  const requestedNum = Number(refund.amount_requested ?? 0);
  const effectiveAmount =
    refund.amount_approved !== undefined && refund.amount_approved !== null && approvedNum > 0
      ? refund.amount_approved
      : refund.amount_requested;
  const showRequestedDiff =
    (isCompleted || isProcessing) &&
    refund.amount_approved !== undefined &&
    refund.amount_approved !== null &&
    requestedNum > 0 &&
    Math.abs(approvedNum - requestedNum) >= 1;

  const amountLabel = isCompleted
    ? 'Số tiền đã được hoàn'
    : isProcessing
      ? 'Số tiền duyệt hoàn'
      : isRejected
        ? 'Số tiền yêu cầu hoàn'
        : 'Số tiền dự kiến hoàn';

  const processedAtText = formatRefundDateTime(refund.processed_at);

  return (
    <div
      style={{
        padding: '13px 15px',
        borderRadius: 12,
        background: meta.bg,
        border: `1px solid ${meta.border}`,
        color: meta.color,
        fontSize: 13,
        lineHeight: 1.55,
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <strong style={{ fontSize: 13.5 }}>
          {isCompleted ? '✓ ' : ''}
          {meta.label} ({refund.refund_code})
        </strong>
        {processedAtText && (isCompleted || isRejected) && (
          <span style={{ fontSize: 11.5, opacity: 0.85 }}>{processedAtText}</span>
        )}
      </div>

      <div
        style={{
          marginTop: 8,
          padding: '8px 11px',
          borderRadius: 9,
          background: 'rgba(255, 255, 255, 0.72)',
          border: `1px dashed ${meta.border}`,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontWeight: 600 }}>{amountLabel}:</span>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <strong
            style={{
              fontSize: isCompleted ? 16.5 : 15,
              fontWeight: 800,
              textDecoration: isRejected ? 'line-through' : 'none',
            }}
          >
            {isCompleted ? `+${formatVND(effectiveAmount)}` : formatVND(effectiveAmount)}
          </strong>
          {showRequestedDiff && (
            <span style={{ fontSize: 11.5, opacity: 0.8 }}>
              (Yêu cầu: {formatVND(refund.amount_requested)})
            </span>
          )}
        </div>
      </div>

      <div style={{ marginTop: 7 }}>
        <span>Lý do: </span>
        <span>{refund.reason}</span>
      </div>
      {refund.bank_account_number ? (
        <div style={{ marginTop: 4 }}>
          TK nhận: <strong>{refund.bank_name}</strong> · <strong>{refund.bank_account_number}</strong> ({refund.bank_account_holder})
        </div>
      ) : (
        <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>Chưa có thông tin tài khoản nhận tiền.</span>
          {onUpdateBankInfo && status === 'REQUESTED' && (
            <button
              type="button"
              onClick={onUpdateBankInfo}
              style={{
                padding: '4px 10px',
                borderRadius: 8,
                border: `1px solid ${meta.color}`,
                background: '#FFFFFF',
                color: meta.color,
                fontWeight: 700,
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              Bổ sung TK nhận tiền
            </button>
          )}
        </div>
      )}
      {refund.admin_note && (
        <div style={{ marginTop: 4 }}>
          Ghi chú Quản trị viên: <strong>{refund.admin_note}</strong>
        </div>
      )}

      {refund.transfer_proof_url && (
        <div
          style={{
            marginTop: 10,
            padding: '8px 10px',
            borderRadius: 10,
            background: 'rgba(255, 255, 255, 0.85)',
            border: `1px solid ${meta.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img
              src={refund.transfer_proof_url}
              alt={`Bill chuyển khoản ${refund.refund_code}`}
              onClick={() => setShowBillLightbox(true)}
              style={{
                width: 48,
                height: 48,
                objectFit: 'cover',
                borderRadius: 8,
                border: '1px solid #d1d5db',
                cursor: 'pointer',
              }}
            />
            <div>
              <div style={{ fontWeight: 700, fontSize: 12.5 }}>Ảnh bill chuyển khoản xác nhận</div>
              <div style={{ fontSize: 11.5, opacity: 0.85 }}>Bấm để phóng to biên lai hoàn tiền</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowBillLightbox(true)}
            style={{
              padding: '5px 11px',
              borderRadius: 8,
              border: `1px solid ${meta.color}`,
              background: '#FFFFFF',
              color: meta.color,
              fontWeight: 700,
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            Xem bill CK
          </button>
        </div>
      )}

      {showBillLightbox && refund.transfer_proof_url && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ảnh bill chuyển khoản hoàn tiền"
          onClick={() => setShowBillLightbox(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 12000,
            background: 'rgba(0, 20, 16, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: 16,
              maxWidth: 520,
              width: '100%',
              padding: 18,
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
              color: '#002720',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
              }}
            >
              <strong style={{ fontSize: 15 }}>
                Biên lai chuyển khoản hoàn tiền ({refund.refund_code})
              </strong>
              <button
                type="button"
                onClick={() => setShowBillLightbox(false)}
                style={{
                  border: '1px solid #d4c5ab',
                  background: '#faf7f1',
                  color: '#002720',
                  borderRadius: 8,
                  padding: '4px 10px',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Đóng
              </button>
            </div>
            <img
              src={refund.transfer_proof_url}
              alt={`Biên lai chuyển khoản ${refund.refund_code}`}
              style={{
                width: '100%',
                maxHeight: '70vh',
                objectFit: 'contain',
                borderRadius: 10,
                border: '1px solid #e6d8c5',
                background: '#fcfaf6',
                display: 'block',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
