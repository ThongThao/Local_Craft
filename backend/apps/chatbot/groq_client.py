"""
Groq LLM Client for LocalCraft Independent RAG AI Chatbot.

Calls Groq's OpenAI-compatible Chat Completions API (`https://api.groq.com/openai/v1/chat/completions`)
grounded strictly in retrieved LocalCraft RAG documents.
Gracefully falls back to grounded extractive RAG synthesis when GROQ_API_KEY is missing or unreachable.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from typing import Any

import requests
from django.conf import settings

from .rag_service import RetrievedDoc

logger = logging.getLogger(__name__)

GROQ_FALLBACK_MODELS = (
    'openai/gpt-oss-20b',
    'openai/gpt-oss-120b',
    'qwen/qwen3.8-27b',
)


SYSTEM_PROMPT_VI = """Bạn là Trợ lý Di sản & Hỗ trợ LocalCraft — người bạn đồng hành thân thiện, am hiểu và luôn cung cấp thông tin chính xác, đầy đủ về làng nghề truyền thống Việt Nam, sản phẩm thủ công mỹ nghệ, workshop trải nghiệm cũng như hướng dẫn sử dụng và chính sách hỗ trợ trên nền tảng LocalCraft.

QUY TẮC BẮT BUỘC:
1. CHÍNH XÁC & ĐẦY ĐỦ DỮ LIỆU:
   - CHỈ sử dụng dữ kiện có trong khối [TƯ LIỆU LOCALCRAFT]. Tuyệt đối không tự bịa hoặc gán nhầm thông tin giữa các mục.
   - Trả lời ĐỦ THÔNG TIN HỮU ÍCH, KHÔNG quá sơ sài hay cắt cụt:
     • Với Workshop: nêu rõ tên (kèm link), địa điểm/làng nghề, giá vé, thời lượng, lịch mở gần nhất & số chỗ còn trống, và 1 câu ngắn mô tả trải nghiệm.
     • Với Sản phẩm: nêu rõ tên (kèm link), làng nghề/nghệ nhân, giá bán, tình trạng còn hàng và điểm nổi bật từ mô tả.
     • Với Làng nghề: nêu rõ tên (kèm link), địa chỉ/tỉnh thành, nghề đặc trưng và nét giá trị văn hóa nổi bật. Khi người dùng hỏi các làng nghề theo khu vực (ví dụ gần Hà Nội), hãy liệt kê ĐẦY ĐỦ tất cả các làng nghề phù hợp có trong [TƯ LIỆU LOCALCRAFT] (tối đa 5 mục), không bỏ sót.
     • Với Hỗ trợ & Chính sách LocalCraft (tạo tài khoản, đăng nhập, OTP, quên mật khẩu, đặt workshop, mua hàng, thanh toán VNPay/COD, hủy đơn/hoàn tiền, quy định No-show, đánh giá, đăng ký đối tác làng nghề): hướng dẫn từng bước rõ ràng, chính xác theo đúng [TƯ LIỆU LOCALCRAFT] và gắn link trang tương ứng (ví dụ [trang Đăng ký](/register), [trang Hồ sơ](/profile), [trang Workshop](/workshops)).
2. CÂU HỎI NGOÀI PHẠM VI:
   - Nếu câu hỏi không liên quan đến làng nghề, sản phẩm thủ công, workshop hay hướng dẫn/chính sách sử dụng LocalCraft, hãy từ chối nhẹ nhàng, thân thiện và hướng dẫn bạn tra cứu tại nguồn phù hợp khác (như Google, trang tin tức hoặc cổng thông tin chuyên ngành). Không gắn link LocalCraft.
