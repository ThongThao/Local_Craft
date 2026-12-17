import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ordersApi,
  chatbotApi,
  getAccessToken,
  CartItemDto,
} from '@/services/api';
import type { ChatbotCitation } from '@/services/api/chatbot';

interface ChatMessage {
  id: string;
  sender: 'assistant' | 'user';
  text: string;
  citations?: ChatbotCitation[];
}

const FALLBACK_PRODUCT_IMG =
  'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=180&q=80';

const navigateSpaPath = (href: string, onDone?: () => void) => {
  if (!href) return;
  if (href.startsWith('/')) {
    if (window.location.pathname !== href) {
      window.history.pushState({}, '', href);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    onDone?.();
  } else {
    window.open(href, '_blank', 'noopener,noreferrer');
  }
};

const renderInlineBold = (text: string, keyPrefix: string): React.ReactNode => {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, pIdx) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={`${keyPrefix}-b-${pIdx}`} style={{ fontWeight: 700 }}>
        {part.slice(2, -2)}
      </strong>
    ) : (
      <React.Fragment key={`${keyPrefix}-t-${pIdx}`}>{part}</React.Fragment>
    )
  );
};

const renderChatText = (raw: string, onLinkClick?: () => void): React.ReactNode => {
  const lines = raw.split('\n');
  const linkRegex = /((?:\*\*|`)?\[[^\]]+\]\(\s*(?:https?:\/\/[^/)]+)?\/[a-zA-Z0-9/_-]+\s*\)(?:\*\*|`)?)/g;
  return lines.map((line, lineIdx) => {
    const tokens = line.split(linkRegex);
    return (
      <React.Fragment key={lineIdx}>
        {tokens.map((token, tIdx) => {
          const m = token.match(
            /^(?:\*\*|`)?\[([^\]]+)\]\(\s*(?:https?:\/\/[^/)]+)?(\/[a-zA-Z0-9/_-]+)\s*\)(?:\*\*|`)?$/
          );
          if (m) {
            const label = m[1];
            const href = m[2];
            return (
              <a
                key={`${lineIdx}-lnk-${tIdx}`}
                href={href}
                onClick={(e) => {
                  e.preventDefault();
                  navigateSpaPath(href, onLinkClick);
                }}
                style={{
                  color: '#004238',
                  fontWeight: 700,
                  textDecoration: 'underline',
                  textUnderlineOffset: '2px',
                  cursor: 'pointer',
                }}
              >
                {label}
              </a>
            );
          }
          return renderInlineBold(token, `${lineIdx}-${tIdx}`);
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
};

export const FloatingActionBubbles: React.FC = () => {
  const [showScrollTop, setShowScrollTop] = useState<boolean>(false);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [cartOpen, setCartOpen] = useState<boolean>(false);
  const [inputMsg, setInputMsg] = useState<string>('');
  const [chatSessionId, setChatSessionId] = useState<number | null>(null);
  const [isSendingChat, setIsSendingChat] = useState<boolean>(false);

  const chatRef = useRef<HTMLDivElement>(null);
  const cartRef = useRef<HTMLDivElement>(null);

  // Real backend cart state
  const [cartItems, setCartItems] = useState<CartItemDto[]>([]);
  const [cartTotalCount, setCartTotalCount] = useState<number>(0);
  const [cartTotalAmount, setCartTotalAmount] = useState<number>(0);
  const [isLoadingCart, setIsLoadingCart] = useState<boolean>(false);
  const [cartBusyId, setCartBusyId] = useState<number | null>(null);
  const [cartFeedback, setCartFeedback] = useState<string | null>(null);

  // Real AI chat conversation
  const DEFAULT_GREETING: ChatMessage = {
    id: 'msg-1',
    sender: 'assistant',
    text: 'Dạ xin chào! Em là Trợ lý Di sản LocalCraft. Quý khách đang tìm kiếm tác phẩm thủ công, làng nghề hay workshop trải nghiệm nào ạ?',
  };
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([DEFAULT_GREETING]);
  const [chatHistoryLoaded, setChatHistoryLoaded] = useState<boolean>(false);

  const fetchRealCart = useCallback(async () => {
    if (!getAccessToken()) {
      setCartItems([]);
      setCartTotalCount(0);
      setCartTotalAmount(0);
      return;
    }
    setIsLoadingCart(true);
    try {
      const res = await ordersApi.getCart();
      if (res.success && res.data) {
        setCartItems(Array.isArray(res.data.items) ? res.data.items : []);
        setCartTotalCount(Number(res.data.total_items || 0));
        setCartTotalAmount(Number(res.data.total_amount || 0));
      }
    } catch {
      // keep silent when unauthenticated
    } finally {
      setIsLoadingCart(false);
    }
  }, []);

  useEffect(() => {
    fetchRealCart();
    const handleCartUpdated = () => fetchRealCart();
    const handleAuthExpired = () => {
      setCartItems([]);
      setCartTotalCount(0);
      setCartTotalAmount(0);
      setChatSessionId(null);
      setChatMessages([DEFAULT_GREETING]);
      setChatHistoryLoaded(false);
    };
    window.addEventListener('lc:cart-updated', handleCartUpdated);
    window.addEventListener('lc:auth-expired', handleAuthExpired);
    return () => {
      window.removeEventListener('lc:cart-updated', handleCartUpdated);
      window.removeEventListener('lc:auth-expired', handleAuthExpired);
    };
  }, [fetchRealCart]);

  useEffect(() => {
    const handleScroll = () => {
      setShowScrollTop(window.scrollY > 280);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (chatRef.current && !chatRef.current.contains(e.target as Node)) {
        setChatOpen(false);
      }
      if (cartRef.current && !cartRef.current.contains(e.target as Node)) {
        setCartOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleScrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const loadRecentChatHistory = useCallback(async () => {
    if (!getAccessToken() || chatHistoryLoaded) return;
    try {
      const res = await chatbotApi.getSessions();
      if (res.success && Array.isArray(res.data) && res.data.length > 0) {
        const latest = res.data[0];
        if (latest.messages && latest.messages.length > 0) {
          setChatSessionId(latest.chat_session_id);
          setChatMessages(
            latest.messages.map((m) => ({
              id: `db-${m.chat_message_id}`,
              sender: m.sender_type === 'USER' ? 'user' : 'assistant',
              text: m.message_content,
              citations: Array.isArray(m.metadata?.citations) ? m.metadata?.citations : undefined,
            }))
          );
        }
      }
    } catch {
      // keep default greeting if unavailable
    } finally {
      setChatHistoryLoaded(true);
    }
  }, [chatHistoryLoaded]);

  const toggleChat = () => {
    setCartOpen(false);
    const next = !chatOpen;
    setChatOpen(next);
    if (next) {
      loadRecentChatHistory();
    }
  };

  const handleResetChat = () => {
    setChatSessionId(null);
    setChatMessages([DEFAULT_GREETING]);
  };

  const toggleCart = () => {
    setChatOpen(false);
    const next = !cartOpen;
    setCartOpen(next);
    if (next) {
      setCartFeedback(null);
      fetchRealCart();
    }
  };

  const handleUpdateQty = async (item: CartItemDto, delta: number) => {
    const nextQty = item.quantity + delta;
    setCartBusyId(item.cart_item_id);
    setCartFeedback(null);
    try {
      const res =
        nextQty <= 0
          ? await ordersApi.removeCartItem(item.cart_item_id)
          : await ordersApi.updateCartItem(item.cart_item_id, nextQty);
      if (res.success && res.data) {
        setCartItems(Array.isArray(res.data.items) ? res.data.items : []);
        setCartTotalCount(Number(res.data.total_items || 0));
        setCartTotalAmount(Number(res.data.total_amount || 0));
      }
    } catch (err: any) {
      setCartFeedback(err?.message || 'Không thể cập nhật số lượng trong giỏ.');
    } finally {
      setCartBusyId(null);
    }
  };

  const handleSendMessage = async (customText?: string) => {
    const textToSend = (customText || inputMsg).trim();
    if (!textToSend || isSendingChat) return;

    setChatMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, sender: 'user', text: textToSend },
    ]);
    if (!customText) setInputMsg('');
    setIsSendingChat(true);

    try {
      const res = await chatbotApi.query(textToSend, chatSessionId);
      if (res.success && res.data) {
        if (res.data.session_id) setChatSessionId(res.data.session_id);
        setChatMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now()}`,
            sender: 'assistant',
            text: res.data.message || 'Em đã tiếp nhận câu hỏi của quý khách.',
            citations: Array.isArray(res.data.citations) ? res.data.citations : undefined,
          },
        ]);
      } else {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now()}`,
            sender: 'assistant',
            text: res.message || 'Xin lỗi, trợ lý AI hiện đang bận. Quý khách thử lại sau nhé!',
          },
        ]);
      }
    } catch {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          sender: 'assistant',
          text: 'Hiện không thể kết nối máy chủ trợ lý AI. Quý khách vui lòng thử lại sau giây lát!',
        },
      ]);
    } finally {
      setIsSendingChat(false);
    }
  };

  const isAuthenticated = Boolean(getAccessToken());

  return (
    <div className="floating-action-dock" aria-label="Công cụ tiện ích nổi">
      {/* 1. BACK TO TOP BUBBLE */}
      <div className="floating-bubble-item">
        <button
          type="button"
          onClick={handleScrollToTop}
          className={`floating-bubble-btn bubble-top ${showScrollTop ? 'visible' : ''}`}
          title="Trở về đầu trang"
          aria-label="Trở về đầu trang"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="18 15 12 9 6 15" />
          </svg>
        </button>
        <span className="floating-bubble-tooltip">Về đầu trang</span>
      </div>

      {/* 2. REAL CART BUBBLE & POPOVER */}
      <div ref={cartRef} className="floating-bubble-item">
        <button
          type="button"
          onClick={toggleCart}
          className={`floating-bubble-btn ${cartOpen ? 'active' : ''}`}
          title="Giỏ hàng di sản"
          aria-label="Mở giỏ hàng di sản"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
            <line x1="3" y1="6" x2="21" y2="6" />
            <path d="M16 10a4 4 0 0 1-8 0" />
          </svg>
          {cartTotalCount > 0 && <span className="cart-badge-count">{cartTotalCount}</span>}
        </button>
        <span className="floating-bubble-tooltip">Giỏ hàng ({cartTotalCount})</span>

        {cartOpen && (
          <div className="floating-cart-popover" role="dialog" aria-label="Chi tiết giỏ hàng">
            <div className="cart-popover-header">
              <div className="cart-header-title">
                <span>🛍️ Giỏ hàng Di sản</span>
                <span style={{ fontSize: '12px', fontWeight: 500, color: '#717A76' }}>
                  ({cartTotalCount} mục)
                </span>
              </div>
              <button
                type="button"
                className="chat-close-btn"
                onClick={() => setCartOpen(false)}
                title="Đóng giỏ hàng"
              >
                ✕
              </button>
            </div>

            {cartFeedback && (
              <div
                style={{
                  padding: '8px 14px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  background: '#f6f3ed',
                  color: '#002720',
                  borderBottom: '1px solid #e6d8c5',
                }}
              >
                {cartFeedback}
              </div>
            )}

            <div className="cart-popover-items">
              {!isAuthenticated ? (
                <div style={{ textAlign: 'center', padding: '32px 14px', color: '#717A76' }}>
                  <p style={{ fontSize: '26px', margin: '0 0 8px' }}>🔐</p>
                  <p style={{ fontSize: '14px', margin: 0, fontWeight: 600, color: '#002720' }}>
                    Đăng nhập để xem giỏ hàng
                  </p>
                  <p style={{ fontSize: '12px', margin: '6px 0 14px' }}>
                    Giỏ hàng của bạn được đồng bộ trực tiếp với tài khoản LocalCraft.
                  </p>
                  <button
                    type="button"
                    className="cart-checkout-btn"
                    onClick={() => {
                      setCartOpen(false);
                      window.dispatchEvent(new CustomEvent('lc:navigate-login'));
                    }}
                  >
                    Đăng nhập ngay
                  </button>
                </div>
              ) : isLoadingCart ? (
                <div style={{ textAlign: 'center', padding: '28px 12px', color: '#717A76', fontSize: 13 }}>
                  Đang đồng bộ giỏ hàng...
                </div>
              ) : cartItems.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '36px 12px', color: '#717A76' }}>
                  <p style={{ fontSize: '28px', margin: '0 0 8px' }}>🏺</p>
                  <p style={{ fontSize: '14px', margin: 0, fontWeight: 600 }}>
                    Giỏ hàng chưa có tác phẩm nào
                  </p>
                  <p style={{ fontSize: '12px', margin: '4px 0 0' }}>
                    Hãy khám phá các làng nghề và thêm tác phẩm yêu thích!
                  </p>
                </div>
              ) : (
                cartItems.map((item) => (
                  <div key={item.cart_item_id} className="cart-item-card">
                    <img
                      src={item.product_image || FALLBACK_PRODUCT_IMG}
                      alt={item.product_name}
                      className="cart-item-thumb"
                    />
                    <div className="cart-item-details">
                      <div>
                        <div className="cart-item-name">{item.product_name}</div>
                        <div className="cart-item-sub">{item.variant_name}</div>
                      </div>
                      <div className="cart-item-bottom">
                        <span className="cart-item-price">
                          {Math.round(Number(item.line_total || 0)).toLocaleString('vi-VN')}đ
                        </span>
                        <div className="cart-qty-controls">
                          <button
                            type="button"
                            className="cart-qty-btn"
                            disabled={cartBusyId === item.cart_item_id}
                            onClick={() => handleUpdateQty(item, -1)}
                            title="Giảm số lượng"
                          >
                            −
                          </button>
                          <span className="cart-qty-num">{item.quantity}</span>
                          <button
                            type="button"
                            className="cart-qty-btn"
                            disabled={
                              cartBusyId === item.cart_item_id ||
                              (item.sellable_quantity !== undefined &&
                                item.quantity >= item.sellable_quantity)
                            }
                            onClick={() => handleUpdateQty(item, 1)}
                            title="Tăng số lượng"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {isAuthenticated && cartItems.length > 0 && (
              <div className="cart-popover-footer">
                <div className="cart-subtotal-row">
                  <span>Tạm tính (chưa gồm phí ship):</span>
                  <span className="cart-subtotal-amount">
                    {Math.round(cartTotalAmount).toLocaleString('vi-VN')}đ
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCartOpen(false);
                    window.dispatchEvent(new CustomEvent('lc:navigate-cart'));
                  }}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 10,
                    border: '1px solid rgba(23, 61, 53, 0.35)',
                    background: '#ffffff',
                    color: '#002720',
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: 'pointer',
                    marginBottom: 8,
                  }}
                >
                  Xem giỏ hàng chi tiết ➔
                </button>

                <button
                  type="button"
                  className="cart-checkout-btn"
                  onClick={() => {
                    setCartOpen(false);
                    window.dispatchEvent(new CustomEvent('lc:navigate-checkout'));
                  }}
                >
                  Tiến hành đặt hàng &amp; Chọn vận chuyển ➔
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. REAL AI CHATBOT BUBBLE & POPOVER */}
      <div ref={chatRef} className="floating-bubble-item">
        <button
          type="button"
          onClick={toggleChat}
          className={`floating-bubble-btn bubble-chat ${chatOpen ? 'active' : ''}`}
          title="Trò chuyện tư vấn di sản"
          aria-label="Mở khung trò chuyện tư vấn"
        >
          <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <span className="chat-live-indicator" />
        </button>
        <span className="floating-bubble-tooltip">Tư vấn di sản 24/7</span>

        {chatOpen && (
          <div className="floating-chat-popover" role="dialog" aria-label="Tư vấn di sản trực tuyến">
            <div className="chat-popover-header">
              <div className="chat-header-info">
                <div className="chat-avatar-emblem">🏺</div>
                <div>
                  <div className="chat-header-title">Trợ Lý Di Sản LocalCraft</div>
                  <div className="chat-header-status">
                    <span className="status-dot-green" />
                    Trợ lý AI RAG trực tuyến
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {chatMessages.length > 1 && (
                  <button
                    type="button"
                    className="chat-close-btn"
                    onClick={handleResetChat}
                    title="Tạo cuộc trò chuyện mới"
                    style={{ fontSize: 12, width: 'auto', padding: '0 8px' }}
                  >
                    Mới
                  </button>
                )}
                <button
                  type="button"
                  className="chat-close-btn"
                  onClick={() => setChatOpen(false)}
                  title="Đóng hộp thoại"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="chat-popover-body">
              {chatMessages.map((msg) => (
                <div key={msg.id} className={`chat-message-bubble ${msg.sender}`}>
                  <div style={{ lineHeight: 1.55 }}>
                    {renderChatText(msg.text, () => setChatOpen(false))}
                  </div>
                  {msg.sender === 'assistant' && msg.citations && msg.citations.length > 0 && (
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '6px',
                        marginTop: '8px',
                        paddingTop: '6px',
                        borderTop: '1px solid rgba(0, 39, 32, 0.10)',
                      }}
                    >
                      {msg.citations.slice(0, 3).map((cit, idx) =>
                        cit.url ? (
                          <a
                            key={`${msg.id}-cit-${idx}`}
                            href={cit.url}
                            onClick={(e) => {
                              e.preventDefault();
                              navigateSpaPath(cit.url, () => setChatOpen(false));
                            }}
                            style={{
                              fontSize: '11px',
                              fontWeight: 600,
                              color: '#004238',
                              background: '#EFECE6',
                              padding: '3px 8px',
                              borderRadius: '999px',
                              textDecoration: 'none',
                              maxWidth: '100%',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={cit.title}
                          >
                            🔗 {cit.title}
                          </a>
                        ) : null
                      )}
                    </div>
                  )}
                </div>
              ))}
              {isSendingChat && (
                <div className="chat-message-bubble assistant">Đang tra cứu dữ liệu làng nghề...</div>
              )}

              <div className="chat-quick-suggestions">
                <button
                  type="button"
                  className="chat-suggestion-chip"
                  disabled={isSendingChat}
                  onClick={() => handleSendMessage('Gợi ý làng nghề gần Hà Nội?')}
                >
                  📍 Làng nghề gần Hà Nội?
                </button>
                <button
                  type="button"
                  className="chat-suggestion-chip"
                  disabled={isSendingChat}
                  onClick={() => handleSendMessage('Gốm Bát Tràng có gì đặc biệt?')}
                >
                  🏺 Gốm Bát Tràng có gì đặc biệt?
                </button>
                <button
                  type="button"
                  className="chat-suggestion-chip"
                  disabled={isSendingChat}
                  onClick={() => handleSendMessage('Gợi ý workshop trải nghiệm cuối tuần?')}
                >
                  📅 Gợi ý workshop cuối tuần?
                </button>
              </div>
            </div>

            <div className="chat-popover-footer">
              <input
                type="text"
                placeholder="Nhập câu hỏi về di sản, làng nghề..."
                value={inputMsg}
                disabled={isSendingChat}
                onChange={(e) => setInputMsg(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSendMessage();
                }}
                className="chat-input-field"
              />
              <button
                type="button"
                className="chat-send-btn"
                disabled={isSendingChat}
                onClick={() => handleSendMessage()}
                title="Gửi tin nhắn"
                aria-label="Gửi tin nhắn"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default FloatingActionBubbles;
