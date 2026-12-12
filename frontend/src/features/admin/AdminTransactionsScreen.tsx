import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Pagination from '@/components/ui/Pagination';
import {
  AdminPaymentTransactionDto,
  AdminRefundItemDto,
  AdminTransactionSummaryDto,
  adminApi,
  paymentsApi,
  uploadApi,
} from '@/services/api';

interface AdminTransactionsScreenProps {
  onDataChanged: () => void;
  onShowToast: (msg: string) => void;
}

type MainTab = 'payments' | 'refunds';
type RefundStatusFilter = 'ACTIONABLE' | 'REQUESTED' | 'PROCESSING' | 'COMPLETED' | 'REJECTED' | 'ALL';
type RefundModalMode = 'APPROVE_REQUEST' | 'COMPLETE_TRANSFER' | 'REJECT_REQUEST';

const PAGE_SIZE = 10;

const PAYMENT_STATUS_META: Record<string, { label: string; cls: string }> = {
  SUCCESS: { label: 'Thành công', cls: 'approved' },
  PENDING: { label: 'Chờ thanh toán', cls: 'pending' },
  REFUNDED: { label: 'Đã hoàn tiền', cls: 'hidden' },
  PARTIALLY_REFUNDED: { label: 'Hoàn một phần', cls: 'pending' },
  FAILED: { label: 'Thất bại', cls: 'rejected' },
  CANCELLED: { label: 'Đã hủy', cls: 'draft' },
};

const REFUND_STATUS_META: Record<string, { label: string; cls: string }> = {
  REQUESTED: { label: 'Chờ duyệt hoàn', cls: 'pending' },
  PROCESSING: { label: 'Đang chuyển khoản', cls: 'pending' },
  COMPLETED: { label: 'Đã hoàn tất', cls: 'approved' },
  REJECTED: { label: 'Đã từ chối', cls: 'rejected' },
};

const QUICK_APPROVE_NOTES = [
  'Đã kiểm tra hợp lệ, chấp nhận duyệt và tiến hành chuyển khoản hoàn tiền.',
  'Đủ điều kiện hoàn tiền theo chính sách làng nghề.',
];

const QUICK_COMPLETE_NOTES = [
  'Đã chuyển khoản hoàn tiền thành công qua ngân hàng (đính kèm ảnh bill xác nhận).',
  'Đã hoàn tất chuyển khoản VietQR tới tài khoản khách hàng.',
];

const QUICK_REJECT_NOTES = [
  'Thông tin tài khoản ngân hàng không hợp lệ, vui lòng liên hệ hỗ trợ để cập nhật lại.',
  'Yêu cầu không đủ điều kiện hoàn tiền theo chính sách hiện hành.',
];

const formatVND = (val?: number | null): string =>
  `${Math.round(Number(val || 0)).toLocaleString('vi-VN')} ₫`;

// Map Vietnamese bank names / abbreviations to VietQR bank codes
const VN_BANK_CODE_MAP: Array<{ code: string; keywords: string[] }> = [
  { code: 'VCB', keywords: ['vietcombank', 'vcb', 'ngoai thuong'] },
  { code: 'ICB', keywords: ['vietinbank', 'icb', 'cong thuong'] },
  { code: 'BIDV', keywords: ['bidv', 'dau tu va phat trien'] },
  { code: 'VBA', keywords: ['agribank', 'vba', 'nong nghiep'] },
  { code: 'TCB', keywords: ['techcombank', 'tcb', 'ky thuong'] },
  { code: 'MB', keywords: ['mbbank', 'mb bank', 'quan doi', 'mb'] },
  { code: 'ACB', keywords: ['acb', 'a chau'] },
  { code: 'VPB', keywords: ['vpbank', 'vpb', 'viet nam thinh vuong'] },
  { code: 'TPB', keywords: ['tpbank', 'tpb', 'tien phong'] },
  { code: 'STB', keywords: ['sacombank', 'stb', 'sai gon thuong tin'] },
  { code: 'HDB', keywords: ['hdbank', 'hdb', 'phat trien tp'] },
  { code: 'SHB', keywords: ['shb', 'sai gon ha noi'] },
  { code: 'VIB', keywords: ['vib', 'quoc te'] },
  { code: 'OCB', keywords: ['ocb', 'phuong dong'] },
  { code: 'MSB', keywords: ['msb', 'hang hai'] },
  { code: 'SEAB', keywords: ['seabank', 'dong nam a'] },
  { code: 'EIB', keywords: ['eximbank', 'eib', 'xuat nhap khau'] },
  { code: 'LPB', keywords: ['lpbank', 'lienvietpostbank', 'buu dien lien viet', 'lpb'] },
  { code: 'NAB', keywords: ['namabank', 'nam a'] },
  { code: 'ABB', keywords: ['abbank', 'an binh'] },
  { code: 'BAB', keywords: ['bacabank', 'bac a'] },
  { code: 'NCB', keywords: ['ncb', 'quoc dan'] },
  { code: 'PVCB', keywords: ['pvcombank', 'dai chung'] },
  { code: 'SCB', keywords: ['scb', 'sai gon'] },
  { code: 'KLB', keywords: ['kienlongbank', 'kien long'] },
  { code: 'BVB', keywords: ['baovietbank', 'bao viet'] },
  { code: 'CAKE', keywords: ['cake'] },
  { code: 'TIMO', keywords: ['timo'] },
  { code: 'SHBVN', keywords: ['shinhan'] },
  { code: 'WVN', keywords: ['woori'] },
];

