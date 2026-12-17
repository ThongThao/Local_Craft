import React, { useCallback, useEffect, useState } from 'react';
import Modal from '@/components/ui/Modal';
import {
  adminKnowledgeApi,
  KnowledgeDocumentDto,
  KnowledgeOverviewDto,
  KnowledgeRagConfigDto,
  PlaygroundResultDto,
} from '@/services/api/adminKnowledgeBase';
import '@/styles/admin/admin-knowledge-base.css';

interface AdminKnowledgeBaseScreenProps {
  onShowToast: (msg: string) => void;
}

type KbTabKey = 'overview' | 'documents' | 'sources' | 'rag-config' | 'playground';

const CATEGORY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'ACCOUNT_AUTH', label: 'Tài khoản & Xác thực' },
  { value: 'USER_GUIDE', label: 'Hướng dẫn sử dụng' },
  { value: 'ORDER_PAYMENT', label: 'Đơn hàng & Thanh toán' },
  { value: 'CANCELLATION_REFUND', label: 'Hủy đơn & Hoàn tiền' },
  { value: 'BOOKING_POLICY', label: 'Chính sách đặt Workshop' },
  { value: 'CRAFT_VILLAGE', label: 'Làng nghề thủ công' },
  { value: 'ARTISAN', label: 'Nghệ nhân' },
  { value: 'PRODUCT_WORKSHOP', label: 'Sản phẩm & Workshop' },
  { value: 'FAQ', label: 'Câu hỏi thường gặp (FAQ)' },
];

const QUICK_PLAYGROUND_PROMPTS = [
  'Tạo tài khoản LocalCraft như thế nào?',
  'Có thể hoàn tiền khi hủy đơn hoặc workshop không?',
  'Không tham gia workshop có được hoàn tiền và đánh giá không?',
  'Gợi ý làng nghề truyền thống gần Hà Nội',
];

const formatDateShort = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const renderIndexBadge = (indexStatus: string) => {
  if (indexStatus === 'INDEXED') {
    return (
      <span className="akb-badge indexed">
        <span className="akb-badge-dot" />
        Đã lập chỉ mục
      </span>
    );
  }
  if (indexStatus === 'PROCESSING' || indexStatus === 'UPLOADED' || indexStatus === 'NEEDS_REINDEX') {
    const label =
      indexStatus === 'UPLOADED'
        ? 'Đã tải lên'
        : indexStatus === 'NEEDS_REINDEX'
        ? 'Cần lập chỉ mục lại'
        : 'Đang xử lý';
    return (
      <span className="akb-badge processing">
        <span className="akb-badge-dot" />
        {label}
      </span>
    );
  }
  if (indexStatus === 'DISABLED') {
    return (
      <span className="akb-badge neutral">
        <span className="akb-badge-dot" />
        Đã tắt
      </span>
    );
  }
  return (
    <span className="akb-badge error">
      <span className="akb-badge-dot" />
      Xử lý thất bại
    </span>
  );
};

