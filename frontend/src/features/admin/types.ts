export type AdminSectionKey =
  | 'dashboard'
  | 'accounts'
  | 'support'
  | 'villages'
  | 'products'
  | 'workshops'
  | 'transactions'
  | 'settlements'
  | 'reports'
  | 'settings'
  | 'profile';

export interface AdminSectionMeta {
  key: AdminSectionKey;
  label: string;
  breadcrumb: string;
  title: string;
  subtitle: string;
  group: 'overview' | 'people' | 'content' | 'system';
}

export const ADMIN_SECTION_GROUPS: Array<{
  key: AdminSectionMeta['group'];
  label: string;
}> = [
  { key: 'overview', label: 'Tổng quan' },
  { key: 'people', label: 'Người dùng & Đối tác' },
  { key: 'content', label: 'Nội dung & Giao dịch' },
  { key: 'system', label: 'Hệ thống' },
];

export const ADMIN_SECTIONS: AdminSectionMeta[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    breadcrumb: 'Dashboard',
    title: 'Tổng quan hệ thống',
    subtitle: 'Theo dõi và quản lý hoạt động của nền tảng LocalCraft',
    group: 'overview',
  },
  {
    key: 'accounts',
    label: 'Quản lý tài khoản',
    breadcrumb: 'Quản lý tài khoản',
    title: 'Quản lý tài khoản',
    subtitle: 'Theo dõi trạng thái, hồ sơ và hoạt động tài khoản người dùng trên hệ thống',
    group: 'people',
  },
  {
    key: 'support',
    label: 'Yêu cầu hỗ trợ',
    breadcrumb: 'Yêu cầu hỗ trợ',
    title: 'Yêu cầu hỗ trợ người dùng',
    subtitle: 'Tiếp nhận, phản hồi và duyệt yêu cầu đổi email, tài khoản và giao dịch từ người dùng',
    group: 'people',
  },
  {
    key: 'villages',
    label: 'Quản lý làng nghề',
    breadcrumb: 'Quản lý làng nghề',
    title: 'Quản lý làng nghề',
    subtitle: 'Theo dõi hoạt động làng nghề, phê duyệt hồ sơ đăng ký mới và kiểm soát trạng thái hiển thị',
    group: 'people',
  },
  {
    key: 'products',
    label: 'Quản lý sản phẩm',
    breadcrumb: 'Quản lý sản phẩm',
    title: 'Quản lý sản phẩm',
    subtitle: 'Kiểm duyệt tác phẩm thủ công mỹ nghệ trước khi hiển thị công khai',
    group: 'content',
  },
  {
    key: 'workshops',
    label: 'Quản lý workshop',
    breadcrumb: 'Quản lý workshop',
    title: 'Quản lý workshop',
    subtitle: 'Kiểm duyệt lịch trải nghiệm và chất lượng buổi học cùng nghệ nhân',
    group: 'content',
  },
  {
    key: 'transactions',
    label: 'Quản lý giao dịch',
    breadcrumb: 'Quản lý giao dịch',
    title: 'Quản lý giao dịch & Hoàn tiền',
    subtitle: 'Theo dõi thanh toán VNPay, đơn hàng, workshop và xét duyệt yêu cầu hoàn tiền',
    group: 'content',
  },
  {
    key: 'settlements',
    label: 'Tất toán làng nghề',
    breadcrumb: 'Tất toán làng nghề',
    title: 'Tất toán doanh thu làng nghề',
    subtitle: 'Duyệt yêu cầu tất toán từ các làng nghề và chuyển khoản sau khi trừ phí nền tảng',
    group: 'content',
  },
  {
    key: 'reports',
    label: 'Báo cáo và thống kê',
    breadcrumb: 'Báo cáo & Thống kê',
    title: 'Báo cáo và thống kê',
    subtitle: 'Phân tích doanh thu, tăng trưởng người dùng và hiệu suất làng nghề',
    group: 'system',
  },
  {
    key: 'settings',
    label: 'Kho tri thức AI',
    breadcrumb: 'Kho tri thức AI',
    title: 'Quản lý kho tri thức AI',
    subtitle: 'Quản lý tài liệu, nguồn dữ liệu và cấu hình RAG cho LocalCraft AI Chatbot',
    group: 'system',
  },
];

export const ADMIN_PROFILE_META: AdminSectionMeta = {
  key: 'profile',
  label: 'Hồ sơ quản trị viên',
  breadcrumb: 'Hồ sơ quản trị viên',
  title: 'Hồ sơ Quản trị viên',
  subtitle: 'Quản lý thông tin tài khoản, ảnh đại diện và bảo mật phiên quản trị LocalCraft',
  group: 'system',
};

export const getAdminSectionMeta = (key: AdminSectionKey): AdminSectionMeta => {
  if (key === 'profile') return ADMIN_PROFILE_META;
  return ADMIN_SECTIONS.find((s) => s.key === key) || ADMIN_SECTIONS[0];
};
