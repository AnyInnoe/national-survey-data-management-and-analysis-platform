from django.db.models import Q
from django.db import transaction
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet

from accounts.access import accessible_surveys
from accounts.permissions import SurveyMembershipPermission, SurveyScopedPermission
from .models import (
    Question,
    Questionnaire,
    QuestionnaireSection,
    QuestionOption,
    Survey,
    SurveyMembership,
)
from .serializers import (
    QuestionOptionSerializer,
    QuestionnaireSerializer,
    QuestionnaireSectionSerializer,
    QuestionSerializer,
    SurveyMembershipSerializer,
    SurveySerializer,
)


class SurveyViewSet(ModelViewSet):
    queryset = Survey.objects.select_related("organization")
    serializer_class = SurveySerializer
    permission_classes = [SurveyScopedPermission]

    def get_queryset(self):
        return accessible_surveys(self.request.user).select_related("organization")


class SurveyMembershipViewSet(ModelViewSet):
    serializer_class = SurveyMembershipSerializer
    permission_classes = [SurveyMembershipPermission]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        queryset = SurveyMembership.objects.select_related("survey", "user")
        if self.request.user.is_staff or self.request.user.is_superuser:
            return queryset

        manageable_surveys = Survey.objects.filter(
            Q(
                memberships__user=self.request.user,
                memberships__is_active=True,
                memberships__role__in=("manager", "supervisor"),
            )
            | Q(
                organization__memberships__user=self.request.user,
                organization__memberships__is_active=True,
                organization__memberships__role__in=("owner", "admin"),
            )
        ).distinct()
        return queryset.filter(
            Q(user=self.request.user) | Q(survey__in=manageable_surveys)
        ).distinct()


class QuestionnaireViewSet(ModelViewSet):
    queryset = Questionnaire.objects.select_related("survey").prefetch_related(
        "sections__questions__options"
    )
    serializer_class = QuestionnaireSerializer
    permission_classes = [SurveyScopedPermission]

    def get_queryset(self):
        return super().get_queryset().filter(survey__in=accessible_surveys(self.request.user))

    @action(detail=True, methods=["post"], url_path="create-version")
    @transaction.atomic
    def create_version(self, request, pk=None):
        source = self.get_object()
        source = Questionnaire.objects.select_for_update().get(pk=source.pk)
        if source.status not in (
            Questionnaire.Status.PUBLISHED,
            Questionnaire.Status.ARCHIVED,
        ):
            raise ValidationError({
                "detail": "Only a published or archived questionnaire can be used as the source for a new version."
            })
        if Questionnaire.objects.filter(previous_version=source).exists():
            raise ValidationError({
                "detail": "A newer version already exists for this questionnaire."
            })

        payload = request.data.copy()
        requested_survey = payload.get("survey")
        if "survey" in payload and str(requested_survey) != str(source.survey_id):
            raise ValidationError({
                "survey": "A questionnaire version must belong to the source questionnaire's survey."
            })
        requested_status = payload.get("status", Questionnaire.Status.DRAFT)
        if requested_status not in (
            Questionnaire.Status.DRAFT,
            Questionnaire.Status.PUBLISHED,
        ):
            raise ValidationError({
                "status": "A new questionnaire version must be a draft or published."
            })
        payload.setdefault("title", source.title)
        payload.setdefault("description", source.description)
        if "sections" not in payload:
            payload["sections"] = self.get_serializer(source).data["sections"]
        payload["survey"] = source.survey_id
        payload["status"] = requested_status
        serializer = self.get_serializer(
            data=payload,
            context={
                **self.get_serializer_context(),
                "version_source": source,
            },
        )
        serializer.is_valid(raise_exception=True)
        questionnaire = serializer.save()
        return Response(
            self.get_serializer(questionnaire).data,
            status=status.HTTP_201_CREATED,
        )

    def perform_destroy(self, instance):
        if instance.status != Questionnaire.Status.DRAFT:
            raise ValidationError({
                "detail": "Published or archived questionnaires cannot be deleted."
            })
        if instance.interviews.exists():
            raise ValidationError({
                "detail": "A questionnaire with interviews cannot be deleted."
            })
        if Questionnaire.objects.filter(previous_version=instance).exists():
            raise ValidationError({
                "detail": "A questionnaire with a newer version cannot be deleted."
            })
        instance.delete()


class QuestionnaireSectionViewSet(ModelViewSet):
    queryset = QuestionnaireSection.objects.select_related("questionnaire")
    serializer_class = QuestionnaireSectionSerializer
    permission_classes = [SurveyScopedPermission]

    def get_queryset(self):
        return super().get_queryset().filter(
            questionnaire__survey__in=accessible_surveys(self.request.user)
        )

    def perform_destroy(self, instance):
        if instance.questionnaire.status != Questionnaire.Status.DRAFT or instance.questionnaire.interviews.exists():
            raise ValidationError({
                "detail": "Sections can only be deleted from draft questionnaires with no interviews."
            })
        instance.delete()


class QuestionViewSet(ModelViewSet):
    queryset = Question.objects.select_related("section").prefetch_related("options")
    serializer_class = QuestionSerializer
    permission_classes = [SurveyScopedPermission]

    def get_queryset(self):
        return super().get_queryset().filter(
            section__questionnaire__survey__in=accessible_surveys(self.request.user)
        )

    def perform_destroy(self, instance):
        questionnaire = instance.section.questionnaire
        if questionnaire.status != Questionnaire.Status.DRAFT or questionnaire.interviews.exists():
            raise ValidationError({
                "detail": "Questions can only be deleted from draft questionnaires with no interviews."
            })
        instance.delete()


class QuestionOptionViewSet(ModelViewSet):
    queryset = QuestionOption.objects.select_related("question")
    serializer_class = QuestionOptionSerializer
    permission_classes = [SurveyScopedPermission]

    def get_queryset(self):
        return super().get_queryset().filter(
            question__section__questionnaire__survey__in=accessible_surveys(self.request.user)
        )

    def perform_destroy(self, instance):
        questionnaire = instance.question.section.questionnaire
        if questionnaire.status != Questionnaire.Status.DRAFT or questionnaire.interviews.exists():
            raise ValidationError({
                "detail": "Options can only be deleted from draft questionnaires with no interviews."
            })
        question = instance.question
        if question.question_type == Question.QuestionType.MULTIPLE_CHOICE:
            remaining_options = question.options.exclude(pk=instance.pk).count()
            if (
                question.min_selections is not None
                and question.min_selections > remaining_options
            ) or (
                question.max_selections is not None
                and question.max_selections > remaining_options
            ):
                raise ValidationError({
                    "detail": "This option is required to satisfy the question's selection limits."
                })
        instance.delete()