export const AdminKnowledgeBaseScreen: React.FC<AdminKnowledgeBaseScreenProps> = ({
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<KbTabKey>('overview');
  const [overview, setOverview] = useState<KnowledgeOverviewDto | null>(null);
  const [documents, setDocuments] = useState<KnowledgeDocumentDto[]>([]);
  const [ragConfig, setRagConfig] = useState<KnowledgeRagConfigDto | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [syncingKey, setSyncingKey] = useState<string | null>(null);

  // Document filters
  const [docSearch, setDocSearch] = useState('');
  const [docCategory, setDocCategory] = useState('ALL');
  const [docStatus, setDocStatus] = useState('ALL');
  const [docType, setDocType] = useState('ALL');
  const [busyDocId, setBusyDocId] = useState<number | null>(null);

  // Modals: Upload Document, Create FAQ, View/Edit Document
  const [showAddDocModal, setShowAddDocModal] = useState(false);
  const [addDocFile, setAddDocFile] = useState<File | null>(null);
  const [addDocTitle, setAddDocTitle] = useState('');
  const [addDocCategory, setAddDocCategory] = useState('USER_GUIDE');
  const [addDocContent, setAddDocContent] = useState('');
  const [addDocUrl, setAddDocUrl] = useState('');
  const [addDocApprove, setAddDocApprove] = useState(true);
  const [submittingDoc, setSubmittingDoc] = useState(false);

  const [showFaqModal, setShowFaqModal] = useState(false);
  const [faqCategory, setFaqCategory] = useState('FAQ');
  const [faqQuestion, setFaqQuestion] = useState('');
  const [faqAnswer, setFaqAnswer] = useState('');
  const [faqUrl, setFaqUrl] = useState('');
  const [submittingFaq, setSubmittingFaq] = useState(false);

  const [detailDoc, setDetailDoc] = useState<KnowledgeDocumentDto | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('FAQ');
  const [editUrl, setEditUrl] = useState('');
  const [editContent, setEditContent] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // RAG config draft state
  const [savingRag, setSavingRag] = useState(false);

  // Playground state
  const [pgQuestion, setPgQuestion] = useState('');
  const [pgRunning, setPgRunning] = useState(false);
  const [pgResult, setPgResult] = useState<PlaygroundResultDto | null>(null);
  const [pgRatingBusy, setPgRatingBusy] = useState(false);

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const res = await adminKnowledgeApi.getOverview();
      if (res.success && res.data) setOverview(res.data);
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể tải tổng quan kho tri thức AI.');
    } finally {
      setLoadingOverview(false);
    }
  }, [onShowToast]);

  const fetchDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const res = await adminKnowledgeApi.getDocuments({
        category: docCategory,
        status: docStatus,
        doc_type: docType,
        search: docSearch,
      });
      if (res.success && Array.isArray(res.data)) setDocuments(res.data);
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể tải danh sách tài liệu.');
    } finally {
      setLoadingDocs(false);
    }
  }, [docCategory, docStatus, docType, docSearch, onShowToast]);

  const fetchRagConfig = useCallback(async () => {
    try {
      const res = await adminKnowledgeApi.getRagConfig();
      if (res.success && res.data) setRagConfig(res.data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchOverview();
    fetchRagConfig();
  }, [fetchOverview, fetchRagConfig]);

  useEffect(() => {
    if (activeTab === 'documents') {
      fetchDocuments();
    }
  }, [activeTab, fetchDocuments]);

  const handleSyncKnowledge = async (sourceGroup = 'ALL') => {
    setSyncingKey(sourceGroup);
    try {
      const res = await adminKnowledgeApi.syncKnowledgeBase(sourceGroup);
      if (res.success) {
        onShowToast(res.message || 'Đồng bộ kho tri thức AI thành công!');
        await fetchOverview();
        if (activeTab === 'documents') await fetchDocuments();
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Đồng bộ kho tri thức thất bại.');
    } finally {
      setSyncingKey(null);
    }
  };

  const handleCreateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingDoc(true);
    try {
      if (addDocFile) {
        const fd = new FormData();
        fd.append('file', addDocFile);
        if (addDocTitle.trim()) fd.append('title', addDocTitle.trim());
        fd.append('category', addDocCategory);
        if (addDocUrl.trim()) fd.append('source_url', addDocUrl.trim());
        fd.append('auto_approve', addDocApprove ? 'true' : 'false');
        const res = await adminKnowledgeApi.uploadDocumentFile(fd);
        onShowToast(res.message || 'Đã tải lên và lập chỉ mục tài liệu!');
      } else {
        const res = await adminKnowledgeApi.createDocumentOrFaq({
          title: addDocTitle.trim(),
          category: addDocCategory,
          content: addDocContent.trim(),
          source_url: addDocUrl.trim() || undefined,
          auto_approve: addDocApprove,
        });
        onShowToast(res.message || 'Đã thêm tài liệu thành công!');
      }
      setShowAddDocModal(false);
      setAddDocFile(null);
      setAddDocTitle('');
      setAddDocContent('');
      setAddDocUrl('');
      await fetchOverview();
      await fetchDocuments();
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể thêm tài liệu.');
    } finally {
      setSubmittingDoc(false);
    }
  };

  const handleCreateFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!faqQuestion.trim() || !faqAnswer.trim()) {
      onShowToast('Vui lòng nhập đầy đủ câu hỏi và câu trả lời FAQ.');
      return;
    }
    setSubmittingFaq(true);
    try {
      const res = await adminKnowledgeApi.createDocumentOrFaq({
        category: faqCategory,
        question: faqQuestion.trim(),
        answer: faqAnswer.trim(),
        source_url: faqUrl.trim() || undefined,
        auto_approve: true,
      });
      onShowToast(res.message || 'Đã tạo FAQ và lập chỉ mục thành công!');
      setShowFaqModal(false);
      setFaqQuestion('');
      setFaqAnswer('');
      setFaqUrl('');
      await fetchOverview();
      await fetchDocuments();
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể tạo FAQ.');
    } finally {
      setSubmittingFaq(false);
    }
  };

  const handleOpenDetail = async (doc: KnowledgeDocumentDto, startInEdit = false) => {
    setBusyDocId(doc.knowledge_source_id);
    try {
      const res = await adminKnowledgeApi.getDocumentDetail(doc.knowledge_source_id);
      if (res.success && res.data) {
        setDetailDoc(res.data);
        setEditMode(startInEdit);
        setEditTitle(res.data.title);
        setEditCategory(res.data.category);
        setEditUrl(res.data.source_url || '');
        setEditContent(res.data.content || '');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể tải chi tiết tài liệu.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailDoc) return;
    setSavingEdit(true);
    try {
      const res = await adminKnowledgeApi.updateDocument(detailDoc.knowledge_source_id, {
        title: editTitle.trim(),
        category: editCategory,
        source_url: editUrl.trim(),
        content: editContent.trim(),
      });
      if (res.success && res.data) {
        setDetailDoc(res.data);
        setEditMode(false);
        onShowToast('Đã lưu chỉnh sửa và lập chỉ mục lại tài liệu!');
        await fetchOverview();
        await fetchDocuments();
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể lưu chỉnh sửa.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleDocActive = async (doc: KnowledgeDocumentDto) => {
    setBusyDocId(doc.knowledge_source_id);
    try {
      const res = await adminKnowledgeApi.updateDocument(doc.knowledge_source_id, {
        is_active: !doc.is_active,
      });
      if (res.success) {
        onShowToast(
          !doc.is_active
            ? `Đã bật sử dụng tài liệu "${doc.title}".`
            : `Đã tắt sử dụng (lưu trữ) tài liệu "${doc.title}".`
        );
        await fetchOverview();
        await fetchDocuments();
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể thay đổi trạng thái sử dụng.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleReindexDoc = async (doc: KnowledgeDocumentDto) => {
    setBusyDocId(doc.knowledge_source_id);
    try {
      const res = await adminKnowledgeApi.reindexDocument(doc.knowledge_source_id);
      if (res.success) {
        onShowToast(res.message || 'Lập chỉ mục lại thành công!');
        await fetchOverview();
        await fetchDocuments();
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Lập chỉ mục lại thất bại.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDeleteDoc = async (doc: KnowledgeDocumentDto) => {
    if (!window.confirm(`Xác nhận xóa vĩnh viễn tài liệu "${doc.title}" khỏi kho tri thức AI?`)) return;
    setBusyDocId(doc.knowledge_source_id);
    try {
      const res = await adminKnowledgeApi.deleteDocument(doc.knowledge_source_id);
      if (res.success) {
        onShowToast(res.message || 'Đã xóa tài liệu.');
        if (detailDoc?.knowledge_source_id === doc.knowledge_source_id) setDetailDoc(null);
        await fetchOverview();
        await fetchDocuments();
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể xóa tài liệu.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleToggleSourceGroup = async (groupKey: string, nextActive: boolean) => {
    if (!ragConfig) return;
    const updatedToggles = { ...(ragConfig.source_toggles || {}), [groupKey]: nextActive };
    try {
      const res = await adminKnowledgeApi.saveRagConfig({ source_toggles: updatedToggles });
      if (res.success && res.data) {
        setRagConfig(res.data);
        await fetchOverview();
        onShowToast(`Đã ${nextActive ? 'bật' : 'tắt'} nguồn tri thức.`);
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể cập nhật trạng thái nguồn.');
    }
  };

  const handleSaveRagConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ragConfig) return;
    setSavingRag(true);
    try {
      const res = await adminKnowledgeApi.saveRagConfig({
        embedding_model: ragConfig.embedding_model,
        vector_db: ragConfig.vector_db,
        qdrant_url: ragConfig.qdrant_url,
        qdrant_collection: ragConfig.qdrant_collection,
        chunk_size: Number(ragConfig.chunk_size),
        chunk_overlap: Number(ragConfig.chunk_overlap),
        top_k: Number(ragConfig.top_k),
        similarity_threshold: Number(ragConfig.similarity_threshold),
      });
      if (res.success && res.data) {
        setRagConfig(res.data);
        await fetchOverview();
        onShowToast(res.message || 'Đã lưu cấu hình RAG.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể lưu cấu hình RAG.');
    } finally {
      setSavingRag(false);
    }
  };

  const handleResetRagConfig = async () => {
    if (!window.confirm('Khôi phục toàn bộ tham số RAG về giá trị mặc định?')) return;
    setSavingRag(true);
    try {
      const res = await adminKnowledgeApi.saveRagConfig({ action: 'reset' });
      if (res.success && res.data) {
        setRagConfig(res.data);
        await fetchOverview();
        onShowToast('Đã khôi phục cấu hình RAG mặc định.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể khôi phục mặc định.');
    } finally {
      setSavingRag(false);
    }
  };

  const handleRunPlayground = async (questionOverride?: string) => {
    const q = (questionOverride ?? pgQuestion).trim();
    if (!q) {
      onShowToast('Vui lòng nhập câu hỏi cần kiểm thử.');
      return;
    }
    if (questionOverride) setPgQuestion(questionOverride);
    setPgRunning(true);
    try {
      const res = await adminKnowledgeApi.runPlayground({
        question: q,
        top_k: ragConfig?.top_k,
        similarity_threshold: ragConfig?.similarity_threshold,
      });
      if (res.success && res.data) {
        setPgResult(res.data);
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể chạy kiểm thử Chatbot.');
    } finally {
      setPgRunning(false);
    }
  };

  const handleRatePlayground = async (isAccurate: boolean) => {
    if (!pgResult) return;
    setPgRatingBusy(true);
    try {
      const res = await adminKnowledgeApi.ratePlaygroundAnswer({
        evaluation_id: pgResult.evaluation_id,
        is_accurate: isAccurate,
      });
      if (res.success) {
        setPgResult((prev) => (prev ? { ...prev, is_accurate: isAccurate } : prev));
        onShowToast(
          isAccurate
            ? 'Đã đánh dấu câu trả lời khớp tài liệu nguồn.'
            : 'Đã đánh dấu câu trả lời cần rà soát lại tài liệu.'
        );
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể lưu đánh giá.');
    } finally {
      setPgRatingBusy(false);
    }
  };

  const summary = overview?.summary;

  return (
    <div className="akb-root">
      {/* 1. Action Bar (Breadcrumb & Title already rendered by AdminHeader) */}
      <div className="akb-header" style={{ justifyContent: 'flex-end' }}>
        <div className="akb-header-actions">
          <button
            type="button"
            className="akb-btn akb-btn-secondary"
            onClick={() => setShowFaqModal(true)}
          >
            Tạo FAQ
          </button>
          <button
            type="button"
            className="akb-btn akb-btn-secondary"
            disabled={syncingKey !== null}
            onClick={() => handleSyncKnowledge('ALL')}
          >
            {syncingKey === 'ALL' ? 'Đang đồng bộ...' : 'Đồng bộ kho tri thức'}
          </button>
          <button
            type="button"
            className="akb-btn akb-btn-primary"
            onClick={() => setShowAddDocModal(true)}
          >
            + Thêm tài liệu
          </button>
        </div>
      </div>

      {/* 2. Summary (4 compact metrics only) */}
      <div className="akb-summary-strip" aria-label="Tóm tắt kho tri thức AI">
        <div className="akb-metric-cell">
          <span className="akb-metric-label">Tổng tài liệu</span>
          <span className="akb-metric-value">
            {loadingOverview ? '—' : summary?.total_documents ?? 0}
          </span>
        </div>
        <div className="akb-metric-cell">
          <span className="akb-metric-label">Đã lập chỉ mục</span>
          <span className="akb-metric-value success">
            {loadingOverview ? '—' : summary?.indexed_documents ?? 0}
          </span>
        </div>
        <div className="akb-metric-cell">
          <span className="akb-metric-label">Đang xử lý</span>
          <span className="akb-metric-value warning">
            {loadingOverview ? '—' : summary?.processing_documents ?? 0}
          </span>
        </div>
        <div className="akb-metric-cell">
          <span className="akb-metric-label">Có lỗi</span>
          <span className="akb-metric-value danger">
            {loadingOverview ? '—' : summary?.error_documents ?? 0}
          </span>
        </div>
      </div>

      {/* 3. 5 Tabs */}
      <nav className="akb-tabs" aria-label="Danh mục Quản lý kho tri thức AI">
        {(
          [
            ['overview', 'Tổng quan'],
            ['documents', 'Tài liệu'],
            ['sources', 'Nguồn tri thức'],
            ['rag-config', 'Cấu hình RAG'],
            ['playground', 'Kiểm thử Chatbot'],
          ] as Array<[KbTabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`akb-tab ${activeTab === key ? 'active' : ''}`}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* TAB 1: TỔNG QUAN */}
      {activeTab === 'overview' && (
        <div className="akb-overview-grid">
          <section className="akb-surface">
            <div className="akb-surface-header">
              <div>
                <h2 className="akb-surface-title">Tài liệu cập nhật gần đây</h2>
                <p className="akb-surface-sub">
                  Tổng {summary?.total_chunks ?? 0} phân đoạn (chunks) sẵn sàng cho truy xuất RAG.
                </p>
              </div>
              <button
                type="button"
                className="akb-btn akb-btn-ghost"
                onClick={() => setActiveTab('documents')}
              >
                Xem tất cả →
              </button>
            </div>
            <div className="akb-table-wrap">
              <table className="akb-table">
                <thead>
                  <tr>
                    <th>Tên tài liệu</th>
                    <th>Danh mục</th>
                    <th>Chỉ mục</th>
                    <th>Cập nhật</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.recent_documents || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="akb-empty">
                        Chưa có tài liệu nào. Nhấn “Đồng bộ kho tri thức” hoặc “Thêm tài liệu”.
                      </td>
                    </tr>
                  ) : (
                    overview!.recent_documents.map((doc) => (
                      <tr key={doc.knowledge_source_id}>
                        <td>
                          <span className="akb-doc-name">{doc.title}</span>
                          <span className="akb-doc-meta">
                            {doc.chunk_count} chunks · {doc.file_type}
                          </span>
                        </td>
                        <td>{doc.category_label}</td>
                        <td>{renderIndexBadge(doc.index_status)}</td>
                        <td>{formatDateShort(doc.updated_at)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <section className="akb-surface">
              <div className="akb-surface-header">
                <h2 className="akb-surface-title">Trạng thái hệ thống RAG</h2>
              </div>
              <div className="akb-surface-body">
                <div className="akb-kv-list">
                  <div className="akb-kv-row">
                    <span className="akb-kv-key">Embedding Model</span>
                    <span className="akb-kv-val akb-mono">
                      {overview?.rag_status.embedding_model || '—'}
                    </span>
                  </div>
                  <div className="akb-kv-row">
                    <span className="akb-kv-key">Vector Database</span>
                    <span className="akb-kv-val">
                      {overview?.rag_status.qdrant.status_label || '—'}
                    </span>
                  </div>
                  <div className="akb-kv-row">
                    <span className="akb-kv-key">Groq LLM API</span>
                    <span className="akb-kv-val">
                      {overview?.rag_status.groq_configured ? (
                        <span className="akb-badge indexed">
                          <span className="akb-badge-dot" />
                          Đã cấu hình
                        </span>
                      ) : (
                        <span className="akb-badge neutral">Chưa cấu hình</span>
                      )}
                    </span>
                  </div>
                  <div className="akb-kv-row">
                    <span className="akb-kv-key">Đồng bộ gần nhất</span>
                    <span className="akb-kv-val">
                      {formatDateShort(overview?.rag_status.last_synced_at)}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="akb-surface">
              <div className="akb-surface-header">
                <h2 className="akb-surface-title">Quy tắc quản trị dữ liệu AI</h2>
              </div>
              <div className="akb-surface-body">
                <ul className="akb-rules-list">
                  {(overview?.business_rules || []).map((rule, idx) => (
                    <li key={idx}>{rule}</li>
                  ))}
                </ul>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: TÀI LIỆU */}
      {activeTab === 'documents' && (
        <section className="akb-surface">
          <div className="akb-toolbar">
            <input
              type="text"
              className="akb-input akb-search"
              placeholder="Tìm theo tên tài liệu, danh mục..."
              value={docSearch}
              onChange={(e) => setDocSearch(e.target.value)}
            />
            <select
              className="akb-select"
              aria-label="Lọc danh mục"
              value={docCategory}
              onChange={(e) => setDocCategory(e.target.value)}
            >
              <option value="ALL">Tất cả danh mục</option>
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              className="akb-select"
              aria-label="Lọc trạng thái"
              value={docStatus}
              onChange={(e) => setDocStatus(e.target.value)}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACTIVE">Đang sử dụng</option>
              <option value="INACTIVE">Đã tắt / Chờ duyệt</option>
              <option value="INDEXED">Đã lập chỉ mục</option>
              <option value="PROCESSING">Đang xử lý</option>
              <option value="ERROR">Có lỗi</option>
            </select>
            <select
              className="akb-select"
              aria-label="Lọc loại tài liệu"
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
            >
              <option value="ALL">Tất cả loại file</option>
              <option value="PDF">PDF</option>
              <option value="DOCX">DOCX</option>
              <option value="TXT">TXT</option>
              <option value="MD">Markdown</option>
              <option value="FAQ">FAQ</option>
              <option value="DB_SYNC">DB Sync</option>
            </select>
          </div>

          <div className="akb-table-wrap">
            <table className="akb-table">
              <thead>
                <tr>
                  <th>Tên tài liệu</th>
                  <th>Danh mục</th>
                  <th>Loại file</th>
                  <th>Ngày cập nhật</th>
                  <th>Trạng thái lập chỉ mục</th>
                  <th>Sử dụng</th>
                  <th style={{ textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {loadingDocs ? (
                  <tr>
                    <td colSpan={7} className="akb-empty">
                      Đang tải danh sách tài liệu...
                    </td>
                  </tr>
                ) : documents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="akb-empty">
                      Không tìm thấy tài liệu phù hợp với bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  documents.map((doc) => {
                    const isBusy = busyDocId === doc.knowledge_source_id;
                    return (
                      <tr key={doc.knowledge_source_id}>
                        <td>
                          <span className="akb-doc-name">{doc.title}</span>
                          <span className="akb-doc-meta">
                            {doc.chunk_count} phân đoạn
                            {doc.source_url ? ` · ${doc.source_url}` : ''}
                          </span>
                        </td>
                        <td>{doc.category_label}</td>
                        <td>
                          <span className="akb-file-chip">{doc.file_type}</span>
                        </td>
                        <td>{formatDateShort(doc.updated_at)}</td>
                        <td>{renderIndexBadge(doc.index_status)}</td>
                        <td>
                          <button
                            type="button"
                            className={`akb-switch ${doc.is_active ? 'on' : ''}`}
                            disabled={isBusy}
                            title={doc.is_active ? 'Đang sử dụng — nhấn để tắt' : 'Đang tắt — nhấn để phê duyệt & bật'}
                            aria-label="Bật/tắt sử dụng tài liệu"
                            onClick={() => handleToggleDocActive(doc)}
                          >
                            <span className="akb-switch-knob" />
                          </button>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div className="akb-row-actions">
                            <button
                              type="button"
                              className="akb-btn akb-btn-ghost"
                              disabled={isBusy}
                              onClick={() => handleOpenDetail(doc, false)}
                            >
                              Chi tiết
                            </button>
                            <button
                              type="button"
                              className="akb-btn akb-btn-ghost"
                              disabled={isBusy}
                              onClick={() => handleOpenDetail(doc, true)}
                            >
                              Sửa
                            </button>
                            <button
                              type="button"
                              className="akb-btn akb-btn-ghost"
                              disabled={isBusy}
                              onClick={() => handleReindexDoc(doc)}
                            >
                              Lập chỉ mục lại
                            </button>
                            <button
                              type="button"
                              className="akb-btn akb-btn-danger"
                              disabled={isBusy}
                              onClick={() => handleDeleteDoc(doc)}
                            >
                              Xóa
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
      )}

      {/* TAB 3: NGUỒN TRI THỨC (9 nhóm chuẩn) */}
      {activeTab === 'sources' && (
        <section className="akb-surface">
          <div className="akb-surface-header">
            <div>
              <h2 className="akb-surface-title">9 nhóm nguồn tri thức LocalCraft</h2>
              <p className="akb-surface-sub">
                Bật/tắt phạm vi sử dụng và đồng bộ dữ liệu cho từng miền nghiệp vụ của AI Chatbot.
              </p>
            </div>
            <button
              type="button"
              className="akb-btn akb-btn-secondary"
              disabled={syncingKey !== null}
              onClick={() => handleSyncKnowledge('ALL')}
            >
              {syncingKey === 'ALL' ? 'Đang đồng bộ...' : 'Đồng bộ tất cả'}
            </button>
          </div>
          <div className="akb-table-wrap">
            <table className="akb-table">
              <thead>
                <tr>
                  <th>Nguồn tri thức</th>
                  <th>Cơ chế</th>
                  <th>Số mục</th>
                  <th>Trạng thái hoạt động</th>
                  <th>Đồng bộ gần nhất</th>
                  <th style={{ textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.source_groups || []).map((grp) => (
                  <tr key={grp.key}>
                    <td>
                      <span className="akb-doc-name">{grp.label}</span>
                      <span className="akb-doc-meta">{grp.description}</span>
                    </td>
                    <td>
                      <span className="akb-file-chip">
                        {grp.sync_mode === 'LIVE_DB' ? 'LIVE DB' : 'MANAGED KB'}
                      </span>
                    </td>
                    <td style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                      {grp.document_count}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`akb-switch ${grp.is_active ? 'on' : ''}`}
                        aria-label={`Bật/tắt nguồn ${grp.label}`}
                        onClick={() => handleToggleSourceGroup(grp.key, !grp.is_active)}
                      >
                        <span className="akb-switch-knob" />
                      </button>
                    </td>
                    <td>{formatDateShort(grp.last_synced_at)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="akb-btn akb-btn-ghost"
                        disabled={syncingKey !== null}
                        onClick={() => handleSyncKnowledge(grp.key)}
                      >
                        {syncingKey === grp.key ? 'Đang đồng bộ...' : 'Đồng bộ'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: CẤU HÌNH RAG */}
      {activeTab === 'rag-config' && ragConfig && (
        <form onSubmit={handleSaveRagConfig} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="akb-surface">
            <div className="akb-surface-header">
              <div>
                <h2 className="akb-surface-title">Tham số Embedding, Chunking &amp; Truy xuất</h2>
                <p className="akb-surface-sub">
                  Thay đổi Chunk Size hoặc Overlap sẽ áp dụng cho các lần lập chỉ mục tiếp theo.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="akb-btn akb-btn-secondary"
                  disabled={savingRag}
                  onClick={handleResetRagConfig}
                >
                  Khôi phục mặc định
                </button>
                <button type="submit" className="akb-btn akb-btn-primary" disabled={savingRag}>
                  {savingRag ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
              </div>
            </div>
            <div className="akb-surface-body">
              <div className="akb-form-grid">
                <div className="akb-field">
                  <label htmlFor="rag-embedding-model">Embedding Model</label>
                  <input
                    id="rag-embedding-model"
                    className="akb-input akb-mono"
                    value={ragConfig.embedding_model}
                    onChange={(e) =>
                      setRagConfig({ ...ragConfig, embedding_model: e.target.value })
                    }
                  />
                  <span className="akb-field-hint">
                    Mô hình đa ngôn ngữ 384 chiều tối ưu cho tiếng Việt.
                  </span>
                </div>

                <div className="akb-field">
                  <label htmlFor="rag-vector-db">Vector Database</label>
                  <select
                    id="rag-vector-db"
                    className="akb-select"
                    value={ragConfig.vector_db}
                    onChange={(e) => setRagConfig({ ...ragConfig, vector_db: e.target.value })}
                  >
                    <option value="qdrant">Qdrant Vector Database</option>
                    <option value="in_memory_hybrid">Hybrid Vector Index nội bộ (CPU)</option>
                  </select>
                  <span className="akb-field-hint">
                    Trạng thái Qdrant: <strong>{ragConfig.qdrant_connection.status_label}</strong>
                  </span>
                </div>

                <div className="akb-field">
                  <label htmlFor="rag-qdrant-url">Qdrant Endpoint URL</label>
                  <input
                    id="rag-qdrant-url"
                    className="akb-input akb-mono"
                    value={ragConfig.qdrant_url}
                    onChange={(e) => setRagConfig({ ...ragConfig, qdrant_url: e.target.value })}
                  />
                </div>

                <div className="akb-field">
                  <label htmlFor="rag-qdrant-col">Qdrant Collection</label>
                  <input
                    id="rag-qdrant-col"
                    className="akb-input akb-mono"
                    value={ragConfig.qdrant_collection}
                    onChange={(e) =>
                      setRagConfig({ ...ragConfig, qdrant_collection: e.target.value })
                    }
                  />
                </div>

                <div className="akb-field">
                  <label htmlFor="rag-chunk-size">Chunk Size (ký tự)</label>
                  <input
                    id="rag-chunk-size"
                    type="number"
                    min={200}
                    max={2000}
                    className="akb-input"
                    value={ragConfig.chunk_size}
                    onChange={(e) =>
                      setRagConfig({ ...ragConfig, chunk_size: Number(e.target.value) })
                    }
                  />
                  <span className="akb-field-hint">Khuyến nghị: 500–800 ký tự.</span>
                </div>

                <div className="akb-field">
                  <label htmlFor="rag-chunk-overlap">Chunk Overlap (ký tự)</label>
                  <input
                    id="rag-chunk-overlap"
                    type="number"
                    min={0}
                    max={500}
                    className="akb-input"
                    value={ragConfig.chunk_overlap}
                    onChange={(e) =>
                      setRagConfig({ ...ragConfig, chunk_overlap: Number(e.target.value) })
                    }
                  />
                  <span className="akb-field-hint">Khuyến nghị: 80–150 ký tự để giữ mạch ngữ cảnh.</span>
                </div>

                <div className="akb-field">
                  <label htmlFor="rag-top-k">Top-K (số đoạn truy xuất)</label>
                  <input
                    id="rag-top-k"
                    type="number"
                    min={1}
                    max={15}
                    className="akb-input"
                    value={ragConfig.top_k}
                    onChange={(e) => setRagConfig({ ...ragConfig, top_k: Number(e.target.value) })}
                  />
                </div>

                <div className="akb-field">
                  <label htmlFor="rag-threshold">Similarity Threshold (0.05 – 0.95)</label>
                  <input
                    id="rag-threshold"
                    type="number"
                    step="0.01"
                    min={0.05}
                    max={0.95}
                    className="akb-input"
                    value={ragConfig.similarity_threshold}
                    onChange={(e) =>
                      setRagConfig({
                        ...ragConfig,
                        similarity_threshold: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Qdrant Connection & Protected Secret Management (NO plain-text API keys) */}
          <section className="akb-surface">
            <div className="akb-surface-header">
              <div>
                <h2 className="akb-surface-title">Kết nối Qdrant &amp; Quản lý khóa bí mật</h2>
                <p className="akb-surface-sub">
                  API Key không bao giờ được hiển thị dạng văn bản thường trên giao diện trình duyệt.
                </p>
              </div>
              <span
                className={`akb-badge ${
                  ragConfig.qdrant_connection.connected ? 'indexed' : 'processing'
                }`}
              >
                <span className="akb-badge-dot" />
                {ragConfig.qdrant_connection.status_label}
              </span>
            </div>
            <div className="akb-surface-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="akb-secret-box">
                <div>
                  <strong>Groq LLM API Key</strong>
                  <div className="akb-doc-meta">{ragConfig.secrets_status.managed_via}</div>
                </div>
                <span className="akb-mono">
                  {ragConfig.secrets_status.groq_api_key_configured
                    ? ragConfig.secrets_status.groq_api_key_masked
                    : 'Chưa thiết lập trên máy chủ'}
                </span>
              </div>
              <div className="akb-secret-box">
                <div>
                  <strong>Qdrant API Key</strong>
                  <div className="akb-doc-meta">{ragConfig.qdrant_connection.detail}</div>
                </div>
                <span className="akb-mono">
                  {ragConfig.secrets_status.qdrant_api_key_configured
                    ? ragConfig.secrets_status.qdrant_api_key_masked
                    : 'Chưa thiết lập (chế độ nội bộ)'}
                </span>
              </div>
            </div>
          </section>
        </form>
      )}

      {/* TAB 5: KIỂM THỬ CHATBOT (PLAYGROUND) */}
      {activeTab === 'playground' && (
        <div className="akb-playground-grid">
          <section className="akb-surface">
            <div className="akb-surface-header">
              <div>
                <h2 className="akb-surface-title">Chatbot RAG Playground</h2>
                <p className="akb-surface-sub">
                  Kiểm thử trực tiếp câu trả lời, độ trễ và độ bám sát tài liệu nguồn.
                </p>
              </div>
              {pgResult && (
                <span className="akb-file-chip">
                  {pgResult.response_time_ms} ms · {pgResult.model}
                </span>
              )}
            </div>
            <div className="akb-surface-body">
              <div className="akb-prompt-bar">
                <input
                  type="text"
                  className="akb-input"
                  style={{ flex: 1 }}
                  placeholder="Nhập câu hỏi kiểm thử (vd: Tạo tài khoản như thế nào? Có hoàn tiền không?)..."
                  value={pgQuestion}
                  onChange={(e) => setPgQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !pgRunning) handleRunPlayground();
                  }}
                />
                <button
                  type="button"
                  className="akb-btn akb-btn-primary"
                  disabled={pgRunning}
                  onClick={() => handleRunPlayground()}
                >
                  {pgRunning ? 'Đang chạy...' : 'Gửi'}
                </button>
              </div>

              <div className="akb-quick-prompts">
                {QUICK_PLAYGROUND_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="akb-quick-chip"
                    onClick={() => handleRunPlayground(sample)}
                  >
                    {sample}
                  </button>
                ))}
              </div>

              {pgResult ? (
                <>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
                    <span className="akb-badge indexed">
                      <span className="akb-badge-dot" />
                      Intent: {pgResult.intent || 'KNOWLEDGE'}
                    </span>
                    {pgResult.tools_used && pgResult.tools_used.length > 0 && (
                      <span className="akb-file-chip">
                        Tool: {pgResult.tools_used.join(', ')}
                      </span>
                    )}
                    <span className="akb-file-chip">
                      {pgResult.retrieved_docs.length} nguồn truy xuất
                    </span>
                  </div>
                  <div className="akb-answer-box">{pgResult.answer}</div>
                  {pgResult.context_sent_to_llm && (
                    <details style={{ marginTop: 10 }}>
                      <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: '#5d6663' }}>
                        Xem Context thực tế đã gửi cho Groq LLM
                      </summary>
                      <pre
                        style={{
                          marginTop: 8,
                          padding: 12,
                          borderRadius: 8,
                          background: '#faf8f4',
                          border: '1px solid #e6dfd3',
                          fontSize: 11.5,
                          whiteSpace: 'pre-wrap',
                          maxHeight: 220,
                          overflowY: 'auto',
                        }}
                      >
                        {pgResult.context_sent_to_llm}
                      </pre>
                    </details>
                  )}
                  <div className="akb-eval-bar">
                    <span>
                      Câu trả lời có đúng với tài liệu nguồn không?
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className={`akb-btn ${
                          pgResult.is_accurate === true ? 'akb-btn-primary' : 'akb-btn-secondary'
                        }`}
                        style={{ height: 30, fontSize: 12 }}
                        disabled={pgRatingBusy}
                        onClick={() => handleRatePlayground(true)}
                      >
                        ✓ Đúng tài liệu nguồn
                      </button>
                      <button
                        type="button"
                        className={`akb-btn ${
                          pgResult.is_accurate === false ? 'akb-btn-danger' : 'akb-btn-secondary'
                        }`}
                        style={{ height: 30, fontSize: 12 }}
                        disabled={pgRatingBusy}
                        onClick={() => handleRatePlayground(false)}
                      >
                        ✕ Chưa chính xác
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="akb-empty">
                  Nhập câu hỏi ở trên hoặc chọn một câu mẫu để kiểm tra truy xuất RAG &amp; câu trả lời.
                </div>
              )}
            </div>
          </section>

          <section className="akb-surface">
            <div className="akb-surface-header">
              <div>
                <h2 className="akb-surface-title">
                  Tài liệu &amp; Chunks được truy xuất ({pgResult?.retrieved_docs.length ?? 0})
                </h2>
                <p className="akb-surface-sub">
                  Xếp hạng theo Similarity Score thực tế từ Hybrid RAG Index.
                </p>
              </div>
            </div>
            {!pgResult || pgResult.retrieved_docs.length === 0 ? (
              <div className="akb-empty">
                {pgResult
                  ? 'Không có tài liệu nào vượt ngưỡng Similarity Threshold (câu hỏi ngoài phạm vi).'
                  : 'Chưa có kết quả truy xuất.'}
              </div>
            ) : (
              <div>
                {pgResult.retrieved_docs.map((doc) => (
                  <div key={doc.doc_id} className="akb-chunk-card">
                    <div className="akb-chunk-head">
                      <div>
                        <span className="akb-doc-name">{doc.title}</span>
                        <span className="akb-doc-meta">
                          {doc.source_type}
                          {doc.url ? ` · ${doc.url}` : ''}
                        </span>
                      </div>
                      <span className="akb-score-pill">Score: {doc.score.toFixed(3)}</span>
                    </div>
                    <p className="akb-chunk-text">{doc.chunk_content}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODAL 1: THÊM TÀI LIỆU (PDF / DOCX / TXT / MD hoặc nhập trực tiếp) */}
      <Modal
        isOpen={showAddDocModal}
        onClose={() => setShowAddDocModal(false)}
        title="Thêm tài liệu vào kho tri thức AI"
      >
        <form className="akb-modal-form" onSubmit={handleCreateDocument}>
          <div className="akb-field">
            <label htmlFor="akb-upload-file">Tải lên tệp (PDF, DOCX, TXT, Markdown)</label>
            <input
              id="akb-upload-file"
              type="file"
              accept=".pdf,.docx,.txt,.md,.markdown"
              className="akb-input"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setAddDocFile(f);
                if (f && !addDocTitle.trim()) setAddDocTitle(f.name);
              }}
            />
            <span className="akb-field-hint">
              Tối đa 10MB. Nếu không chọn tệp, bạn có thể dán nội dung văn bản ở dưới.
            </span>
          </div>

          <div className="akb-form-grid">
            <div className="akb-field">
              <label htmlFor="akb-doc-title">Tên tài liệu</label>
              <input
                id="akb-doc-title"
                className="akb-input"
                placeholder="Vd: Chính sách hoàn tiền Workshop 2026"
                value={addDocTitle}
                onChange={(e) => setAddDocTitle(e.target.value)}
                required={!addDocFile}
              />
            </div>
            <div className="akb-field">
              <label htmlFor="akb-doc-cat">Danh mục</label>
              <select
                id="akb-doc-cat"
                className="akb-select"
                value={addDocCategory}
                onChange={(e) => setAddDocCategory(e.target.value)}
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="akb-field">
            <label htmlFor="akb-doc-url">Đường dẫn liên kết (tùy chọn)</label>
            <input
              id="akb-doc-url"
              className="akb-input akb-mono"
              placeholder="/workshops hoặc /profile"
              value={addDocUrl}
              onChange={(e) => setAddDocUrl(e.target.value)}
            />
          </div>

          {!addDocFile && (
            <div className="akb-field">
              <label htmlFor="akb-doc-content">Nội dung tài liệu (Markdown / Văn bản)</label>
              <textarea
                id="akb-doc-content"
                className="akb-textarea"
                placeholder="Nhập nội dung chính sách hoặc hướng dẫn (không chứa dữ liệu cá nhân/thanh toán riêng tư)..."
                value={addDocContent}
                onChange={(e) => setAddDocContent(e.target.value)}
                required={!addDocFile}
              />
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={addDocApprove}
              onChange={(e) => setAddDocApprove(e.target.checked)}
            />
            Phê duyệt và đưa vào sử dụng cho Chatbot ngay sau khi lập chỉ mục
          </label>

          <div className="akb-modal-footer">
            <button
              type="button"
              className="akb-btn akb-btn-secondary"
              onClick={() => setShowAddDocModal(false)}
            >
              Hủy
            </button>
            <button type="submit" className="akb-btn akb-btn-primary" disabled={submittingDoc}>
              {submittingDoc ? 'Đang xử lý...' : 'Lưu & Lập chỉ mục'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL 2: TẠO FAQ */}
      <Modal
        isOpen={showFaqModal}
        onClose={() => setShowFaqModal(false)}
        title="Tạo câu hỏi thường gặp (FAQ)"
      >
        <form className="akb-modal-form" onSubmit={handleCreateFaq}>
          <div className="akb-form-grid">
            <div className="akb-field">
              <label htmlFor="akb-faq-cat">Nhóm nguồn</label>
              <select
                id="akb-faq-cat"
                className="akb-select"
                value={faqCategory}
                onChange={(e) => setFaqCategory(e.target.value)}
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="akb-field">
              <label htmlFor="akb-faq-url">Đường dẫn kèm theo (tùy chọn)</label>
              <input
                id="akb-faq-url"
                className="akb-input akb-mono"
                placeholder="/register hoặc /profile"
                value={faqUrl}
                onChange={(e) => setFaqUrl(e.target.value)}
              />
            </div>
          </div>

          <div className="akb-field">
            <label htmlFor="akb-faq-q">Câu hỏi</label>
            <input
              id="akb-faq-q"
              className="akb-input"
              placeholder="Vd: Làm sao để đổi mật khẩu tài khoản LocalCraft?"
              value={faqQuestion}
              onChange={(e) => setFaqQuestion(e.target.value)}
              required
            />
          </div>

          <div className="akb-field">
            <label htmlFor="akb-faq-a">Câu trả lời chuẩn</label>
            <textarea
              id="akb-faq-a"
              className="akb-textarea"
              placeholder="Nhập câu trả lời chính xác, rõ ràng để AI Chatbot trích dẫn..."
              value={faqAnswer}
              onChange={(e) => setFaqAnswer(e.target.value)}
              required
            />
          </div>

          <div className="akb-modal-footer">
            <button
              type="button"
              className="akb-btn akb-btn-secondary"
              onClick={() => setShowFaqModal(false)}
            >
              Hủy
            </button>
            <button type="submit" className="akb-btn akb-btn-primary" disabled={submittingFaq}>
              {submittingFaq ? 'Đang lưu...' : 'Tạo FAQ'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL 3: XEM CHI TIẾT & CHỈNH SỬA TÀI LIỆU */}
      <Modal
        isOpen={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={editMode ? 'Chỉnh sửa tài liệu' : detailDoc?.title || 'Chi tiết tài liệu'}
      >
        {detailDoc && (
          editMode ? (
            <form className="akb-modal-form" onSubmit={handleSaveEdit}>
              <div className="akb-form-grid">
                <div className="akb-field">
                  <label>Tên tài liệu</label>
                  <input
                    className="akb-input"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="akb-field">
                  <label>Danh mục</label>
                  <select
                    className="akb-select"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="akb-field">
                <label>Đường dẫn liên kết</label>
                <input
                  className="akb-input akb-mono"
                  value={editUrl}
                  onChange={(e) => setEditUrl(e.target.value)}
                />
              </div>
              <div className="akb-field">
                <label>Nội dung tài liệu</label>
                <textarea
                  className="akb-textarea"
                  style={{ minHeight: 180 }}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  required
                />
              </div>
              <div className="akb-modal-footer">
                <button
                  type="button"
                  className="akb-btn akb-btn-secondary"
                  onClick={() => setEditMode(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="akb-btn akb-btn-primary" disabled={savingEdit}>
                  {savingEdit ? 'Đang lưu...' : 'Lưu & Lập chỉ mục lại'}
                </button>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="akb-file-chip">{detailDoc.file_type}</span>
                <span className="akb-file-chip">v{detailDoc.version || 1}</span>
                <span>{detailDoc.category_label}</span>
                {renderIndexBadge(detailDoc.index_status)}
                <span className="akb-doc-meta">
                  Lập chỉ mục gần nhất: {formatDateShort(detailDoc.last_indexed_at || detailDoc.updated_at)}
                </span>
              </div>
              {detailDoc.processing_log && (
                <details>
                  <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: '#5d6663' }}>
                    Xem Processing Logs
                  </summary>
                  <pre
                    style={{
                      marginTop: 6,
                      padding: 10,
                      borderRadius: 8,
                      background: '#faf8f4',
                      border: '1px solid #e6dfd3',
                      fontSize: 11.5,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {detailDoc.processing_log}
                  </pre>
                </details>
              )}
              <div className="akb-answer-box" style={{ marginTop: 0, maxHeight: 220, overflowY: 'auto' }}>
                {detailDoc.content || '(Không có nội dung)'}
              </div>
              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13.5, color: '#002720' }}>
                  Phân đoạn đã lập chỉ mục ({detailDoc.chunks?.length ?? 0} chunks)
                </h4>
                <div className="akb-surface" style={{ maxHeight: 220, overflowY: 'auto' }}>
                  {(detailDoc.chunks || []).map((ch) => (
                    <div key={ch.chunk_id} className="akb-chunk-card">
                      <div className="akb-chunk-head">
                        <span className="akb-file-chip">Chunk #{ch.chunk_index}</span>
                        <span className="akb-doc-meta">{ch.token_count} tokens</span>
                      </div>
                      <p className="akb-chunk-text">{ch.content}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div className="akb-modal-footer">
                <button
                  type="button"
                  className="akb-btn akb-btn-secondary"
                  onClick={() => setEditMode(true)}
                >
                  Chỉnh sửa
                </button>
                <button
                  type="button"
                  className="akb-btn akb-btn-primary"
                  onClick={() => setDetailDoc(null)}
                >
                  Đóng
                </button>
              </div>
            </div>
          )
        )}
      </Modal>
    </div>
  );
};

export default AdminKnowledgeBaseScreen;
