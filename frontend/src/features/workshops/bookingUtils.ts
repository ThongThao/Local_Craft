import { WorkshopSessionDto } from '@/services/api';

export const BOOKING_FALLBACK_IMG =
  'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=900&q=80';

export const WEEKDAY_SHORT = ['Ch.Nhật', 'T.Hai', 'T.Ba', 'T.Tư', 'T.Năm', 'T.Sáu', 'T.Bảy'];

export const WEEKDAY_FULL = [
  'Chủ Nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
];

export const formatVND = (amount: string | number): string => {
  const num = Number(amount);
  if (Number.isNaN(num)) return '0đ';
  return `${Math.round(num).toLocaleString('vi-VN')}đ`;
};

export const formatDurationHours = (minutes: number): string => {
  const hrs = minutes / 60;
  return Number.isInteger(hrs) ? `${hrs}.0 giờ` : `${hrs.toFixed(1)} giờ`;
};

export const toDateKey = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const formatTimeRange = (startIso: string, endIso: string): string => {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime())) return '';
  const fmt = (d: Date) =>
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return Number.isNaN(e.getTime()) ? fmt(s) : `${fmt(s)} - ${fmt(e)}`;
};

export const inferShiftLabel = (ses: WorkshopSessionDto): string => {
  if (ses.shift_label) return ses.shift_label;
  const h = new Date(ses.start_at).getHours();
  if (h < 12) return 'Ca Sáng';
  if (h < 17) return 'Ca Chiều';
  return 'Ca Tối';
};

export const formatFullDateVN = (dateKey: string): string => {
  if (!dateKey) return 'Chưa chọn ngày';
  const d = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateKey;
  const wd = WEEKDAY_FULL[d.getDay()];
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${wd}, ${dd}/${mm}/${yyyy}`;
};

export const formatMonthYearVN = (dateKey: string): string => {
  const d = dateKey ? new Date(`${dateKey}T00:00:00`) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return `Tháng ${d.getMonth() + 1}, ${d.getFullYear()}`;
};
