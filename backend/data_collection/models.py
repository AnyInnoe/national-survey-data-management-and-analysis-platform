from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.conf import settings
from django.db import models
from django.utils import timezone

from surveys.models import Question, Questionnaire, Survey


class GeographyArea(models.Model):
    class Level(models.TextChoices):
        REGION = "region", "Region"
        DISTRICT = "district", "District"
        PARISH = "parish", "Parish"
        ENUMERATION_AREA = "enumeration_area", "Enumeration area"

    LEVEL_ORDER = [Level.REGION, Level.DISTRICT, Level.PARISH, Level.ENUMERATION_AREA]

    survey = models.ForeignKey(
        Survey,
        on_delete=models.CASCADE,
        related_name="geography_areas",
    )
    parent = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="children",
    )
    level = models.CharField(max_length=30, choices=Level.choices)
    code = models.CharField(max_length=50)
    name = models.CharField(max_length=200)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["level", "name", "code"]
        constraints = [
            models.UniqueConstraint(
                fields=["survey", "level", "code"],
                name="unique_geography_code_per_survey_level",
            ),
        ]

    def clean(self):
        errors = {}
        level_index = self.LEVEL_ORDER.index(self.level) if self.level in self.LEVEL_ORDER else -1
        if self.parent_id:
            if self.parent.survey_id != self.survey_id:
                errors["parent"] = "The parent area must belong to the same survey."
            parent_level_index = self.LEVEL_ORDER.index(self.parent.level)
            if level_index != parent_level_index + 1:
                errors["level"] = "Choose the level immediately below the parent area."
        elif self.level != self.Level.REGION:
            errors["parent"] = "A non-region area must have a parent area."
        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return f"{self.name} ({self.get_level_display()})"


class SamplingUnit(models.Model):
    class Status(models.TextChoices):
        PLANNED = "planned", "Planned"
        ACTIVE = "active", "Active"
        COMPLETED = "completed", "Completed"

    survey = models.ForeignKey(
        Survey,
        on_delete=models.CASCADE,
        related_name="sampling_units",
    )
    geography_area = models.ForeignKey(
        GeographyArea,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="sampling_units",
    )
    code = models.CharField(max_length=50)
    region = models.CharField(max_length=50)
    district = models.CharField(max_length=100)
    parish = models.CharField(max_length=100)
    village_ea = models.CharField(max_length=150)
    target_households = models.PositiveIntegerField(default=0)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PLANNED,
    )
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["region", "district", "parish", "village_ea", "code"]
        constraints = [
            models.UniqueConstraint(
                fields=["survey", "code"],
                name="unique_sampling_unit_code_per_survey",
            ),
        ]

    def clean(self):
        if self.geography_area_id:
            if self.geography_area.survey_id != self.survey_id:
                raise ValidationError({
                    "geography_area": "The enumeration area must belong to the same survey."
                })
            if self.geography_area.level != GeographyArea.Level.ENUMERATION_AREA:
                raise ValidationError({
                    "geography_area": "Select an enumeration-area geography record."
                })

    def __str__(self):
        return f"{self.code} · {self.village_ea}"


class FieldTeam(models.Model):
    survey = models.ForeignKey(
        Survey,
        on_delete=models.CASCADE,
        related_name="field_teams",
    )
    name = models.CharField(max_length=100)
    supervisor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="supervised_field_teams",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["survey__name", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["survey", "name"],
                name="unique_field_team_name_per_survey",
            ),
        ]

    def clean(self):
        from surveys.models import SurveyMembership

        if self.survey_id and self.supervisor_id and not SurveyMembership.objects.filter(
            survey_id=self.survey_id,
            user_id=self.supervisor_id,
            is_active=True,
            role__in=(SurveyMembership.Role.MANAGER, SurveyMembership.Role.SUPERVISOR),
        ).exists():
            raise ValidationError({
                "supervisor": "A team supervisor must be a survey manager or supervisor."
            })

    def __str__(self):
        return f"{self.name} · {self.survey.name}"


class FieldAssignment(models.Model):
    survey = models.ForeignKey(
        Survey,
        on_delete=models.CASCADE,
        related_name="field_assignments",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="field_assignments",
    )
    geography_area = models.ForeignKey(
        GeographyArea,
        on_delete=models.PROTECT,
        related_name="field_assignments",
    )
    team = models.ForeignKey(
        FieldTeam,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assignments",
    )
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_field_assignments",
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["survey__name", "geography_area__name", "user__username"]
        constraints = [
            models.UniqueConstraint(
                fields=["survey", "user", "geography_area"],
                name="unique_field_assignment_per_area",
            ),
        ]

    def clean(self):
        from surveys.models import SurveyMembership

        errors = {}
        if (
            self.survey_id
            and self.geography_area_id
            and self.geography_area.survey_id != self.survey_id
        ):
            errors["geography_area"] = "The assigned area must belong to the same survey."
        if (
            self.geography_area_id
            and self.geography_area.level != GeographyArea.Level.ENUMERATION_AREA
        ):
            errors["geography_area"] = "Assign field officers to an enumeration area."
        if (
            self.survey_id
            and self.team_id
            and self.team.survey_id != self.survey_id
        ):
            errors["team"] = "The team must belong to the same survey."
        if self.survey_id and self.user_id and not SurveyMembership.objects.filter(
            survey_id=self.survey_id,
            user_id=self.user_id,
            is_active=True,
            role=SurveyMembership.Role.FIELD_OFFICER,
        ).exists():
            errors["user"] = "Assign an active survey field officer."
        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return f"{self.user.get_username()} · {self.geography_area.name}"


