from django.urls import path
from .views import ChatbotQueryView, ChatSessionDetailView, ChatSessionListView

urlpatterns = [
    path('query/', ChatbotQueryView.as_view(), name='chatbot-query'),
    path('sessions/', ChatSessionListView.as_view(), name='chatbot-sessions'),
    path('sessions/<int:session_id>/', ChatSessionDetailView.as_view(), name='chatbot-session-detail'),
]
