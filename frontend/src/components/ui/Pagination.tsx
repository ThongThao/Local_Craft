import React, { useMemo } from 'react';

export interface PaginationProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
  compact?: boolean;
  className?: string;
}

const buildPageTokens = (currentPage: number, totalPages: number): Array<number | 'ellipsis'> => {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const tokens: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);

  if (left > 2) tokens.push('ellipsis');
  for (let p = left; p <= right; p += 1) {
    tokens.push(p);
  }
  if (right < totalPages - 1) tokens.push('ellipsis');
  tokens.push(totalPages);
  return tokens;
};

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  itemLabel = 'mục',
  compact = false,
  className = '',
}) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, totalItems);

  const tokens = useMemo(
    () => buildPageTokens(safePage, totalPages),
    [safePage, totalPages]
  );

  if (totalItems === 0 || totalPages <= 1) {
    return null;
  }

  return (
    <nav
      className={`lc-pagination ${compact ? 'is-compact' : ''} ${className}`.trim()}
      aria-label="Phân trang"
    >
      <div className="lc-pagination-info">
        Hiển thị <strong>{startItem}–{endItem}</strong> trong tổng số{' '}
        <strong>{totalItems}</strong> {itemLabel}
      </div>

      <div className="lc-pagination-controls">
        <button
          type="button"
          className="lc-page-btn nav"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          aria-label="Trang trước"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
            <polyline points="15 18 9 12 15 6" />
          </svg>
          <span>Trước</span>
        </button>

        {tokens.map((token, idx) =>
          token === 'ellipsis' ? (
            <span key={`el-${idx}`} className="lc-page-ellipsis" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={token}
              type="button"
              className={`lc-page-btn num ${token === safePage ? 'active' : ''}`}
              aria-current={token === safePage ? 'page' : undefined}
              onClick={() => {
                if (token !== safePage) onPageChange(token);
              }}
            >
              {token}
            </button>
          )
        )}

        <button
          type="button"
          className="lc-page-btn nav"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          aria-label="Trang sau"
        >
          <span>Sau</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>
    </nav>
  );
};

export default Pagination;
