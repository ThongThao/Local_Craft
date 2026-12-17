from rest_framework import generics, permissions, status
from apps.common.responses import api_success, api_error
from .groq_client import generate_rag_answer
from .models import ChatMessage, ChatSession
from .rag_service import retrieve_rag_context
from .serializers import ChatSessionSerializer, ChatbotQuerySerializer
from .tools import classify_chatbot_intent, execute_chatbot_tools


class ChatbotQueryView(generics.GenericAPIView):
    """
    POST /api/v1/chatbot/query/
    Independent RAG + Groq LLM Craft Assistant.
    Retrieves grounded context via Hybrid Semantic + TF-IDF retrieval over APPROVED LocalCraft
    knowledge/catalog data, then generates a Vietnamese answer via Groq Chat Completions API
    (with graceful grounded extractive fallback if GROQ_API_KEY is unset or unavailable).
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = ChatbotQuerySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user_message = serializer.validated_data['message'].strip()
        session_id = serializer.validated_data.get('session_id')

        # 1. Get or create chat session with strict ownership verification (prevent IDOR)
        chat_session = None
        user = request.user if request.user.is_authenticated else None
        anon_key = None
        if user is None:
            if not request.session.session_key:
                request.session.create()
            anon_key = request.session.session_key

        if session_id:
            chat_session = ChatSession.objects.filter(pk=session_id).first()
            if chat_session:
                if chat_session.user_id is not None:
                    if not user or chat_session.user_id != user.user_id:
                        return api_error(
                            message="Bạn không có quyền truy cập phiên hội thoại này.",
                            status_code=status.HTTP_403_FORBIDDEN,
                        )
                elif user is not None:
                    # Do not allow an authenticated user to claim an unowned anonymous session ID
                    chat_session = None
                elif chat_session.session_key and chat_session.session_key != anon_key:
                    # Do not allow an anonymous caller to hijack another visitor's session
                    chat_session = None

        if not chat_session:
            title = user_message[:40] + ('...' if len(user_message) > 40 else '')
            chat_session = ChatSession.objects.create(
                user=user,
                session_key=anon_key if user is None else None,
                session_title=title,
                status=ChatSession.SessionStatus.ACTIVE,
            )

        # 2. Load recent conversation history BEFORE appending current user message
        recent_rows = list(
            ChatMessage.objects.filter(chat_session=chat_session)
            .order_by('-created_at')[:6]
        )
        recent_rows.reverse()
        conversation_history = [
            {
                'role': 'user' if row.sender_type == ChatMessage.SenderType.USER else 'assistant',
                'content': row.message_content,
            }
            for row in recent_rows
            if row.sender_type in (ChatMessage.SenderType.USER, ChatMessage.SenderType.ASSISTANT)
        ]

        # Record user message
        ChatMessage.objects.create(
            chat_session=chat_session,
            sender_type=ChatMessage.SenderType.USER,
            message_content=user_message,
        )

        # 3. Hybrid Intent Classification + Backend Read-Only Tools + RAG Retrieval
        retrieval_query = user_message
        if len(user_message.split()) <= 5:
            prev_user_turns = [h['content'] for h in conversation_history if h['role'] == 'user']
            if prev_user_turns:
                retrieval_query = f'{prev_user_turns[-1]} {user_message}'

        intent_info = classify_chatbot_intent(user_message)
        tool_docs, tools_used = execute_chatbot_tools(intent_info, auth_user=user)

        if intent_info.intent == 'TRANSACTIONAL' and tool_docs:
            # Ground transactional answers strictly in verified backend tool data + relevant policy
            policy_docs, rag_meta = retrieve_rag_context(retrieval_query, top_k=2)
            retrieved_docs = tool_docs + [d for d in policy_docs if d.source_type == 'SUPPORT'][:2]
        elif intent_info.intent == 'RECOMMENDATION' and tool_docs:
            rag_docs, rag_meta = retrieve_rag_context(retrieval_query, top_k=4)
            retrieved_docs = tool_docs + [d for d in rag_docs if d.url not in {t.url for t in tool_docs}][:3]
        else:
            retrieved_docs, rag_meta = retrieve_rag_context(retrieval_query)

        rag_meta['intent'] = intent_info.intent
        rag_meta['tools_used'] = tools_used

        # 4. Generate grounded Vietnamese answer via Groq LLM (with graceful fallback)
        answer = generate_rag_answer(
            user_message,
            retrieved_docs,
            conversation_history=conversation_history,
        )

        # Keep citations strictly aligned with the answer & hide citations on out-of-scope refusals
        mentioned_docs = [doc for doc in retrieved_docs if doc.url and doc.url in answer.text]
        lower_reply = answer.text.lower()
        is_out_of_scope = any(
            marker in lower_reply
            for marker in (
                'ngoài phạm vi',
                'không liên quan đến localcraft',
                'không có thông tin',
                'tra cứu thêm tại',
                'tra cứu trên các trang',
                'nguồn thông tin khác',
            )
        )
        if is_out_of_scope and not mentioned_docs:
            citation_pool = []
        elif mentioned_docs:
            citation_pool = mentioned_docs
        else:
            citation_pool = retrieved_docs[:3]

        citations = []
        seen_cit_urls: set[str] = set()
        for doc in citation_pool:
            if doc.url and doc.url in seen_cit_urls:
                continue
            if doc.url:
                seen_cit_urls.add(doc.url)
            citations.append(doc.to_citation())
        sources_used = [c['title'] for c in citations]

        # 5. Save assistant message with full RAG + LLM audit metadata
        ChatMessage.objects.create(
            chat_session=chat_session,
            sender_type=ChatMessage.SenderType.ASSISTANT,
            message_content=answer.text,
            metadata={
                'sources': sources_used,
                'citations': citations,
                'provider': answer.provider,
                'model': answer.model,
                'rag': rag_meta,
            },
        )
        chat_session.save(update_fields=['updated_at'])

        return api_success(
            data={
                'session_id': chat_session.chat_session_id,
                'message': answer.text,
                'sources': sources_used,
                'citations': citations,
                'intent': intent_info.intent,
                'tools_used': tools_used,
                'provider': answer.provider,
                'model': answer.model,
            },
            message="Phản hồi trợ lý AI thành công",
        )


class ChatSessionListView(generics.ListAPIView):
    """
    GET /api/v1/chatbot/sessions/
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ChatSessionSerializer

    def get_queryset(self):
        return (
            ChatSession.objects.filter(user=self.request.user)
            .prefetch_related('messages')
            .order_by('-updated_at')
        )

    def list(self, request, *args, **kwargs):
        serializer = self.get_serializer(self.get_queryset(), many=True)
        return api_success(data=serializer.data, message="Lấy lịch sử hội thoại thành công")


class ChatSessionDetailView(generics.GenericAPIView):
    """
    GET / DELETE /api/v1/chatbot/sessions/<int:session_id>/
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, session_id: int):
        session = (
            ChatSession.objects.filter(pk=session_id, user=request.user)
            .prefetch_related('messages')
            .first()
        )
        if not session:
            return api_error(message="Không tìm thấy phiên hội thoại.", status_code=status.HTTP_404_NOT_FOUND)
        return api_success(data=ChatSessionSerializer(session).data, message="Lấy chi tiết hội thoại thành công")

    def delete(self, request, session_id: int):
        session = ChatSession.objects.filter(pk=session_id, user=request.user).first()
        if not session:
            return api_error(message="Không tìm thấy phiên hội thoại.", status_code=status.HTTP_404_NOT_FOUND)
        session.delete()
        return api_success(data=None, message="Đã xóa phiên hội thoại.")
