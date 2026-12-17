"""
Sync approved LocalCraft CraftVillages and CraftStories into KnowledgeSource & KnowledgeChunk
for the independent RAG + Groq AI Chatbot.

Usage:
    python manage.py sync_chatbot_knowledge
"""

from django.core.management.base import BaseCommand
from apps.chatbot.rag_service import sync_knowledge_base


class Command(BaseCommand):
    help = 'Sync approved villages and craft stories into RAG KnowledgeSource & KnowledgeChunk tables.'

    def handle(self, *args, **options):
        stats = sync_knowledge_base()
        self.stdout.write(
            self.style.SUCCESS(
                f"Synced RAG Knowledge Base: {stats['sources_synced']} sources, "
                f"{stats['chunks_upserted']} chunks upserted."
            )
        )
