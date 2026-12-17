import React from 'react';

export interface OperationBookingItem {
  bookingId: number;
  id: string;
  createdAtFormatted?: string;
  customerName: string;
  customerCountry?: string;
  customerAvatarBg?: string;
  customerInitials?: string;
  workshopName: string;
  artisanName?: string;
  workshopNote?: string;
  scheduleTime: string;
  participantsCount: string;
  totalAmountFormatted: string;
  status: string;
  statusLabel: string;
}

interface ArtisanOperationsTableProps {
  onViewAll?: () => void;
  onViewBookingDetail?: (bookingId: number) => void;
  bookings?: OperationBookingItem[];
}

export const ArtisanOperationsTable: React.FC<ArtisanOperationsTableProps> = ({
  onViewAll,
  onViewBookingDetail,
  bookings: dynamicBookings,
}) => {
  const recentBookings = dynamicBookings !== undefined ? dynamicBookings : [];

  return (
    <div className="artisan-v2-operations-card">
      {/* Table Header Row with Title & "Xem tất cả" Link to V11 */}
      <div className="operations-header-bar">
        <div>
          <div className="operations-title-flex">
            <h3 className="operations-card-title">Lượt đặt workshop gần đây</h3>
            <span className="operations-count-pill">
              {recentBookings.length > 0 ? `${String(recentBookings.length).padStart(2, '0')} lượt mới nhất` : '0 lượt'}
            </span>
          </div>
          <p className="operations-card-subtitle">
            Danh sách du khách đăng ký tham gia các buổi trải nghiệm workshop tại làng nghề
          </p>
        </div>

        {/* Nút Xem tất cả dẫn tới màn hình V11 - Quản lý lượt đặt workshop */}
        <button
          type="button"
          className="operations-view-all-btn"
          onClick={onViewAll}
          title="Chuyển tới màn hình V11 – Quản lý lượt đặt workshop"
        >
          <span>Xem tất cả</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>

      {/* Table Container: 6 Cột rõ ràng, chuẩn phong cách di sản */}
      <div className="operations-table-wrap">
        <table className="operations-table">
          <thead>
            <tr>
              <th style={{ width: '22%' }}>KHÁCH HÀNG</th>
              <th style={{ width: '30%' }}>WORKSHOP &amp; NGHỆ NHÂN</th>
              <th style={{ width: '15%' }}>LỊCH THAM GIA</th>
              <th style={{ width: '10%' }}>SỐ LƯỢNG</th>
              <th style={{ width: '11%' }}>TỔNG TIỀN</th>
              <th style={{ width: '12%' }}>TRẠNG THÁI</th>
            </tr>
          </thead>
          <tbody>
            {recentBookings.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', padding: '36px 20px', color: '#64748b' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.5">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                      <line x1="16" y1="2" x2="16" y2="6" />
                      <line x1="8" y1="2" x2="8" y2="6" />
                      <line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                    <span style={{ fontSize: '13.5px', fontWeight: 600 }}>Chưa có lượt đặt workshop nào phát sinh</span>
                    <span style={{ fontSize: '12px', color: '#94a3b8' }}>Các lượt du khách đăng ký tham gia workshop sẽ hiển thị tại đây</span>
                  </div>
                </td>
              </tr>
            ) : (
              recentBookings.map((row) => (
              <tr
                key={row.bookingId || row.id}
                onClick={() => onViewBookingDetail?.(row.bookingId)}
                className="clickable-table-row"
                title="Bấm để xem chi tiết lượt đặt (V12)"
              >
                {/* 1. Khách hàng & Mã đặt chỗ */}
                <td>
                  <div className="guest-info-cell">
                    <div
                      className="guest-avatar-circle"
                      style={{ backgroundColor: row.customerAvatarBg }}
                    >
                      {row.customerInitials}
                    </div>
                    <div className="guest-texts">
                      <div className="guest-name-row">
                        <strong className="guest-name">{row.customerName}</strong>
                      </div>
                      <div className="guest-code">
                        {row.id}
                        {row.createdAtFormatted ? ` · ${row.createdAtFormatted}` : ''}
                      </div>
                    </div>
                  </div>
                </td>

                {/* 2. Workshop & Nghệ nhân */}
                <td>
                  <div className="workshop-info-cell">
                    <strong className="workshop-name">{row.workshopName}</strong>
                    {row.artisanName && (
                      <div className="workshop-note">
                        Nghệ nhân: <strong>{row.artisanName}</strong>
                      </div>
                    )}
                    {!row.artisanName && row.workshopNote && (
                      <div className="workshop-note">{row.workshopNote}</div>
                    )}
                  </div>
                </td>

                {/* 3. Lịch tham gia */}
                <td>
                  <div className="time-cell">{row.scheduleTime}</div>
                </td>

                {/* 4. Số lượng người */}
                <td>
                  <div className="quantity-cell">{row.participantsCount}</div>
                </td>

                {/* 5. Tổng tiền */}
                <td>
                  <div className="total-amount-cell">{row.totalAmountFormatted}</div>
                </td>

                {/* 6. Trạng thái (Đủ 6 trạng thái thực tế của WorkshopBooking) */}
                <td>
                  {(() => {
                    switch (row.status) {
                      case 'CONFIRMED':
                        return (
                          <span className="status-badge-v2 confirmed" title="Đã xác nhận và giữ chỗ">
                            <span className="dot" />
                            {row.statusLabel || 'Đã xác nhận'}
                          </span>
                        );
                      case 'PENDING':
                        return (
                          <span className="status-badge-v2 pending" title="Đang chờ xác nhận / thanh toán">
                            <span className="dot" />
                            {row.statusLabel || 'Chờ xác nhận'}
                          </span>
                        );
                      case 'CHECKED_IN':
                        return (
                          <span className="status-badge-v2 completed" title="Khách đã check-in tham gia buổi trải nghiệm">
                            <span className="dot" />
                            {row.statusLabel || 'Đã check-in'}
                          </span>
                        );
                      case 'COMPLETED':
                        return (
                          <span className="status-badge-v2 completed" title="Đơn đã hoàn thành">
                            <span className="dot" />
                            {row.statusLabel || 'Hoàn thành'}
                          </span>
                        );
                      case 'CANCELLED':
                        return (
                          <span className="status-badge-v2 cancelled" title="Lượt đặt đã hủy">
                            <span className="dot" />
                            {row.statusLabel || 'Đã hủy'}
                          </span>
                        );
                      case 'NO_SHOW':
                        return (
                          <span className="status-badge-v2 neutral" title="Khách không tham gia">
                            <span className="dot" />
                            {row.statusLabel || 'Không tham gia'}
                          </span>
                        );
                      case 'EXPIRED':
                        return (
                          <span className="status-badge-v2 neutral" title="Hết hạn giữ chỗ">
                            <span className="dot" />
                            {row.statusLabel || 'Hết hạn'}
                          </span>
                        );
                      default:
                        return (
                          <span className="status-badge-v2 neutral">
                            <span className="dot" />
                            {row.statusLabel || row.status}
                          </span>
                        );
                    }
                  })()}
                </td>
              </tr>
            ))
            )}
          </tbody>
        </table>
      </div>

      {/* Table Footer Helper */}
      <div className="operations-simple-footer">
        <span className="operations-footer-note">
          {recentBookings.length > 0
            ? `Hiển thị ${recentBookings.length} lượt đặt gần nhất · Bấm vào từng lượt đặt để xem chi tiết`
            : 'Chưa có lượt đặt workshop nào phát sinh'}
        </span>
      </div>
    </div>
  );
};

export default ArtisanOperationsTable;
