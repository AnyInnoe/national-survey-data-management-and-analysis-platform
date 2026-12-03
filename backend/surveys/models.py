import uuid

from django.db import models
from django.conf import settings
from django.core.exceptions import ValidationError


class Survey(models.Model):
    class SurveyType(models.TextChoices):
        HOUSEHOLD = "household", "Household"
        ICT = "ict", "ICT"
        AGRICULTURE = "agriculture", "Agriculture"
        EDUCATION = "education", "Education"
        HEALTH = "health", "Health"
        OTHER = "other", "Other"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        ACTIVE = "active", "Active"
        COMPLETED = "completed", "Completed"
        ARCHIVED = "archived", "Archived"

    name = models.CharField(max_length=200)
    organization = models.ForeignKey(
        "accounts.Organization",
        on_delete=models.PROTECT,
        related_name="surveys",
    )
    survey_type = models.CharField(
        max_length=20,
        choices=SurveyType.choices,
        default=SurveyType.HOUSEHOLD,
    )
    description = models.TextField(blank=True)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.DRAFT,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def code(self):
        return f"SUR-{self.pk:07d}" if self.pk else ""

    def __str__(self):
        return self.name


class SurveyMembership(models.Model):
    class Role(models.TextChoices):
        MANAGER = "manager", "Survey manager"
        SUPERVISOR = "supervisor", "Supervisor"
        ANALYST = "analyst", "Data analyst"
        FIELD_OFFICER = "field_officer", "Field officer"

    survey = models.ForeignKey(
        Survey,
        on_delete=models.CASCADE,
        related_name="memberships",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="survey_memberships",
    )
    role = models.CharField(max_length=20, choices=Role.choices)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["survey__name", "user__username"]
        constraints = [
            models.UniqueConstraint(
                fields=["survey", "user"],
                name="unique_survey_membership",
            ),
        ]

    def clean(self):
        if self.survey_id and self.user_id and not self.user.organization_memberships.filter(
            organization_id=self.survey.organization_id,
            is_active=True,
        ).exists():
            raise ValidationError(
                {"user": "A survey member must be an active member of the survey's organization."}
            )

    def __str__(self):
        return f"{self.user.get_username()} · {self.survey.name} · {self.role}"


class Questionnaire(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"
        ARCHIVED = "archived", "Archived"

    survey = models.ForeignKey(
        Survey,
        on_delete=models.CASCADE,
        related_name="questionnaires",
    )
    previous_version = models.OneToOneField(
        "self",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="next_version",
    )
    version_number = models.PositiveIntegerField(default=1)
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.DRAFT,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.title


class QuestionnaireSection(models.Model):
    questionnaire = models.ForeignKey(
        Questionnaire,
        on_delete=models.CASCADE,
        related_name="sections",
    )
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]

    def __str__(self):
        return self.title


class Question(models.Model):
    class QuestionType(models.TextChoices):
        SHORT_TEXT = "short_text", "Short text"
        LONG_TEXT = "long_text", "Long text"
        NUMBER = "number", "Number"
        SINGLE_CHOICE = "single_choice", "Single choice"
        MULTIPLE_CHOICE = "multiple_choice", "Multiple choice"
        DATE = "date", "Date"
        YES_NO = "yes_no", "Yes / No"
        DROPDOWN = "dropdown", "Dropdown"

    class DisplayOperator(models.TextChoices):
        EQUALS = "equals", "Equals"
        NOT_EQUALS = "not_equals", "Does not equal"
        CONTAINS = "contains", "Contains"
        IS_EMPTY = "is_empty", "Is unanswered"
        IS_NOT_EMPTY = "is_not_empty", "Has an answer"

    section = models.ForeignKey(
        QuestionnaireSection,
        on_delete=models.CASCADE,
        related_name="questions",
    )
    question_key = models.UUIDField(default=uuid.uuid4, editable=False)
    label = models.CharField(max_length=500)
    question_type = models.CharField(
        max_length=20,
        choices=QuestionType.choices,
    )
    required = models.BooleanField(default=False)
    min_value = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        null=True,
        blank=True,
    )
    max_value = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        null=True,
        blank=True,
    )
    min_length = models.PositiveIntegerField(null=True, blank=True)
    max_length = models.PositiveIntegerField(null=True, blank=True)
    min_selections = models.PositiveIntegerField(null=True, blank=True)
    max_selections = models.PositiveIntegerField(null=True, blank=True)
    display_source_key = models.UUIDField(null=True, blank=True)
    display_operator = models.CharField(
        max_length=20,
        choices=DisplayOperator.choices,
        blank=True,
        default="",
    )
    display_value = models.JSONField(null=True, blank=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]

    def __str__(self):
        return self.label


class QuestionOption(models.Model):
    question = models.ForeignKey(
        Question,
        on_delete=models.CASCADE,
        related_name="options",
    )
    label = models.CharField(max_length=200)
    value = models.CharField(max_length=200)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]

    def __str__(self):
        return self.label