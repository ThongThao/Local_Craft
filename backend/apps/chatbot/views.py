from django.db.models import Q
from rest_framework import generics, permissions, status
from apps.common.responses import api_success, api_error
from apps.villages.models import CraftVillage
from apps.workshops.models import Workshop
from apps.products.models import Product
from .models import ChatSession, ChatMessage, KnowledgeSource, KnowledgeChunk
from .serializers import ChatSessionSerializer, ChatMessageSerializer, ChatbotQuerySerializer


class ChatbotQueryView(generics.GenericAPIView):
    """
    POST /api/v1/chatbot/query/
    RAG-grounded craft assistant answering questions on craft villages, workshops, and products.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = ChatbotQuerySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user_message = serializer.validated_data['message'].strip()
        session_id = serializer.validated_data.get('session_id')

        # Get or create chat session with strict ownership verification (prevent IDOR)
        chat_session = None
        user = request.user if request.user.is_authenticated else None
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
                    # Do not allow an authenticated user to claim an unowned anonymous session ID by guessing
                    chat_session = None

        if not chat_session:
            title = user_message[:40] + ('...' if len(user_message) > 40 else '')
            chat_session = ChatSession.objects.create(
                user=user,
                session_title=title,
                status=ChatSession.SessionStatus.ACTIVE
            )

        # Record user message
        ChatMessage.objects.create(
            chat_session=chat_session,
            sender_type=ChatMessage.SenderType.USER,
            message_content=user_message,
        )

        # Retrieval-Augmented Grounding: search KnowledgeChunk + live catalog tables
        keywords = [k.lower().strip('?,!.') for k in user_message.split() if len(k.strip('?,!.')) >= 2]
        relevant_chunks = []
        for kw in keywords[:8]:
            chunks = KnowledgeChunk.objects.filter(
                chunk_content__icontains=kw,
                knowledge_source__status=KnowledgeSource.KnowledgeStatus.APPROVED
            ).select_related('knowledge_source')[:2]
            for c in chunks:
                if c not in relevant_chunks:
                    relevant_chunks.append(c)

        village_q = Q()
        workshop_q = Q()
        product_q = Q()
        for kw in keywords[:6]:
            village_q |= Q(village_name__icontains=kw) | Q(province__icontains=kw) | Q(description__icontains=kw)
            workshop_q |= Q(workshop_name__icontains=kw) | Q(description__icontains=kw) | Q(village__village_name__icontains=kw)
            product_q |= Q(product_name__icontains=kw) | Q(description__icontains=kw) | Q(category__category_name__icontains=kw)

        matched_villages = list(
            CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE)
            .filter(village_q)[:3]
        ) if keywords else []
        matched_workshops = list(
            Workshop.objects.filter(status=Workshop.WorkshopStatus.APPROVED)
            .select_related('village')
            .filter(workshop_q)[:3]
        ) if keywords else []
        matched_products = list(
            Product.objects.filter(status=Product.ProductStatus.APPROVED)
            .select_related('village')
            .filter(product_q)[:3]
        ) if keywords else []

        # Generate response grounded in retrieved DB records
        sources_used = []
        if relevant_chunks:
            sources_used = [c.knowledge_source.source_title for c in relevant_chunks[:2]]
            reply_lines = [
                "Dựa trên tư liệu văn hóa làng nghề của LocalCraft:",
                "",
                relevant_chunks[0].chunk_content,
            ]
            if matched_workshops:
                ws_list = ", ".join(
                    f"{w.workshop_name} ({w.village.village_name}, {int(w.price_per_person):,}đ/khách)"
                    for w in matched_workshops[:2]
                )
                reply_lines.append("")
                reply_lines.append(f"Workshop liên quan đang mở: {ws_list}.")
            reply_lines.append("")
            reply_lines.append("Bạn có muốn khám phá thêm sản phẩm hoặc đặt workshop trải nghiệm tại làng nghề này không?")
            bot_reply = "\n".join(reply_lines)
        elif matched_villages or matched_workshops or matched_products:
            reply_lines = [f"Mình tìm thấy các gợi ý phù hợp với \"{user_message}\" trên LocalCraft:"]
            if matched_villages:
                sources_used.extend([v.village_name for v in matched_villages])
                v_items = "\n".join(
                    f"• Làng nghề {v.village_name} ({v.province}): {(v.description or '')[:110]}..."
                    for v in matched_villages
                )
                reply_lines.append(f"\n🏛️ Làng nghề nổi bật:\n{v_items}")
            if matched_workshops:
                sources_used.extend([w.workshop_name for w in matched_workshops])
                w_items = "\n".join(
                    f"• {w.workshop_name} tại {w.village.village_name} — {int(w.price_per_person):,}đ/khách ({w.duration_minutes} phút)"
                    for w in matched_workshops
                )
                reply_lines.append(f"\n🎨 Workshop trải nghiệm:\n{w_items}")
            if matched_products:
                sources_used.extend([p.product_name for p in matched_products])
                p_items = "\n".join(
                    f"• {p.product_name} ({p.village.village_name}) — giá từ {int(p.base_price):,}đ"
                    for p in matched_products
                )
                reply_lines.append(f"\n🏺 Sản phẩm thủ công:\n{p_items}")
            reply_lines.append("\nBạn có thể vào mục Khám phá, Làng nghề hoặc Workshop trên thanh menu để xem chi tiết và đặt trải nghiệm nhé!")
            bot_reply = "\n".join(reply_lines)
        else:
            active_villages = list(
                CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE).order_by('village_id')[:4]
            )
            featured_workshops = list(
                Workshop.objects.filter(status=Workshop.WorkshopStatus.APPROVED).select_related('village')[:2]
            )
            village_names = ", ".join(f"{v.village_name} ({v.province})" for v in active_villages) or "các làng nghề truyền thống Việt Nam"
            ws_hint = ""
            if featured_workshops:
                ws_hint = " Một số workshop đang mở: " + "; ".join(
                    f"{w.workshop_name} ({int(w.price_per_person):,}đ)" for w in featured_workshops
                ) + "."
            bot_reply = (
                f"Chào bạn, mình là trợ lý di sản LocalCraft. Mình chưa tìm thấy tư liệu khớp trực tiếp với \"{user_message}\". "
                f"Hiện tại LocalCraft đang kết nối các làng nghề tiêu biểu như: {village_names}.{ws_hint} "
                f"Bạn có thể hỏi cụ thể về tên làng nghề, sản phẩm thủ công (gốm, lụa, hương, mây tre...) hoặc lịch workshop nhé!"
            )

        # Save assistant message
        ChatMessage.objects.create(
            chat_session=chat_session,
            sender_type=ChatMessage.SenderType.ASSISTANT,
            message_content=bot_reply,
            metadata={'sources': sources_used} if sources_used else None,
        )
        chat_session.save(update_fields=['updated_at'])

        return api_success(
            data={
                'session_id': chat_session.chat_session_id,
                'message': bot_reply,
                'sources': sources_used,
            },
            message="Phản hồi trợ lý AI thành công"
        )


class ChatSessionListView(generics.ListAPIView):
    """
    GET /api/v1/chatbot/sessions/
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ChatSessionSerializer

    def get_queryset(self):
        return ChatSession.objects.filter(user=self.request.user).order_by('-updated_at')

    def list(self, request, *args, **kwargs):
        serializer = self.get_serializer(self.get_queryset(), many=True)
        return api_success(data=serializer.data, message="Lấy lịch sử hội thoại thành công")
