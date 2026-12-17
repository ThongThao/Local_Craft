from django.conf import settings
from django.db import models


class UserPreference(models.Model):
    """
    Table 23: user_preferences
    User personalization preferences for recommendation engine.
    """

    preference_id = models.BigAutoField(primary_key=True)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='preferences',
        db_column='user_id',
    )
    preferred_categories = models.JSONField(null=True, blank=True)
    preferred_activities = models.JSONField(null=True, blank=True)
    preferred_provinces = models.JSONField(null=True, blank=True)
    min_budget = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    max_budget = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    preferred_language = models.CharField(max_length=10, default='vi')
    allow_behavior_personalization = models.BooleanField(default=True)
    onboarding_completed = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_preferences'
        verbose_name = 'Sở thích người dùng'
        verbose_name_plural = 'Sở thích người dùng'

    def __str__(self):
        return f'Sở thích của {self.user.email}'


class UserInteraction(models.Model):
    """
    Table 24: user_interactions
    Activity log used for recommendation scoring and collaborative filtering.
    """

    class TargetType(models.TextChoices):
        PRODUCT = 'PRODUCT', 'Sản phẩm'
        WORKSHOP = 'WORKSHOP', 'Workshop'
        VILLAGE = 'VILLAGE', 'Làng nghề'
        STORY = 'STORY', 'Câu chuyện'

    class ActionType(models.TextChoices):
        VIEW = 'VIEW', 'Xem'
        SEARCH = 'SEARCH', 'Tìm kiếm'
        CLICK = 'CLICK', 'Nhấp'
        FAVORITE = 'FAVORITE', 'Yêu thích'
        ADD_TO_CART = 'ADD_TO_CART', 'Thêm vào giỏ'
        REVIEW = 'REVIEW', 'Đánh giá'
        BOOKING = 'BOOKING', 'Đặt chỗ'
        PURCHASE = 'PURCHASE', 'Mua hàng'

    interaction_id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='interactions',
        db_column='user_id',
    )
    target_type = models.CharField(max_length=20, choices=TargetType.choices)
    target_id = models.BigIntegerField()
    action_type = models.CharField(max_length=30, choices=ActionType.choices)
    metadata = models.JSONField(null=True, blank=True)
    session_key = models.CharField(max_length=100, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'user_interactions'
        verbose_name = 'Tương tác người dùng'
        verbose_name_plural = 'Tương tác người dùng'
        indexes = [
            models.Index(fields=['user', 'created_at'], name='idx_interact_user_time'),
            models.Index(fields=['user', 'action_type', 'created_at'], name='idx_interact_user_act_time'),
            models.Index(fields=['target_type', 'target_id'], name='idx_interact_target'),
        ]

    def __str__(self):
        user_repr = self.user.email if self.user else f'Anon ({self.session_key})'
        return f'{user_repr} -> {self.action_type} on {self.target_type}:{self.target_id}'


class Favorite(models.Model):
    """
    Table 29: favorites
    Saved bookmarks across products, workshops, craft villages, and stories.
    """

    class TargetType(models.TextChoices):
        PRODUCT = 'PRODUCT', 'Sản phẩm'
        WORKSHOP = 'WORKSHOP', 'Workshop'
        VILLAGE = 'VILLAGE', 'Làng nghề'
        STORY = 'STORY', 'Câu chuyện'

    favorite_id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='favorites',
        db_column='user_id',
    )
    target_type = models.CharField(max_length=20, choices=TargetType.choices)
    target_id = models.BigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'favorites'
        verbose_name = 'Yêu thích'
        verbose_name_plural = 'Yêu thích'
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'target_type', 'target_id'],
                name='uq_favorites_user_target',
            )
        ]

    def __str__(self):
        return f'{self.user.email} yêu thích {self.target_type}:{self.target_id}'


class RecommendationFeedback(models.Model):
    """
    Explicit user feedback on recommended items (Not Interested, Clicked, Helpful, Converted).
    """

    class FeedbackType(models.TextChoices):
        NOT_INTERESTED = 'NOT_INTERESTED', 'Không quan tâm'
        CLICKED = 'CLICKED', 'Đã nhấp xem'
        HELPFUL = 'HELPFUL', 'Hữu ích'
        CONVERTED = 'CONVERTED', 'Đã đặt / mua'

    feedback_id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='recommendation_feedbacks',
        db_column='user_id',
    )
    target_type = models.CharField(max_length=20, choices=UserInteraction.TargetType.choices)
    target_id = models.BigIntegerField()
    feedback_type = models.CharField(max_length=30, choices=FeedbackType.choices)
    reason = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'recommendation_feedbacks'
        verbose_name = 'Phản hồi đề xuất'
        verbose_name_plural = 'Phản hồi đề xuất'
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'target_type', 'target_id', 'feedback_type'],
                name='uq_rec_feedback_user_target_type',
            )
        ]
        indexes = [
            models.Index(fields=['user', 'feedback_type'], name='idx_rec_fb_user_type'),
        ]

    def __str__(self):
        return f'{self.user.email} -> {self.feedback_type} on {self.target_type}:{self.target_id}'


class RecommendationLog(models.Model):
    """
    Impression log for generated recommendations to support CTR, Precision@K, Recall@K evaluation.
    """

    log_id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='recommendation_logs',
        db_column='user_id',
    )
    section = models.CharField(max_length=40, default='personalized')
    target_type = models.CharField(max_length=20, choices=UserInteraction.TargetType.choices)
    target_id = models.BigIntegerField()
    position = models.PositiveSmallIntegerField(default=1)
    hybrid_score = models.FloatField(default=0.0)
    initial_score = models.FloatField(default=0.0)
    behavior_score = models.FloatField(default=0.0)
    alpha = models.FloatField(default=0.7)
    beta = models.FloatField(default=0.3)
    reason = models.CharField(max_length=255, blank=True, default='')
    algorithm_version = models.CharField(max_length=40, default='hybrid-v1')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'recommendation_logs'
        verbose_name = 'Lịch sử đề xuất AI'
        verbose_name_plural = 'Lịch sử đề xuất AI'
        indexes = [
            models.Index(fields=['user', 'created_at'], name='idx_reclog_user_time'),
            models.Index(fields=['section', 'created_at'], name='idx_reclog_section_time'),
        ]

    def __str__(self):
        who = self.user.email if self.user_id else 'Guest'
        return f'[{self.section}] {who} -> {self.target_type}:{self.target_id} ({self.hybrid_score:.3f})'
