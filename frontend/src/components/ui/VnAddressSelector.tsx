import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  normalizeVnText,
  useVnProvinces,
  useVnWards,
} from '@/services/api/vnAddress';

interface SearchableSelectOption {
  value: string;
  label: string;
}

interface SearchableSelectProps {
  id?: string;
  value: string;
  options: SearchableSelectOption[];
  placeholder: string;
  searchPlaceholder: string;
  emptyText: string;
  disabled?: boolean;
  isLoading?: boolean;
  hasError?: boolean;
  onChange: (value: string) => void;
}

const SearchableSelect: React.FC<SearchableSelectProps> = ({
  id,
  value,
  options,
  placeholder,
  searchPlaceholder,
  emptyText,
  disabled = false,
  isLoading = false,
  hasError = false,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery('');
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = normalizeVnText(query);
    if (!q) return options;
    return options.filter((opt) => normalizeVnText(opt.label).includes(q));
  }, [options, query]);

  return (
    <div ref={wrapRef} className={`vn-select-wrap ${open ? 'is-open' : ''}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        className={`vn-select-trigger ${hasError ? 'is-error' : ''} ${!value ? 'is-placeholder' : ''}`}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        aria-expanded={open}
      >
        <span className="vn-select-value">
          {isLoading ? 'Đang tải danh sách...' : value || placeholder}
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          className="vn-select-chevron"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && !disabled && (
        <div className="vn-select-dropdown" role="listbox">
          <div className="vn-select-search-box">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
            />
            {query && (
              <button
                type="button"
                className="vn-select-clear"
                onClick={() => setQuery('')}
                aria-label="Xóa tìm kiếm"
              >
                ×
              </button>
            )}
          </div>

          <div className="vn-select-list">
            {filtered.length === 0 ? (
              <div className="vn-select-empty">{emptyText}</div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`vn-select-option ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  >
                    <span>{opt.label}</span>
                    {isSelected && <span className="vn-select-check">✓</span>}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export interface VnProvinceSelectProps {
  id?: string;
  value: string;
  onChange: (provinceName: string) => void;
  placeholder?: string;
  hasError?: boolean;
  disabled?: boolean;
}

/**
 * Lightweight 34-province searchable selector (calls ONLY province.json).
 */
export const VnProvinceSelect: React.FC<VnProvinceSelectProps> = ({
  id,
  value,
  onChange,
  placeholder = 'Chọn Tỉnh / Thành phố...',
  hasError = false,
  disabled = false,
}) => {
  const { provinces, isLoading } = useVnProvinces();
  const options = useMemo(
    () => provinces.map((p) => ({ value: p.name_local, label: p.name_local })),
    [provinces]
  );

  return (
    <SearchableSelect
      id={id}
      value={value}
      options={options}
      placeholder={placeholder}
      searchPlaceholder="Tìm nhanh 34 tỉnh / thành phố..."
      emptyText="Không tìm thấy tỉnh / thành phố phù hợp"
      disabled={disabled}
      isLoading={isLoading && options.length === 0}
      hasError={hasError}
      onChange={onChange}
    />
  );
};

export interface VnAddressFieldsProps {
  province: string;
  ward: string;
  detail: string;
  onProvinceChange: (province: string) => void;
  onWardChange: (ward: string) => void;
  onDetailChange: (detail: string) => void;
  provinceError?: string;
  wardError?: string;
  detailError?: string;
  requiredProvince?: boolean;
  requiredDetail?: boolean;
  detailLabel?: string;
  detailPlaceholder?: string;
  idPrefix?: string;
}

/**
 * Complete 2-tier Vietnam Address input (34 Provinces -> 3,321 Wards -> Street detail)
 * powered by OpenAdminData API.
 */
export const VnAddressFields: React.FC<VnAddressFieldsProps> = ({
  province,
  ward,
  detail,
  onProvinceChange,
  onWardChange,
  onDetailChange,
  provinceError,
  wardError,
  detailError,
  requiredProvince = false,
  requiredDetail = false,
  detailLabel = 'Địa chỉ chi tiết (Số nhà, tên đường, thôn/xóm)',
  detailPlaceholder = 'Số nhà, tên đường, thôn/xóm...',
  idPrefix = 'vn-addr',
}) => {
  const { provinces, isLoading: loadingProvinces } = useVnProvinces();
  const { wards, isLoading: loadingWards } = useVnWards(province);

  const provinceOptions = useMemo(
    () => provinces.map((p) => ({ value: p.name_local, label: p.name_local })),
    [provinces]
  );
  const wardOptions = useMemo(
    () => wards.map((w) => ({ value: w.name_local, label: w.name_local })),
    [wards]
  );

  return (
    <div className="vn-addr-group">
      <div className="vn-addr-row">
        <div className="vn-addr-field">
          <label className="vn-addr-label" htmlFor={`${idPrefix}-province`}>
            Tỉnh / Thành phố {requiredProvince && <span className="vn-addr-req">*</span>}
          </label>
          <SearchableSelect
            id={`${idPrefix}-province`}
            value={province}
            options={provinceOptions}
            placeholder="Chọn Tỉnh / Thành phố"
            searchPlaceholder="Tìm nhanh tỉnh / thành phố..."
            emptyText="Không tìm thấy tỉnh / thành phố"
            isLoading={loadingProvinces && provinceOptions.length === 0}
            hasError={Boolean(provinceError)}
            onChange={(nextProv) => {
              onProvinceChange(nextProv);
              if (nextProv !== province) {
                onWardChange('');
              }
            }}
          />
          {provinceError && <span className="vn-addr-err">{provinceError}</span>}
        </div>

        <div className="vn-addr-field">
          <label className="vn-addr-label" htmlFor={`${idPrefix}-ward`}>
            Phường / Xã
          </label>
          <SearchableSelect
            id={`${idPrefix}-ward`}
            value={ward}
            options={wardOptions}
            placeholder={
              province
                ? loadingWards && wardOptions.length === 0
                  ? 'Đang tải phường / xã...'
                  : 'Chọn Phường / Xã'
                : 'Chọn Tỉnh / Thành phố trước'
            }
            searchPlaceholder="Tìm nhanh phường / xã..."
            emptyText={
              province
                ? 'Không tìm thấy phường / xã phù hợp'
                : 'Vui lòng chọn Tỉnh / Thành phố trước'
            }
            disabled={!province}
            isLoading={Boolean(province) && loadingWards && wardOptions.length === 0}
            hasError={Boolean(wardError)}
            onChange={onWardChange}
          />
          {wardError && <span className="vn-addr-err">{wardError}</span>}
        </div>
      </div>

      <div className="vn-addr-field">
        <label className="vn-addr-label" htmlFor={`${idPrefix}-detail`}>
          {detailLabel} {requiredDetail && <span className="vn-addr-req">*</span>}
        </label>
        <input
          id={`${idPrefix}-detail`}
          type="text"
          className={`vn-addr-input ${detailError ? 'is-error' : ''}`}
          value={detail}
          onChange={(e) => onDetailChange(e.target.value)}
          placeholder={detailPlaceholder}
        />
        {detailError && <span className="vn-addr-err">{detailError}</span>}
      </div>
    </div>
  );
};

export default VnAddressFields;