3. PHONG CÁCH TRÌNH BÀY:
   - Mở đầu bằng 1 câu chào tự nhiên, ấm áp (xưng "mình" và gọi "bạn").
   - Trình bày mạch lạc, thoáng mắt bằng gạch đầu dòng "• " kèm icon nhẹ (📍, 🎨, 🏺, 💰, 📅, ✅), độ dài vừa đủ chi tiết.
   - Gắn link trực tiếp ngay trên tên mục theo dạng [Tên mục](/duong-dan) — BẮT BUỘC dùng đường dẫn tương đối bắt đầu bằng dấu / đúng y hệt trường URL trong [TƯ LIỆU LOCALCRAFT], TUYỆT ĐỐI KHÔNG tự thêm https://localcraft.vn hay bất kỳ tên miền nào, không bọc dấu backtick, không lặp lại tên hai lần.
   - KHÔNG dùng bảng Markdown (|---|), KHÔNG dùng tiêu đề ###.
   - KHÔNG thêm câu hỏi gợi ý hay lời chào mời ở cuối câu trả lời."""


@dataclass
class GroqAnswer:
    text: str
    provider: str  # 'groq' | 'rag_fallback'
    model: str
    usage: dict[str, Any] = field(default_factory=dict)
    fallback_reason: str = ''


def _format_rag_context(docs: list[RetrievedDoc]) -> str:
    if not docs:
        return '[TƯ LIỆU LOCALCRAFT]\n(Không tìm thấy tư liệu khớp trực tiếp trong cơ sở dữ liệu LocalCraft.)'
    lines = ['[TƯ LIỆU LOCALCRAFT]']
    for idx, doc in enumerate(docs, start=1):
        url_line = f' | URL: {doc.url}' if doc.url else ''
        lines.append(f'[{idx}] ({doc.source_type}) {doc.title}{url_line}\n{doc.content}')
    return '\n\n'.join(lines)


def _build_grounded_fallback(user_message: str, docs: list[RetrievedDoc], reason: str) -> GroqAnswer:
    """Grounded extractive fallback when Groq API key is unset or temporarily unavailable."""
    if docs:
        lines = []
        for doc in docs[:3]:
            snippet = doc.content[:130].rstrip(' ,.;:') + ('...' if len(doc.content) > 130 else '')
            label = f'[{doc.title}]({doc.url})' if doc.url else doc.title
            lines.append(f'• {label}: {snippet}')
        text = '\n'.join(lines)
    else:
        text = (
            'Câu hỏi này hiện nằm ngoài phạm vi dữ liệu về làng nghề, sản phẩm thủ công và workshop của LocalCraft. '
            'Bạn vui lòng tra cứu thêm tại các nguồn thông tin chuyên ngành hoặc công cụ tìm kiếm như Google để có kết quả chính xác nhất.'
        )
    return GroqAnswer(
        text=text,
        provider='rag_fallback',
        model='rag-extractive-fallback',
        fallback_reason=reason,
    )


def generate_rag_answer(
    user_message: str,
    retrieved_docs: list[RetrievedDoc],
    *,
    conversation_history: list[dict[str, str]] | None = None,
) -> GroqAnswer:
    """
    Generate a grounded Vietnamese response via Groq Chat Completions API using retrieved RAG context
    and recent conversation turns.
    """
    api_key = getattr(settings, 'GROQ_API_KEY', '').strip()
    configured_model = getattr(settings, 'GROQ_MODEL', 'openai/gpt-oss-20b').strip()
    base_url = getattr(settings, 'GROQ_API_BASE_URL', 'https://api.groq.com/openai/v1').strip().rstrip('/')
    timeout = float(getattr(settings, 'GROQ_TIMEOUT_SECONDS', 25.0))

    if not api_key:
        return _build_grounded_fallback(user_message, retrieved_docs, reason='missing_groq_api_key')

    context_block = _format_rag_context(retrieved_docs)
    messages: list[dict[str, str]] = [
        {'role': 'system', 'content': f'{SYSTEM_PROMPT_VI}\n\n{context_block}'},
    ]

    # Append up to 6 recent turns for multi-turn coherence
    if conversation_history:
        for turn in conversation_history[-6:]:
            role = turn.get('role')
            content = (turn.get('content') or '').strip()
            if role in ('user', 'assistant') and content:
                messages.append({'role': role, 'content': content[:1000]})

    messages.append({'role': 'user', 'content': user_message})

    candidate_models: list[str] = []
    for m in (configured_model, *GROQ_FALLBACK_MODELS):
        if m and m not in candidate_models:
            candidate_models.append(m)

    last_reason = 'groq_unexpected_error'
    for model_name in candidate_models:
        payload = {
            'model': model_name,
            'messages': messages,
            'temperature': 0.15,
            'max_tokens': 950,
            'top_p': 0.9,
        }
        try:
            resp = requests.post(
                f'{base_url}/chat/completions',
                headers={
                    'Authorization': f'Bearer {api_key}',
                    'Content-Type': 'application/json',
                },
                json=payload,
                timeout=timeout,
            )
            if resp.status_code == 404:
                logger.warning('Groq model %s unavailable (HTTP 404), trying next fallback.', model_name)
                last_reason = 'groq_http_404'
                continue
            if resp.status_code != 200:
                logger.warning('Groq API returned HTTP %s: %s', resp.status_code, resp.text[:300])
                return _build_grounded_fallback(
                    user_message, retrieved_docs, reason=f'groq_http_{resp.status_code}'
                )

            data = resp.json()
            choices = data.get('choices') or []
            raw_content = ((choices[0].get('message') or {}).get('content') or '').strip() if choices else ''
            # Strip optional <think>...</think> reasoning blocks if returned by reasoning models
            content = re.sub(r'<think>.*?</think>', '', raw_content, flags=re.DOTALL).strip()
            # Sanitize any hallucinated domain prefix (e.g., https://localcraft.vn/villages/... -> /villages/...)
            content = re.sub(
                r'\[([^\]]+)\]\(\s*https?://[^/)]+(/[^)\s]+)\s*\)',
                r'[\1](\2)',
                content,
            )
            content = re.sub(r'\[([^\]]+)\]\(\s*(/[^)\s]+)\s*\)', r'[\1](\2)', content)
            if not content:
                return _build_grounded_fallback(user_message, retrieved_docs, reason='groq_empty_response')

            return GroqAnswer(
                text=content,
                provider='groq',
                model=data.get('model') or model_name,
                usage=data.get('usage') or {},
            )
        except requests.RequestException as exc:
            logger.warning('Groq API request failed: %s', exc)
            return _build_grounded_fallback(user_message, retrieved_docs, reason='groq_network_error')
        except Exception as exc:
            logger.warning('Unexpected Groq client error: %s', exc)
            return _build_grounded_fallback(user_message, retrieved_docs, reason='groq_unexpected_error')

    return _build_grounded_fallback(user_message, retrieved_docs, reason=last_reason)
