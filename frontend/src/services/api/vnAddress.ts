import { useEffect, useMemo, useState } from 'react';

export const VN_PROVINCE_API_URL = 'https://api.openadmindata.org/api/v1/vn/province.json';
export const VN_WARD_API_URL = 'https://api.openadmindata.org/api/v1/vn/ward.json';
export const VN_FULL_API_URL = 'https://api.openadmindata.org/api/v1/countries/vn.json';

export interface VnProvince {
  id: string;
  name_local: string;
  name_en?: string;
  slug?: string;
  lat?: number;
  lon?: number;
}

export interface VnWard {
  id: string;
  name_local: string;
  name_en?: string;
  slug?: string;
  parent_id: string;
  parent_name_local?: string;
  parent_name_en?: string;
  lat?: number;
  lon?: number;
}

interface OpenAdminListResponse<T> {
  count?: number;
  entities?: T[];
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const PROVINCE_STORAGE_KEY = 'lc_vn_provinces_v1';
const WARD_STORAGE_KEY = 'lc_vn_wards_v1';

let memoryProvinces: VnProvince[] | null = null;
let memoryWards: VnWard[] | null = null;
let provincePromise: Promise<VnProvince[]> | null = null;
let wardPromise: Promise<VnWard[]> | null = null;

function readStorageCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; data?: T };
    if (!parsed || !parsed.ts || !parsed.data) return null;
    if (Date.now() - parsed.ts > CACHE_TTL_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeStorageCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Ignore storage quota errors (3321 wards may exceed small quotas in some browsers; memory cache still works)
  }
}

export function normalizeVnText(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\b(thanh pho|tp\.?|tinh|phuong|xa|thi tran)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchProvinceName(candidate: string | undefined | null, target: string): boolean {
  if (!candidate || !target) return false;
  const a = normalizeVnText(candidate);
  const b = normalizeVnText(target);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Fetch 34 provinces/cities from OpenAdminData Vietnam API (cached).
 * Used for both location filters and address forms.
 */
export async function fetchVnProvinces(): Promise<VnProvince[]> {
  if (memoryProvinces && memoryProvinces.length > 0) {
    return memoryProvinces;
  }
  const cached = readStorageCache<VnProvince[]>(PROVINCE_STORAGE_KEY);
  if (cached && cached.length > 0) {
    memoryProvinces = cached;
    return cached;
  }
  if (!provincePromise) {
    provincePromise = fetch(VN_PROVINCE_API_URL)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as OpenAdminListResponse<VnProvince>;
        const list = Array.isArray(json.entities) ? json.entities : [];
        const sorted = [...list].sort((a, b) =>
          (a.name_local || '').localeCompare(b.name_local || '', 'vi')
        );
        memoryProvinces = sorted;
        writeStorageCache(PROVINCE_STORAGE_KEY, sorted);
        return sorted;
      })
      .catch((err) => {
        provincePromise = null;
        throw err;
      });
  }
  return provincePromise;
}

/**
 * Fetch 3,321 wards/communes from OpenAdminData Vietnam API (cached).
 * Only called on screens that have address forms (not location-only filters).
 */
export async function fetchVnWards(): Promise<VnWard[]> {
  if (memoryWards && memoryWards.length > 0) {
    return memoryWards;
  }
  const cached = readStorageCache<VnWard[]>(WARD_STORAGE_KEY);
  if (cached && cached.length > 0) {
    memoryWards = cached;
    return cached;
  }
  if (!wardPromise) {
    wardPromise = fetch(VN_WARD_API_URL)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as OpenAdminListResponse<VnWard>;
        const list = Array.isArray(json.entities) ? json.entities : [];
        const sorted = [...list].sort((a, b) =>
          (a.name_local || '').localeCompare(b.name_local || '', 'vi')
        );
        memoryWards = sorted;
        writeStorageCache(WARD_STORAGE_KEY, sorted);
        return sorted;
      })
      .catch((err) => {
        wardPromise = null;
        throw err;
      });
  }
  return wardPromise;
}