class Household(models.Model):
    survey = models.ForeignKey(
        Survey,
        on_delete=models.CASCADE,
        related_name="households",
    )
    sampling_unit = models.ForeignKey(
        SamplingUnit,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="households",
    )
    household_id = models.CharField(max_length=20, unique=True, blank=True, editable=False)
    district = models.CharField(max_length=100)
    parish = models.CharField(max_length=100)
    village_ea = models.CharField(max_length=150)
    region = models.CharField(max_length=50)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def clean(self):
        if (
            self.sampling_unit_id
            and self.survey_id
            and self.sampling_unit.survey_id != self.survey_id
        ):
            raise ValidationError(
                {"sampling_unit": "The sampling unit must belong to the household's survey."}
            )

    def save(self, *args, **kwargs):
        creating_code = not self.household_id
        super().save(*args, **kwargs)
        if creating_code:
            self.household_id = f"HH-{self.pk:07d}"
            super().save(update_fields=["household_id", "updated_at"])

    def __str__(self):
        return self.household_id or f"Household {self.pk}"


class Respondent(models.Model):
    class Sex(models.TextChoices):
        FEMALE = "female", "Female"
        MALE = "male", "Male"
        OTHER = "other", "Other"
        NOT_REPORTED = "not_reported", "Not reported"

    household = models.ForeignKey(
        Household,
        on_delete=models.CASCADE,
        related_name="respondents",
    )
    person_id = models.CharField(max_length=20, unique=True, blank=True, editable=False)
    name = models.CharField(max_length=200)
    sex = models.CharField(max_length=20, choices=Sex.choices, default=Sex.NOT_REPORTED)
    age = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(0), MaxValueValidator(120)],
    )
    relationship = models.CharField(max_length=100, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "id"]

    def save(self, *args, **kwargs):
        creating_code = not self.person_id
        super().save(*args, **kwargs)
        if creating_code:
            self.person_id = f"P-{self.pk:07d}"
            super().save(update_fields=["person_id", "updated_at"])

    def __str__(self):
        return f"{self.person_id or 'Respondent'} · {self.name}"


class Interview(models.Model):
    class Status(models.TextChoices):
        NOT_STARTED = "not_started", "Not started"
        IN_PROGRESS = "in_progress", "In progress"
        COMPLETED = "completed", "Completed"

    class ReviewStatus(models.TextChoices):
        NOT_SUBMITTED = "not_submitted", "Not submitted"
        PENDING = "pending", "Pending review"
        APPROVED = "approved", "Approved"
        NEEDS_REVISION = "needs_revision", "Needs revision"

    survey = models.ForeignKey(
        Survey,
        on_delete=models.CASCADE,
        related_name="interviews",
    )
    questionnaire = models.ForeignKey(
        Questionnaire,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="interviews",
    )
    household = models.ForeignKey(
        Household,
        on_delete=models.CASCADE,
        related_name="interviews",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.IN_PROGRESS,
    )
    review_status = models.CharField(
        max_length=20,
        choices=ReviewStatus.choices,
        default=ReviewStatus.NOT_SUBMITTED,
    )
    review_note = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reviewed_interviews",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(default=timezone.now)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-started_at"]

    def __str__(self):
        return f"Interview {self.pk} · {self.household.household_id}"


class InterviewReview(models.Model):
    class Decision(models.TextChoices):
        APPROVED = "approved", "Approved"
        NEEDS_REVISION = "needs_revision", "Needs revision"

    interview = models.ForeignKey(
        Interview,
        on_delete=models.CASCADE,
        related_name="reviews",
    )
    reviewer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="interview_review_events",
    )
    decision = models.CharField(max_length=20, choices=Decision.choices)
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-pk"]

    def __str__(self):
        return f"Interview {self.interview_id} · {self.get_decision_display()}"


class InterviewResponse(models.Model):
    interview = models.ForeignKey(
        Interview,
        on_delete=models.CASCADE,
        related_name="responses",
    )
    question = models.ForeignKey(
        Question,
        on_delete=models.PROTECT,
        related_name="interview_responses",
    )
    answer = models.JSONField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["question__section__order", "question__order", "question_id"]
        constraints = [
            models.UniqueConstraint(fields=["interview", "question"], name="unique_interview_question_response"),
        ]

    def __str__(self):
        return f"{self.interview_id} · {self.question_id}"


class CleaningAction(models.Model):
    class Status(models.TextChoices):
        REVIEWED = "reviewed", "Reviewed"
        DISMISSED = "dismissed", "Dismissed"

    issue_key = models.CharField(max_length=250, unique=True)
    record_id = models.CharField(max_length=100)
    field = models.CharField(max_length=100)
    issue = models.TextField()
    severity = models.CharField(max_length=20)
    module = models.CharField(max_length=50)
    status = models.CharField(max_length=20, choices=Status.choices)
    note = models.TextField(blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="cleaning_actions",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        return f"{self.status}: {self.record_id} · {self.field}"