const resolveVietQrBankCode = (bankName?: string | null): string | null => {
  const raw = (bankName || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
  if (!raw) return null;
  for (const item of VN_BANK_CODE_MAP) {
    if (item.keywords.some((kw) => raw === kw || raw.includes(kw))) {
      return item.code;
    }
  }
  const clean = raw.replace(/[^a-z0-9]/g, '').toUpperCase();
  return clean.length >= 2 ? clean : null;
};

const buildVietQrUrl = (params: {
  bankName?: string | null;
  accountNumber?: string | null;
  accountHolder?: string | null;
  amount?: number | null;
  addInfo?: string | null;
}): string | null => {
  const bankCode = resolveVietQrBankCode(params.bankName);
  const accNo = (params.accountNumber || '').replace(/\s+/g, '');
  if (!bankCode || !accNo) return null;
  const query = new URLSearchParams();
  const amt = Math.round(Number(params.amount || 0));
  if (amt > 0) query.set('amount', String(amt));
  if (params.addInfo?.trim()) query.set('addInfo', params.addInfo.trim());
  if (params.accountHolder?.trim()) query.set('accountName', params.accountHolder.trim());
  return `https://img.vietqr.io/image/${encodeURIComponent(bankCode)}-${encodeURIComponent(accNo)}-compact2.png?${query.toString()}`;
};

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

export const AdminTransactionsScreen: React.FC<AdminTransactionsScreenProps> = ({
  onDataChanged,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<MainTab>('payments');

  const [summary, setSummary] = useState<AdminTransactionSummaryDto>({
    total_payments: 0,
    success_payments: 0,
    pending_payments: 0,
    failed_payments: 0,
    refunded_payments: 0,
    gross_revenue: 0,
    total_refunded_amount: 0,
    net_revenue: 0,
    refunds_total: 0,
    refunds_requested: 0,
    refunds_processing: 0,
    refunds_completed: 0,
    refunds_rejected: 0,
    pending_refund_amount: 0,
  });
  const [payments, setPayments] = useState<AdminPaymentTransactionDto[]>([]);
  const [refunds, setRefunds] = useState<AdminRefundItemDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [txTypeFilter, setTxTypeFilter] = useState<string>('ALL');
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>('ALL');
  const [refundStatusFilter, setRefundStatusFilter] = useState<RefundStatusFilter>('ALL');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  // Payment receipt modal (transaction details only — NO order detail)
  const [viewingPayment, setViewingPayment] = useState<AdminPaymentTransactionDto | null>(null);
  // Transfer bill lightbox modal
  const [viewingBillRefund, setViewingBillRefund] = useState<AdminRefundItemDto | null>(null);

  // Refund 2-step review modal
  const [reviewingRefund, setReviewingRefund] = useState<AdminRefundItemDto | null>(null);
  const [refundModalMode, setRefundModalMode] = useState<RefundModalMode>('APPROVE_REQUEST');
  const [approvedAmountInput, setApprovedAmountInput] = useState<string>('');
  const [adminNoteInput, setAdminNoteInput] = useState<string>('');
  const [transferProofUrl, setTransferProofUrl] = useState<string>('');
  const [isUploadingBill, setIsUploadingBill] = useState<boolean>(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [isSubmittingRefund, setIsSubmittingRefund] = useState<boolean>(false);
  const [failedQrIds, setFailedQrIds] = useState<Record<string, boolean>>({});
  const billFileInputRef = useRef<HTMLInputElement | null>(null);

  const latestReqRef = useRef<number>(0);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 280);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const fetchTransactions = useCallback(async () => {
    const reqId = ++latestReqRef.current;
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await adminApi.getTransactions({
        search: debouncedSearch || undefined,
        payment_status: paymentStatusFilter,
        payment_method: methodFilter,
        transaction_type: txTypeFilter,
        refund_status: refundStatusFilter,
        from_date: fromDate || undefined,
        to_date: toDate || undefined,
      });
      if (reqId !== latestReqRef.current) return;
      if (res.success && res.data) {
        if (res.data.summary) setSummary(res.data.summary);
        setPayments(Array.isArray(res.data.payments) ? res.data.payments : []);
        setRefunds(Array.isArray(res.data.refunds) ? res.data.refunds : []);
      } else {
        setLoadError(res.message || 'Không thể tải dữ liệu giao dịch thanh toán.');
      }
    } catch (err: any) {
      if (reqId === latestReqRef.current) {
        setLoadError(err?.message || 'Lỗi kết nối khi tải dữ liệu giao dịch.');
      }
    } finally {
      if (reqId === latestReqRef.current) {
        setIsLoading(false);
      }
    }
  }, [
    debouncedSearch,
    paymentStatusFilter,
    methodFilter,
    txTypeFilter,
    refundStatusFilter,
    fromDate,
    toDate,
  ]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  // ESC closes modals
  useEffect(() => {
    if (!viewingPayment && !reviewingRefund && !viewingBillRefund) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!isSubmittingRefund && !isUploadingBill) {
          setViewingPayment(null);
          setReviewingRefund(null);
          setViewingBillRefund(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewingPayment, reviewingRefund, viewingBillRefund, isSubmittingRefund, isUploadingBill]);

  const openRefundModal = (rf: AdminRefundItemDto, mode: RefundModalMode) => {
    setReviewingRefund(rf);
    setRefundModalMode(mode);
    setApprovedAmountInput(
      String(
        rf.amount_approved !== null && rf.amount_approved !== undefined
          ? rf.amount_approved
          : rf.amount_requested
      )
    );
    setAdminNoteInput(mode === 'REJECT_REQUEST' ? '' : rf.admin_note || '');
    setTransferProofUrl(rf.transfer_proof_url || '');
    setRefundError(null);
  };

  const handleUploadBillFile = async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setRefundError('Vui lòng chọn tệp hình ảnh (JPG, PNG, WEBP) cho ảnh bill chuyển khoản.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setRefundError('Ảnh bill vượt quá giới hạn 10MB.');
      return;
    }
    setRefundError(null);
    setIsUploadingBill(true);
    try {
      const res = await uploadApi.uploadImage(file, 'localcraft/refund-bills');
      const uploadedUrl = res.data?.secure_url || res.data?.url;
      if (res.success && uploadedUrl) {
        setTransferProofUrl(uploadedUrl);
        onShowToast('Đã tải ảnh bill chuyển khoản lên thành công!');
      } else {
        setRefundError(res.message || 'Không thể tải ảnh bill chuyển khoản lên máy chủ.');
      }
    } catch (err: any) {
      setRefundError(err?.message || 'Lỗi kết nối khi tải ảnh bill chuyển khoản.');
    } finally {
      setIsUploadingBill(false);
      if (billFileInputRef.current) {
        billFileInputRef.current.value = '';
      }
    }
  };

  const handleSubmitRefundReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingRefund) return;

    const cleanNote = adminNoteInput.trim();
    const targetStatus: 'PROCESSING' | 'COMPLETED' | 'REJECTED' =
      refundModalMode === 'APPROVE_REQUEST'
        ? 'PROCESSING'
        : refundModalMode === 'COMPLETE_TRANSFER'
        ? 'COMPLETED'
        : 'REJECTED';

    if (targetStatus === 'REJECTED' && cleanNote.length < 5) {
      setRefundError('Vui lòng nhập lý do từ chối cụ thể (tối thiểu 5 ký tự) để thông báo tới khách hàng.');
      return;
    }

    if (targetStatus === 'COMPLETED' && !transferProofUrl.trim()) {
      setRefundError('Vui lòng tải lên ảnh bill chuyển khoản xác nhận trước khi đánh dấu hoàn tất.');
      return;
    }

    let amountNum: number | undefined;
    if (targetStatus !== 'REJECTED') {
      const parsed = Number(approvedAmountInput);
      if (Number.isNaN(parsed) || parsed <= 0) {
        setRefundError('Số tiền duyệt hoàn phải lớn hơn 0 ₫.');
        return;
      }
      if (reviewingRefund.payment_amount > 0 && parsed > reviewingRefund.payment_amount) {
        setRefundError(
          `Số tiền duyệt hoàn (${formatVND(parsed)}) không được vượt quá giá trị giao dịch gốc (${formatVND(reviewingRefund.payment_amount)}).`
        );
        return;
      }
      amountNum = parsed;
    }

    setRefundError(null);
    setIsSubmittingRefund(true);
    try {
      const res = await paymentsApi.reviewRefund(reviewingRefund.refund_id, {
        status: targetStatus,
        amount_approved: amountNum,
        admin_note: cleanNote || undefined,
        transfer_proof_url: targetStatus === 'COMPLETED' ? transferProofUrl.trim() : undefined,
      });
      if (res.success) {
        if (targetStatus === 'PROCESSING') {
          onShowToast(
            `Đã chấp nhận duyệt ${reviewingRefund.refund_code} — chuyển sang Đang chuyển khoản. Quét mã VietQR và gửi bill để hoàn tất.`
          );
          // Seamlessly transition modal to Step 2 (show VietQR + Bill upload)
          setReviewingRefund({
            ...reviewingRefund,
            status: 'PROCESSING',
            amount_approved: amountNum ?? reviewingRefund.amount_requested,
            admin_note: cleanNote || reviewingRefund.admin_note,
          });
          setRefundModalMode('COMPLETE_TRANSFER');
          setAdminNoteInput('');
        } else if (targetStatus === 'COMPLETED') {
          onShowToast(`Đã gửi bill xác nhận & hoàn tất hoàn tiền cho ${reviewingRefund.refund_code}!`);
          setReviewingRefund(null);
        } else {
          onShowToast(`Đã từ chối yêu cầu hoàn tiền ${reviewingRefund.refund_code}.`);
          setReviewingRefund(null);
        }
        await fetchTransactions();
        onDataChanged();
      } else {
        setRefundError(res.message || 'Không thể cập nhật yêu cầu hoàn tiền.');
      }
    } catch (err: any) {
      setRefundError(err?.message || 'Đã xảy ra lỗi khi xử lý yêu cầu hoàn tiền.');
    } finally {
      setIsSubmittingRefund(false);
    }
  };

  const handleExportCsv = () => {
    const rows =
      activeTab === 'payments'
        ? [
            ['Mã giao dịch', 'Mã cổng thanh toán', 'Loại', 'Mã tham chiếu', 'Khách hàng', 'Làng nghề', 'Phương thức', 'Số tiền (VND)', 'Đã hoàn (VND)', 'Trạng thái', 'Thời gian'],
            ...payments.map((p) => [
              p.payment_code,
              p.provider_transaction_id || '',
              p.transaction_type === 'ORDER' ? 'Đơn hàng' : 'Workshop',
              p.reference_code,
              p.customer_name,
              p.village_name,
              p.payment_method,
              String(Math.round(p.amount)),
              String(Math.round(p.refunded_amount)),
              p.status,
              formatDateTimeVN(p.paid_at || p.created_at),
            ]),
          ]
        : [
            ['Mã hoàn tiền', 'Mã giao dịch', 'Mã tham chiếu', 'Khách hàng', 'Ngân hàng', 'Số tài khoản', 'Chủ tài khoản', 'Yêu cầu (VND)', 'Đã duyệt (VND)', 'Trạng thái', 'Ngày yêu cầu'],
            ...refunds.map((r) => [
              r.refund_code,
              r.payment_code,
              r.reference_code,
              r.customer_name,
              r.bank_name,
              r.bank_account_number,
              r.bank_account_holder,
              String(Math.round(r.amount_requested)),
              r.amount_approved !== null && r.amount_approved !== undefined ? String(Math.round(r.amount_approved)) : '',
              r.status,
              formatDateTimeVN(r.requested_at || r.created_at),
            ]),
          ];

    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeTab === 'payments' ? 'localcraft-giao-dich.csv' : 'localcraft-hoan-tien.csv';
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('Đã xuất tệp CSV đối soát thành công.');
  };

  const actionableRefundCount = summary.refunds_requested + summary.refunds_processing;
  const activeList = activeTab === 'payments' ? payments : refunds;
  const totalPages = Math.ceil(activeList.length / PAGE_SIZE) || 1;
  const safePage = Math.max(1, Math.min(page, totalPages));

  const pagedPayments = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return payments.slice(start, start + PAGE_SIZE);
  }, [payments, safePage]);

  const pagedRefunds = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return refunds.slice(start, start + PAGE_SIZE);
  }, [refunds, safePage]);

  const hasFilters = Boolean(
    debouncedSearch ||
      txTypeFilter !== 'ALL' ||
      methodFilter !== 'ALL' ||
      paymentStatusFilter !== 'ALL' ||
      fromDate ||
      toDate
  );

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setTxTypeFilter('ALL');
    setMethodFilter('ALL');
    setPaymentStatusFilter('ALL');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  return (
    <div className="adm-prd-page">
      {/* 1. 4-Column Interactive Financial KPI Strip */}
      <section className="adm-prd-kpis" aria-label="Thống kê giao dịch và hoàn tiền">
        <button
          type="button"
          className={`adm-prd-kpi-card ${
            activeTab === 'payments' && paymentStatusFilter === 'ALL' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('payments');
            setPaymentStatusFilter('ALL');
            setPage(1);
          }}
        >
          <div className="adm-prd-kpi-top">
            <span className="adm-prd-kpi-label">Doanh thu thực thu (Net)</span>
            <span className="adm-prd-kpi-icon approved">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <line x1="12" y1="1" x2="12" y2="23" />
                <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
            </span>
          </div>
          <div className="adm-prd-kpi-value" style={{ fontSize: 22, color: '#0f6b47' }}>
            {formatVND(summary.net_revenue)}
          </div>
          <div className="adm-prd-kpi-sub">
            Tổng thu: {formatVND(summary.gross_revenue)}
          </div>
        </button>

        <button
          type="button"
          className={`adm-prd-kpi-card ${
            activeTab === 'payments' && paymentStatusFilter === 'SUCCESS' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('payments');
            setPaymentStatusFilter('SUCCESS');
            setPage(1);
          }}
        >
          <div className="adm-prd-kpi-top">
            <span className="adm-prd-kpi-label">Giao dịch thành công</span>
            <span className="adm-prd-kpi-icon approved">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <line x1="2" y1="10" x2="22" y2="10" />
              </svg>
            </span>
          </div>
          <div className="adm-prd-kpi-value">{summary.success_payments}</div>
          <div className="adm-prd-kpi-sub">
            Trên tổng {summary.total_payments} giao dịch · {summary.pending_payments} chờ TT
          </div>
        </button>

        <button
          type="button"
          className={`adm-prd-kpi-card ${
            activeTab === 'refunds' && refundStatusFilter === 'ACTIONABLE' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('refunds');
            setRefundStatusFilter('ACTIONABLE');
            setPage(1);
          }}
        >
          <div className="adm-prd-kpi-top">
            <span className="adm-prd-kpi-label">Chờ duyệt hoàn tiền</span>
            <span className="adm-prd-kpi-icon pending">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </span>
          </div>
          <div className={`adm-prd-kpi-value ${actionableRefundCount > 0 ? 'urgent' : ''}`}>
            {actionableRefundCount}
          </div>
          <div className="adm-prd-kpi-sub">
            Giá trị chờ hoàn: {formatVND(summary.pending_refund_amount)}
          </div>
        </button>

        <button
          type="button"
          className={`adm-prd-kpi-card ${
            activeTab === 'refunds' && refundStatusFilter === 'COMPLETED' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('refunds');
            setRefundStatusFilter('COMPLETED');
            setPage(1);
          }}
        >
          <div className="adm-prd-kpi-top">
            <span className="adm-prd-kpi-label">Đã hoàn tiền</span>
            <span className="adm-prd-kpi-icon hidden">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <polyline points="1 4 1 10 7 10" />
                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
              </svg>
            </span>
          </div>
          <div className="adm-prd-kpi-value" style={{ fontSize: 22, color: '#984628' }}>
            {formatVND(summary.total_refunded_amount)}
          </div>
          <div className="adm-prd-kpi-sub">
            {summary.refunds_completed} hoàn tất · {summary.refunds_rejected} từ chối
          </div>
        </button>
      </section>

      {/* 2. Main Transactions & Refunds Panel */}
      <section className="adm-prd-panel">
        <div className="adm-prd-tabs-header">
          <div className="adm-prd-mode-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'payments'}
              className={`adm-prd-mode-tab ${activeTab === 'payments' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('payments');
                setPage(1);
              }}
            >
              <span>Tra cứu giao dịch thanh toán</span>
              <span className="adm-prd-tab-badge">{summary.total_payments}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'refunds'}
              className={`adm-prd-mode-tab ${activeTab === 'refunds' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('refunds');
                setPage(1);
              }}
            >
              <span>Duyệt yêu cầu hoàn tiền</span>
              <span className={`adm-prd-tab-badge ${actionableRefundCount > 0 ? 'urgent' : ''}`}>
                {actionableRefundCount}
              </span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="adm-prd-btn hide"
              onClick={handleExportCsv}
              disabled={activeList.length === 0}
            >
              Xuất CSV đối soát
            </button>
            <button
              type="button"
              className="adm-prd-btn inspect"
              onClick={fetchTransactions}
              disabled={isLoading}
            >
              {isLoading ? 'Đang tải...' : 'Làm mới dữ liệu'}
            </button>
          </div>
        </div>

        {/* Sub-pills for Refunds tab */}
        {activeTab === 'refunds' && (
          <div className="adm-prd-subpills">
            <div className="adm-prd-pill-group">
              {(
                [
                  { id: 'ALL', label: `Tất cả (${summary.refunds_total})` },
                  { id: 'ACTIONABLE', label: `Cần xử lý (${actionableRefundCount})` },
                  { id: 'REQUESTED', label: `Chờ duyệt mới (${summary.refunds_requested})` },
                  { id: 'PROCESSING', label: `Đang chuyển khoản (${summary.refunds_processing})` },
                  { id: 'COMPLETED', label: `Đã hoàn tất (${summary.refunds_completed})` },
                  { id: 'REJECTED', label: `Đã từ chối (${summary.refunds_rejected})` },
                ] as Array<{ id: RefundStatusFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  className={`adm-prd-pill ${refundStatusFilter === pill.id ? 'active' : ''}`}
                  onClick={() => {
                    setRefundStatusFilter(pill.id);
                    setPage(1);
                  }}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 12.5, color: '#6b7672', fontWeight: 600 }}>
              {refunds.length} yêu cầu
            </span>
          </div>
        )}

        {/* Filter Bar */}
        <div className="adm-prd-filters">
          <div className="adm-prd-search-box">
            <svg
              className="adm-prd-search-icon"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              className="adm-prd-search-input"
              placeholder={
                activeTab === 'payments'
                  ? 'Tìm mã giao dịch, mã VNPay, mã tham chiếu, khách hàng, làng nghề...'
                  : 'Tìm mã hoàn tiền, mã giao dịch, khách hàng, số tài khoản...'
              }
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <select
            className="adm-prd-select"
            value={txTypeFilter}
            onChange={(e) => {
              setTxTypeFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo loại giao dịch"
          >
            <option value="ALL">Tất cả nguồn</option>
            <option value="ORDER">Đơn hàng sản phẩm</option>
            <option value="WORKSHOP">Đặt chỗ Workshop</option>
          </select>

          {activeTab === 'payments' && (
            <>
              <select
                className="adm-prd-select"
                value={methodFilter}
                onChange={(e) => {
                  setMethodFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Lọc theo phương thức"
              >
                <option value="ALL">Tất cả phương thức</option>
                <option value="VNPAY">VNPay</option>
                <option value="COD">COD (Tiền mặt)</option>
              </select>

              <select
                className="adm-prd-select"
                value={paymentStatusFilter}
                onChange={(e) => {
                  setPaymentStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Lọc theo trạng thái giao dịch"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="SUCCESS">Thành công</option>
                <option value="PENDING">Chờ thanh toán</option>
                <option value="REFUNDED">Đã hoàn tiền</option>
                <option value="PARTIALLY_REFUNDED">Hoàn một phần</option>
                <option value="FAILED">Thất bại</option>
                <option value="CANCELLED">Đã hủy</option>
              </select>
            </>
          )}

          <input
            type="date"
            className="adm-prd-select"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            title="Từ ngày"
          />
          <input
            type="date"
            className="adm-prd-select"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            title="Đến ngày"
          />

          {hasFilters && (
            <button type="button" className="adm-prd-btn hide" onClick={resetFilters}>
              Xóa lọc
            </button>
          )}
        </div>

        {/* Table Content */}
        {loadError ? (
          <div className="adm-prd-empty">
            <p style={{ color: '#b42318', fontWeight: 700, marginBottom: 10 }}>{loadError}</p>
            <button type="button" className="adm-prd-btn approve" onClick={fetchTransactions}>
              Thử tải lại
            </button>
          </div>
        ) : isLoading && activeList.length === 0 ? (
          <div className="adm-prd-empty">Đang tải dữ liệu giao dịch từ hệ thống...</div>
        ) : activeTab === 'payments' ? (
          payments.length === 0 ? (
            <div className="adm-prd-empty">
              <strong style={{ color: '#002720' }}>Không tìm thấy giao dịch thanh toán nào</strong>
              <div style={{ fontSize: 13, marginTop: 4 }}>Thử thay đổi bộ lọc hoặc khoảng thời gian.</div>
            </div>
          ) : (
            <div className="adm-prd-table-wrap">
              <table className="adm-prd-table" style={{ tableLayout: 'fixed', minWidth: 1020 }}>
                <colgroup>
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '13%' }} />
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '9%' }} />
                  <col style={{ width: '13%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '9%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Mã giao dịch &amp; Cổng TT</th>
                    <th>Nguồn &amp; Tham chiếu</th>
                    <th>Khách hàng &amp; Làng nghề</th>
                    <th style={{ textAlign: 'center' }}>Phương thức</th>
                    <th style={{ textAlign: 'right' }}>Số tiền</th>
                    <th style={{ textAlign: 'center' }}>Trạng thái</th>
                    <th style={{ textAlign: 'center' }}>Thời gian</th>
                    <th style={{ textAlign: 'right' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedPayments.map((p) => {
                    const st = PAYMENT_STATUS_META[p.status] || { label: p.status, cls: 'draft' };
                    return (
                      <tr key={p.payment_id}>
                        <td style={{ overflowWrap: 'anywhere' }}>
                          <div style={{ fontWeight: 800, color: '#002720', fontSize: 13.5 }}>
                            {p.payment_code}
                          </div>
                          {p.provider_transaction_id && (
                            <div style={{ fontSize: 11.5, color: '#64706c', marginTop: 2 }}>
                              Cổng: <code>{p.provider_transaction_id}</code>
                            </div>
                          )}
                        </td>

                        <td style={{ overflowWrap: 'anywhere' }}>
                          <span className="adm-prd-cat-chip">
                            {p.transaction_type === 'ORDER' ? 'Đơn hàng' : 'Workshop'}
                          </span>
                          <div style={{ fontSize: 12.5, fontWeight: 700, color: '#002720', marginTop: 4 }}>
                            {p.reference_code}
                          </div>
                        </td>

                        <td>
                          <div style={{ fontWeight: 700, color: '#002720' }}>{p.customer_name}</div>
                          <div style={{ fontSize: 12, color: '#64706c', marginTop: 2 }}>
                            {p.village_name || '—'}
                          </div>
                        </td>

                        <td style={{ textAlign: 'center' }}>
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: 800,
                              padding: '3px 9px',
                              borderRadius: 8,
                              background: p.payment_method === 'VNPAY' ? '#eef4ff' : '#f4efe5',
                              color: p.payment_method === 'VNPAY' ? '#1d4ed8' : '#53493b',
                              display: 'inline-block',
                            }}
                          >
                            {p.payment_method || 'KHÁC'}
                          </span>
                        </td>

                        <td style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 800, color: '#984628', whiteSpace: 'nowrap' }}>
                            {formatVND(p.amount)}
                          </div>
                          {p.refunded_amount > 0 && (
                            <div style={{ fontSize: 11.5, color: '#b42318', marginTop: 2, whiteSpace: 'nowrap' }}>
                              Đã hoàn: -{formatVND(p.refunded_amount)}
                            </div>
                          )}
                        </td>

                        <td style={{ textAlign: 'center' }}>
                          <span className={`adm-prd-status-pill ${st.cls}`}>
                            <span className="dot" />
                            {st.label}
                          </span>
                        </td>

                        <td style={{ textAlign: 'center', fontSize: 12, color: '#5c6763', lineHeight: 1.4 }}>
                          {formatDateTimeVN(p.paid_at || p.created_at)}
                        </td>

                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="adm-prd-btn inspect"
                            onClick={() => setViewingPayment(p)}
                          >
                            Biên lai
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : refunds.length === 0 ? (
          <div className="adm-prd-empty">
            <strong style={{ color: '#002720' }}>Không có yêu cầu hoàn tiền nào trong mục này</strong>
            <div style={{ fontSize: 13, marginTop: 4 }}>
              Mọi yêu cầu hoàn tiền đã được xử lý hoặc chưa phát sinh yêu cầu mới.
            </div>
          </div>
        ) : (
          <div className="adm-prd-table-wrap">
            <table className="adm-prd-table" style={{ tableLayout: 'fixed', minWidth: 1020 }}>
              <colgroup>
                <col style={{ width: '18%' }} />
                <col style={{ width: '24%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '16%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Mã hoàn tiền &amp; Giao dịch</th>
                  <th>Khách hàng &amp; Lý do</th>
                  <th style={{ textAlign: 'right' }}>Số tiền hoàn</th>
                  <th style={{ textAlign: 'center' }}>Trạng thái</th>
                  <th style={{ textAlign: 'center' }}>QR / Bill CK</th>
                  <th style={{ textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {pagedRefunds.map((rf) => {
                  const st = REFUND_STATUS_META[rf.status] || { label: rf.status, cls: 'draft' };
                  const isRequested = rf.status === 'REQUESTED';
                  const isProcessing = rf.status === 'PROCESSING';
                  const isCompleted = rf.status === 'COMPLETED';
                  return (
                    <tr key={rf.refund_id}>
                      <td style={{ overflowWrap: 'anywhere' }}>
                        <div style={{ fontWeight: 800, color: '#002720' }}>{rf.refund_code}</div>
                        <div style={{ fontSize: 12, color: '#64706c', marginTop: 2 }}>
                          GD: {rf.payment_code}
                        </div>
                        <div style={{ fontSize: 11.5, color: '#8a928f', marginTop: 2 }}>
                          {rf.reference_code} · {formatDateTimeVN(rf.requested_at || rf.created_at)}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 700, color: '#002720' }}>{rf.customer_name}</div>
                        <div style={{ fontSize: 12, color: '#64706c' }}>{rf.village_name || '—'}</div>
                        <div
                          style={{
                            fontSize: 12,
                            color: '#37413d',
                            marginTop: 4,
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                          title={rf.reason}
                        >
                          {rf.reason || 'Không có lý do'}
                        </div>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 800, color: '#984628', whiteSpace: 'nowrap' }}>
                          {formatVND(rf.amount_approved ?? rf.amount_requested)}
                        </div>
                        <div style={{ fontSize: 11.5, color: '#64706c', marginTop: 2, whiteSpace: 'nowrap' }}>
                          GD gốc: {formatVND(rf.payment_amount)}
                        </div>
                      </td>

                      <td style={{ textAlign: 'center' }}>
                        <span className={`adm-prd-status-pill ${st.cls}`}>
                          <span className="dot" />
                          {st.label}
                        </span>
                        {rf.admin_note && (
                          <div
                            className="adm-prd-note-preview"
                            style={{ color: '#4b5653', textAlign: 'center', marginTop: 4 }}
                            title={rf.admin_note}
                          >
                            {rf.admin_note}
                          </div>
                        )}
                      </td>

                      <td style={{ textAlign: 'center' }}>
                        {isProcessing ? (
                          (() => {
                            const qrUrl = buildVietQrUrl({
                              bankName: rf.bank_name,
                              accountNumber: rf.bank_account_number,
                              accountHolder: rf.bank_account_holder,
                              amount: rf.amount_approved ?? rf.amount_requested,
                              addInfo: `Hoan tien ${rf.refund_code}`,
                            });
                            const qrKey = `row-${rf.refund_id}`;
                            if (qrUrl && !failedQrIds[qrKey]) {
                              return (
                                <button
                                  type="button"
                                  onClick={() => openRefundModal(rf, 'COMPLETE_TRANSFER')}
                                  title="Bấm để quét mã VietQR lớn & tải lên ảnh bill chuyển khoản"
                                  style={{
                                    padding: 5,
                                    borderRadius: 10,
                                    border: '1px solid #d5e4dc',
                                    background: '#ffffff',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: 3,
                                  }}
                                >
                                  <img
                                    src={qrUrl}
                                    alt={`VietQR ${rf.refund_code}`}
                                    style={{ width: 74, height: 74, objectFit: 'contain', display: 'block' }}
                                    onError={() =>
                                      setFailedQrIds((prev) => ({ ...prev, [qrKey]: true }))
                                    }
                                  />
                                  <span style={{ fontSize: 10.5, fontWeight: 800, color: '#0f6b47' }}>
                                    Quét VietQR
                                  </span>
                                </button>
                              );
                            }
                            return (
                              <span style={{ fontSize: 12, color: '#b45309', fontWeight: 600 }}>
                                Thiếu thông tin QR
                              </span>
                            );
                          })()
                        ) : isCompleted ? (
                          rf.transfer_proof_url ? (
                            <button
                              type="button"
                              onClick={() => setViewingBillRefund(rf)}
                              title="Bấm để xem ảnh bill chuyển khoản đã xác nhận"
                              style={{
                                padding: 4,
                                borderRadius: 10,
                                border: '1px solid #cfe3d8',
                                background: '#f5fbf8',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 3,
                              }}
                            >
                              <img
                                src={rf.transfer_proof_url}
                                alt={`Bill ${rf.refund_code}`}
                                style={{
                                  width: 64,
                                  height: 48,
                                  objectFit: 'cover',
                                  borderRadius: 6,
                                  display: 'block',
                                }}
                              />
                              <span style={{ fontSize: 10.5, fontWeight: 700, color: '#0f6b47' }}>
                                Xem bill CK
                              </span>
                            </button>
                          ) : (
                            <span style={{ fontSize: 12, color: '#0f6b47', fontWeight: 600 }}>
                              Đã hoàn tất
                            </span>
                          )
                        ) : isRequested ? (
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '5px 9px',
                              borderRadius: 8,
                              background: '#faf6ee',
                              border: '1px dashed #d8ccb8',
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: '#6b7672',
                              lineHeight: 1.35,
                            }}
                          >
                            Hiện QR sau khi duyệt
                          </span>
                        ) : (
                          <span style={{ fontSize: 12.5, color: '#9aa3a0' }}>—</span>
                        )}
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <div
                          className="adm-prd-actions"
                          style={{ flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}
                        >
                          {isRequested ? (
                            <>
                              <button
                                type="button"
                                className="adm-prd-btn approve"
                                onClick={() => openRefundModal(rf, 'APPROVE_REQUEST')}
                              >
                                Chấp nhận duyệt
                              </button>
                              <button
                                type="button"
                                className="adm-prd-btn reject"
                                onClick={() => openRefundModal(rf, 'REJECT_REQUEST')}
                              >
                                Từ chối
                              </button>
                            </>
                          ) : isProcessing ? (
                            <>
                              <button
                                type="button"
                                className="adm-prd-btn approve"
                                onClick={() => openRefundModal(rf, 'COMPLETE_TRANSFER')}
                              >
                                Quét QR &amp; Gửi bill
                              </button>
                              <button
                                type="button"
                                className="adm-prd-btn reject"
                                onClick={() => openRefundModal(rf, 'REJECT_REQUEST')}
                              >
                                Từ chối
                              </button>
                            </>
                          ) : (
                            <div style={{ fontSize: 12, color: '#6b7672', fontWeight: 600, lineHeight: 1.4 }}>
                              {isCompleted ? 'Đã hoàn tất' : 'Đã từ chối'}
                              {rf.processed_at && (
                                <div style={{ fontSize: 11, color: '#8a928f' }}>
                                  {formatDateTimeVN(rf.processed_at)}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {activeList.length > PAGE_SIZE && (
          <div style={{ padding: '14px 22px', borderTop: '1px solid #f0ebe0' }}>
            <Pagination
              currentPage={safePage}
              totalItems={activeList.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </div>
        )}
      </section>

      {/* 3. Transaction Receipt Modal (Strictly Payment Info — NO Order Detail) */}
      {viewingPayment && (
        <div
          className="adm-prd-modal-overlay"
          onClick={() => setViewingPayment(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Biên lai giao dịch thanh toán"
        >
          <div className="adm-prd-modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="adm-prd-modal-header">
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.08em', color: '#984628' }}>
                  BIÊN LAI GIAO DỊCH THANH TOÁN
                </div>
                <h3 style={{ margin: '4px 0 0', fontSize: 18, fontWeight: 800, color: '#002720' }}>
                  {viewingPayment.payment_code}
                </h3>
              </div>
              <button
                type="button"
                className="adm-prd-btn hide"
                onClick={() => setViewingPayment(null)}
              >
                Đóng (ESC)
              </button>
            </div>

            <div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="adm-prd-kv-grid">
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Số tiền giao dịch</div>
                  <div className="adm-prd-kv-val" style={{ color: '#984628', fontSize: 18 }}>
                    {formatVND(viewingPayment.amount)}
                  </div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Trạng thái</div>
                  <div style={{ marginTop: 4 }}>
                    <span className={`adm-prd-status-pill ${PAYMENT_STATUS_META[viewingPayment.status]?.cls || 'draft'}`}>
                      <span className="dot" />
                      {PAYMENT_STATUS_META[viewingPayment.status]?.label || viewingPayment.status}
                    </span>
                  </div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Phương thức</div>
                  <div className="adm-prd-kv-val">{viewingPayment.payment_method}</div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Mã cổng thanh toán (VNPay/Provider)</div>
                  <div className="adm-prd-kv-val">
                    <code>{viewingPayment.provider_transaction_id || '—'}</code>
                  </div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Loại &amp; Mã tham chiếu</div>
                  <div className="adm-prd-kv-val">
                    {viewingPayment.transaction_type === 'ORDER' ? 'Đơn hàng' : 'Workshop'} ·{' '}
                    {viewingPayment.reference_code}
                  </div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Làng nghề thụ hưởng</div>
                  <div className="adm-prd-kv-val">{viewingPayment.village_name || '—'}</div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Khách hàng</div>
                  <div className="adm-prd-kv-val">
                    {viewingPayment.customer_name}
                    {viewingPayment.customer_email ? ` (${viewingPayment.customer_email})` : ''}
                  </div>
                </div>
                <div className="adm-prd-kv-item">
                  <div className="adm-prd-kv-label">Thời điểm thanh toán</div>
                  <div className="adm-prd-kv-val">
                    {formatDateTimeVN(viewingPayment.paid_at || viewingPayment.created_at)}
                  </div>
                </div>
              </div>

              {viewingPayment.refunded_amount > 0 && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 12,
                    background: '#fff5f5',
                    border: '1px solid #fecaca',
                    color: '#991b1b',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  Giao dịch này đã hoàn tiền <strong>{formatVND(viewingPayment.refunded_amount)}</strong>
                  {viewingPayment.latest_refund_code ? ` (Mã hoàn: ${viewingPayment.latest_refund_code})` : ''}.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. 2-Step Refund Approval & Bill Confirmation Modal */}
      {reviewingRefund && (
        <div
          className="adm-prd-modal-overlay"
          onClick={() => !isSubmittingRefund && !isUploadingBill && setReviewingRefund(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Xử lý yêu cầu hoàn tiền"
        >
          <div className="adm-prd-modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="adm-prd-modal-header">
              <div>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    color:
                      refundModalMode === 'REJECT_REQUEST'
                        ? '#b42318'
                        : refundModalMode === 'COMPLETE_TRANSFER'
                        ? '#0f6b47'
                        : '#984628',
                  }}
                >
                  {refundModalMode === 'APPROVE_REQUEST'
                    ? 'BƯỚC 1/2 · CHẤP NHẬN DUYỆT HOÀN TIỀN'
                    : refundModalMode === 'COMPLETE_TRANSFER'
                    ? 'BƯỚC 2/2 · QUÉT QR CHUYỂN KHOẢN & GỬI BILL XÁC NHẬN'
                    : 'TỪ CHỐI YÊU CẦU HOÀN TIỀN'}
                </div>
                <h3 style={{ margin: '4px 0 0', fontSize: 18, fontWeight: 800, color: '#002720' }}>
                  {reviewingRefund.refund_code} ·{' '}
                  {formatVND(reviewingRefund.amount_approved ?? reviewingRefund.amount_requested)}
                </h3>
              </div>
              <button
                type="button"
                className="adm-prd-btn hide"
                onClick={() => setReviewingRefund(null)}
                disabled={isSubmittingRefund || isUploadingBill}
              >
                Đóng (ESC)
              </button>
            </div>

            <form
              onSubmit={handleSubmitRefundReview}
              style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 16, overflowY: 'auto' }}
            >
              {/* STEP 2 ONLY: Show VietQR Bank Transfer Code */}
              {refundModalMode === 'COMPLETE_TRANSFER' ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '216px minmax(0, 1fr)',
                    gap: 16,
                    alignItems: 'center',
                    padding: 16,
                    borderRadius: 14,
                    background: '#f5fbf8',
                    border: '1px solid #cce3d7',
                  }}
                >
                  <div
                    style={{
                      background: '#ffffff',
                      borderRadius: 12,
                      border: '1px solid #d5e4dc',
                      padding: 10,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minHeight: 204,
                      textAlign: 'center',
                    }}
                  >
                    {(() => {
                      const liveAmt =
                        Number(approvedAmountInput) > 0
                          ? Number(approvedAmountInput)
                          : reviewingRefund.amount_approved ?? reviewingRefund.amount_requested;
                      const modalQrUrl = buildVietQrUrl({
                        bankName: reviewingRefund.bank_name,
                        accountNumber: reviewingRefund.bank_account_number,
                        accountHolder: reviewingRefund.bank_account_holder,
                        amount: liveAmt,
                        addInfo: `Hoan tien ${reviewingRefund.refund_code}`,
                      });
                      const modalQrKey = `modal-${reviewingRefund.refund_id}-${Math.round(liveAmt)}`;
                      if (modalQrUrl && !failedQrIds[modalQrKey]) {
                        return (
                          <>
                            <img
                              src={modalQrUrl}
                              alt={`Mã VietQR hoàn tiền ${reviewingRefund.refund_code}`}
                              style={{ width: 192, height: 192, objectFit: 'contain', display: 'block' }}
                              onError={() =>
                                setFailedQrIds((prev) => ({ ...prev, [modalQrKey]: true }))
                              }
                            />
                            <span style={{ fontSize: 11, fontWeight: 700, color: '#0f6b47', marginTop: 4 }}>
                              Quét bằng app Ngân hàng để chuyển khoản
                            </span>
                          </>
                        );
                      }
                      return (
                        <div style={{ fontSize: 12.5, color: '#b45309', fontWeight: 600, padding: 10 }}>
                          Không đủ thông tin ngân hàng để tạo mã VietQR.
                        </div>
                      );
                    })()}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="adm-prd-kv-item" style={{ background: '#ffffff' }}>
                      <div className="adm-prd-kv-label">Trạng thái hiện tại</div>
                      <div style={{ marginTop: 4 }}>
                        <span className="adm-prd-status-pill pending">
                          <span className="dot" />
                          Đang chuyển khoản
                        </span>
                      </div>
                    </div>
                    <div className="adm-prd-kv-item" style={{ background: '#ffffff' }}>
                      <div className="adm-prd-kv-label">Khách hàng &amp; Giao dịch gốc</div>
                      <div className="adm-prd-kv-val">{reviewingRefund.customer_name}</div>
                      <div style={{ fontSize: 12, color: '#64706c', marginTop: 2 }}>
                        {reviewingRefund.payment_code} · Giá trị gốc: {formatVND(reviewingRefund.payment_amount)}
                      </div>
                    </div>
                    <div className="adm-prd-kv-item" style={{ background: '#ffffff' }}>
                      <div className="adm-prd-kv-label">Số tiền cần chuyển khoản</div>
                      <div className="adm-prd-kv-val" style={{ color: '#984628', fontSize: 17 }}>
                        {formatVND(Number(approvedAmountInput) || reviewingRefund.amount_approved || reviewingRefund.amount_requested)}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* STEP 1 (APPROVE) or REJECT: No QR shown yet */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="adm-prd-kv-grid">
                    <div className="adm-prd-kv-item">
                      <div className="adm-prd-kv-label">Khách hàng &amp; Giao dịch gốc</div>
                      <div className="adm-prd-kv-val">{reviewingRefund.customer_name}</div>
                      <div style={{ fontSize: 12, color: '#64706c', marginTop: 2 }}>
                        {reviewingRefund.payment_code} · Giá trị gốc: {formatVND(reviewingRefund.payment_amount)}
                      </div>
                    </div>
                    <div className="adm-prd-kv-item">
                      <div className="adm-prd-kv-label">Chính sách &amp; Số tiền yêu cầu</div>
                      <div className="adm-prd-kv-val" style={{ color: '#984628' }}>
                        {formatVND(reviewingRefund.amount_requested)}
                      </div>
                      <div style={{ fontSize: 12, color: '#64706c', marginTop: 2 }}>
                        {reviewingRefund.policy_name || 'Chính sách mặc định'}
                      </div>
                    </div>
                  </div>

                  <div className="adm-prd-kv-item">
                    <div className="adm-prd-kv-label">Lý do yêu cầu hoàn tiền</div>
                    <div style={{ fontSize: 13, color: '#24312d', marginTop: 4, lineHeight: 1.55 }}>
                      {reviewingRefund.reason || 'Không có ghi chú lý do.'}
                    </div>
                  </div>

                  {refundModalMode === 'APPROVE_REQUEST' && (
                    <div
                      style={{
                        padding: '11px 14px',
                        borderRadius: 12,
                        background: '#f5fbf8',
                        border: '1px solid #cce3d7',
                        color: '#0f5132',
                        fontSize: 12.5,
                        lineHeight: 1.5,
                      }}
                    >
                      <strong>Quy trình 2 bước:</strong> Sau khi bấm <strong>Chấp nhận duyệt</strong>, trạng thái sẽ chuyển sang{' '}
                      <strong>Đang chuyển khoản</strong> và hệ thống tự động hiển thị <strong>mã VietQR</strong> để bạn chuyển khoản và tải ảnh bill xác nhận hoàn tất.
                    </div>
                  )}
                </div>
              )}

              {/* STEP 1: Approved Amount Input */}
              {refundModalMode === 'APPROVE_REQUEST' && (
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: '#002720', marginBottom: 6 }}>
                    Số tiền duyệt hoàn (VNĐ) — tối đa {formatVND(reviewingRefund.payment_amount)}
                  </label>
                  <input
                    type="number"
                    min={1000}
                    max={reviewingRefund.payment_amount || undefined}
                    step={1000}
                    className="adm-prd-search-input"
                    style={{ paddingLeft: 12 }}
                    value={approvedAmountInput}
                    onChange={(e) => setApprovedAmountInput(e.target.value)}
                  />
                </div>
              )}

              {/* STEP 2: Transfer Bill Image Upload (Required) */}
              {refundModalMode === 'COMPLETE_TRANSFER' && (
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: '#002720', marginBottom: 8 }}>
                    Ảnh bill / biên lai chuyển khoản xác nhận <span style={{ color: '#b42318' }}>* (Bắt buộc)</span>
                  </div>
                  <input
                    ref={billFileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => handleUploadBillFile(e.target.files?.[0])}
                  />
                  {transferProofUrl ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 14,
                        padding: 12,
                        borderRadius: 12,
                        border: '1px solid #cce3d7',
                        background: '#ffffff',
                      }}
                    >
                      <img
                        src={transferProofUrl}
                        alt="Ảnh bill chuyển khoản"
                        style={{
                          width: 96,
                          height: 96,
                          objectFit: 'cover',
                          borderRadius: 10,
                          border: '1px solid #e2d8c7',
                        }}
                      />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#0f6b47' }}>
                          Đã đính kèm ảnh bill chuyển khoản
                        </div>
                        <div style={{ fontSize: 12, color: '#64706c', marginTop: 2 }}>
                          Bạn có thể xác nhận hoàn tất hoàn tiền ngay bây giờ.
                        </div>
                        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                          <button
                            type="button"
                            className="adm-prd-btn inspect"
                            onClick={() => billFileInputRef.current?.click()}
                            disabled={isUploadingBill || isSubmittingRefund}
                          >
                            {isUploadingBill ? 'Đang tải...' : 'Đổi ảnh bill'}
                          </button>
                          <button
                            type="button"
                            className="adm-prd-btn hide"
                            onClick={() => setTransferProofUrl('')}
                            disabled={isUploadingBill || isSubmittingRefund}
                          >
                            Xóa ảnh
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => billFileInputRef.current?.click()}
                      disabled={isUploadingBill || isSubmittingRefund}
                      style={{
                        width: '100%',
                        padding: '20px 16px',
                        borderRadius: 12,
                        border: '1.5px dashed #b9c9c2',
                        background: '#fcfaf6',
                        cursor: isUploadingBill ? 'wait' : 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 6,
                        color: '#002720',
                      }}
                    >
                      <span style={{ fontSize: 13.5, fontWeight: 800 }}>
                        {isUploadingBill
                          ? 'Đang tải ảnh bill chuyển khoản lên...'
                          : '+ Tải ảnh bill chuyển khoản lên (JPG, PNG, WEBP)'}
                      </span>
                      <span style={{ fontSize: 12, color: '#64706c' }}>
                        Chụp màn hình giao dịch chuyển khoản thành công từ app ngân hàng để lưu đối soát
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Admin Note */}
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#002720', marginBottom: 6 }}>
                  Ghi chú của Quản trị viên{' '}
                  {refundModalMode === 'REJECT_REQUEST' ? '(bắt buộc ≥ 5 ký tự)' : '(tùy chọn)'}
                </div>
                <div className="adm-prd-reason-chips" style={{ marginBottom: 8 }}>
                  {(refundModalMode === 'APPROVE_REQUEST'
                    ? QUICK_APPROVE_NOTES
                    : refundModalMode === 'COMPLETE_TRANSFER'
                    ? QUICK_COMPLETE_NOTES
                    : QUICK_REJECT_NOTES
                  ).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="adm-prd-reason-chip"
                      onClick={() => {
                        setAdminNoteInput(preset);
                        setRefundError(null);
                      }}
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  className="adm-prd-note-textarea"
                  rows={2}
                  placeholder={
                    refundModalMode === 'REJECT_REQUEST'
                      ? 'Nhập lý do từ chối cụ thể gửi tới khách hàng...'
                      : refundModalMode === 'COMPLETE_TRANSFER'
                      ? 'Nhập mã giao dịch ngân hàng hoặc ghi chú xác nhận (tùy chọn)...'
                      : 'Ghi chú duyệt yêu cầu (tùy chọn)...'
                  }
                  value={adminNoteInput}
                  onChange={(e) => {
                    setAdminNoteInput(e.target.value);
                    if (refundError) setRefundError(null);
                  }}
                />
              </div>

              {refundError && (
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#b42318' }}>
                  {refundError}
                </div>
              )}

              <div className="adm-prd-decision-actions">
                <button
                  type="button"
                  className="adm-prd-btn hide"
                  onClick={() => setReviewingRefund(null)}
                  disabled={isSubmittingRefund || isUploadingBill}
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className={`adm-prd-btn ${refundModalMode === 'REJECT_REQUEST' ? 'reject' : 'approve'}`}
                  disabled={
                    isSubmittingRefund ||
                    isUploadingBill ||
                    (refundModalMode === 'COMPLETE_TRANSFER' && !transferProofUrl.trim())
                  }
                >
                  {isSubmittingRefund
                    ? 'Đang xử lý...'
                    : refundModalMode === 'APPROVE_REQUEST'
                    ? 'Chấp nhận duyệt → Hiện mã QR'
                    : refundModalMode === 'COMPLETE_TRANSFER'
                    ? 'Gửi bill & Đánh dấu hoàn tất'
                    : 'Xác nhận từ chối hoàn tiền'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. Transfer Proof Bill Lightbox Modal */}
      {viewingBillRefund && (
        <div
          className="adm-prd-modal-overlay"
          onClick={() => setViewingBillRefund(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Ảnh bill chuyển khoản hoàn tiền"
        >
          <div className="adm-prd-modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div className="adm-prd-modal-header">
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.08em', color: '#0f6b47' }}>
                  CHỨNG TỪ CHUYỂN KHOẢN HOÀN TIỀN
                </div>
                <h3 style={{ margin: '4px 0 0', fontSize: 17, fontWeight: 800, color: '#002720' }}>
                  {viewingBillRefund.refund_code} ·{' '}
                  {formatVND(viewingBillRefund.amount_approved ?? viewingBillRefund.amount_requested)}
                </h3>
              </div>
              <button
                type="button"
                className="adm-prd-btn hide"
                onClick={() => setViewingBillRefund(null)}
              >
                Đóng (ESC)
              </button>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center' }}>
              {viewingBillRefund.transfer_proof_url && (
                <img
                  src={viewingBillRefund.transfer_proof_url}
                  alt={`Bill chuyển khoản ${viewingBillRefund.refund_code}`}
                  style={{
                    maxWidth: '100%',
                    maxHeight: 440,
                    objectFit: 'contain',
                    borderRadius: 12,
                    border: '1px solid #e2d8c7',
                    background: '#fcfaf6',
                  }}
                />
              )}
              <div style={{ width: '100%', fontSize: 12.5, color: '#5c6763', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span>Khách hàng: <strong>{viewingBillRefund.customer_name}</strong></span>
                <span>Hoàn tất lúc: <strong>{formatDateTimeVN(viewingBillRefund.processed_at)}</strong></span>
              </div>
              {viewingBillRefund.admin_note && (
                <div style={{ width: '100%', fontSize: 12.5, color: '#37413d', background: '#faf7f1', padding: '10px 12px', borderRadius: 10 }}>
                  Ghi chú: {viewingBillRefund.admin_note}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminTransactionsScreen;