export function useVnProvinces() {
  const [provinces, setProvinces] = useState<VnProvince[]>(() => memoryProvinces || []);
  const [isLoading, setIsLoading] = useState<boolean>(!memoryProvinces);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (memoryProvinces && memoryProvinces.length > 0) {
      setProvinces(memoryProvinces);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    fetchVnProvinces()
      .then((list) => {
        if (active) {
          setProvinces(list);
          setError(null);
        }
      })
      .catch(() => {
        if (active) setError('Không thể tải danh sách 34 tỉnh/thành phố.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { provinces, isLoading, error };
}

export function useVnWards(provinceNameOrId?: string | null) {
  const { provinces } = useVnProvinces();
  const [allWards, setAllWards] = useState<VnWard[]>(() => memoryWards || []);
  const [isLoading, setIsLoading] = useState<boolean>(!memoryWards);

  useEffect(() => {
    let active = true;
    if (memoryWards && memoryWards.length > 0) {
      setAllWards(memoryWards);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    fetchVnWards()
      .then((list) => {
        if (active) setAllWards(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const matchedProvince = useMemo(() => {
    if (!provinceNameOrId) return null;
    const raw = provinceNameOrId.trim();
    return (
      provinces.find((p) => p.id === raw) ||
      provinces.find((p) => p.name_local === raw) ||
      provinces.find((p) => matchProvinceName(p.name_local, raw)) ||
      null
    );
  }, [provinces, provinceNameOrId]);

  const wards = useMemo(() => {
    if (!matchedProvince) return [];
    return allWards.filter((w) => w.parent_id === matchedProvince.id);
  }, [allWards, matchedProvince]);

  return { wards, allWards, matchedProvince, isLoading };
}

export function formatVnFullAddress(parts: {
  detail?: string;
  ward?: string;
  province?: string;
}): string {
  const detail = (parts.detail || '').trim();
  const ward = (parts.ward || '').trim();
  const province = (parts.province || '').trim();

  const out: string[] = [];
  if (detail) out.push(detail);

  const normDetail = normalizeVnText(detail);
  if (ward && !normDetail.includes(normalizeVnText(ward))) {
    out.push(ward);
  }
  const normSoFar = normalizeVnText(out.join(', '));
  if (province && !normSoFar.includes(normalizeVnText(province))) {
    out.push(province);
  }
  return out.join(', ');
}

/**
 * Best-effort parser to split an existing saved address string ("12 Phố Huế, Hai Bà Trưng, Hà Nội")
 * into { province, ward, detail } using the official 34 provinces & 3,321 wards datasets.
 */
export function parseVnAddressString(
  rawAddress: string,
  provinces: VnProvince[],
  allWards: VnWard[]
): { province: string; ward: string; detail: string } {
  const cleaned = (rawAddress || '').trim();
  if (!cleaned) return { province: '', ward: '', detail: '' };

  const segments = cleaned
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) return { province: '', ward: '', detail: cleaned };

  let foundProvince: VnProvince | null = null;
  let provinceIdx = -1;

  // Match province from the end first
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const match = provinces.find((p) => matchProvinceName(p.name_local, segments[i]));
    if (match) {
      foundProvince = match;
      provinceIdx = i;
      break;
    }
  }

  let foundWard: VnWard | null = null;
  let wardIdx = -1;

  if (foundProvince) {
    const provWards = allWards.filter((w) => w.parent_id === foundProvince!.id);
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      if (i === provinceIdx) continue;
      const match = provWards.find((w) => matchProvinceName(w.name_local, segments[i]));
      if (match) {
        foundWard = match;
        wardIdx = i;
        break;
      }
    }
  }

  const remaining = segments.filter((_, idx) => idx !== provinceIdx && idx !== wardIdx);

  return {
    province: foundProvince?.name_local || '',
    ward: foundWard?.name_local || '',
    detail: remaining.join(', '),
  };
}
