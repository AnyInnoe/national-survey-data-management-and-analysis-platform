import uuid

from django.db import transaction
from rest_framework import serializers

from accounts.access import (
    ORGANIZATION_ADMIN_ROLES,
    can_create_survey,
    has_survey_role,
    organization_role,
)
from accounts.models import (
    Organization,
    OrganizationMembership,
)
from .models import (
    Question,
    Questionnaire,
    QuestionnaireSection,
    QuestionOption,
    Survey,
    SurveyMembership,
)


def _validate_question_rules(question_type, attrs, instance=None):
    fields = (
        "min_value",
        "max_value",
        "min_length",
        "max_length",
        "min_selections",
        "max_selections",
    )
    values = {
        field: getattr(instance, field, None) if instance else None
        for field in fields
    }
    values.update({field: attrs[field] for field in fields if field in attrs})
    errors = {}
    type_fields = {
        Question.QuestionType.NUMBER: ("min_value", "max_value"),
        Question.QuestionType.SHORT_TEXT: ("min_length", "max_length"),
        Question.QuestionType.LONG_TEXT: ("min_length", "max_length"),
        Question.QuestionType.MULTIPLE_CHOICE: ("min_selections", "max_selections"),
    }
    allowed_fields = type_fields.get(question_type, ())
    for field in fields:
        if field not in allowed_fields and values[field] is not None:
            errors[field] = "This rule is not supported for the selected question type."

    range_pairs = (
        ("min_value", "max_value"),
        ("min_length", "max_length"),
        ("min_selections", "max_selections"),
    )
    for minimum, maximum in range_pairs:
        if (
            values[minimum] is not None
            and values[maximum] is not None
            and values[minimum] > values[maximum]
        ):
            errors[maximum] = f"{maximum} must be greater than or equal to {minimum}."

    for field in ("min_length", "max_length"):
        if values[field] is not None and values[field] > 10000:
            errors[field] = "Text length limits cannot exceed 10,000 characters."

    if question_type == Question.QuestionType.MULTIPLE_CHOICE:
        options = attrs.get("options")
        option_count = (
            len(options)
            if options is not None
            else instance.options.count() if instance else 0
        )
        if values["max_selections"] is not None and values["max_selections"] > option_count:
            errors["max_selections"] = "Maximum selections cannot exceed the number of options."
        if values["min_selections"] is not None and values["min_selections"] > option_count:
            errors["min_selections"] = "Minimum selections cannot exceed the number of options."

    if errors:
        raise serializers.ValidationError(errors)


def _validate_display_condition(source_type, operator, value, option_values=None):
    option_values = set(option_values or ())
    if not operator:
        raise serializers.ValidationError({
            "display_operator": "Choose a display operator."
        })

    if operator in (
        Question.DisplayOperator.IS_EMPTY,
        Question.DisplayOperator.IS_NOT_EMPTY,
    ):
        if value is not None:
            raise serializers.ValidationError({
                "display_value": "Unanswered conditions do not use a comparison value."
            })
        return
    if value is None:
        raise serializers.ValidationError({
            "display_value": "This display operator requires a comparison value."
        })

    if operator == Question.DisplayOperator.CONTAINS:
        if source_type in (
            Question.QuestionType.SHORT_TEXT,
            Question.QuestionType.LONG_TEXT,
        ) and isinstance(value, str):
            return
        if source_type == Question.QuestionType.MULTIPLE_CHOICE and value in option_values:
            return
        raise serializers.ValidationError({
            "display_operator": "Contains is supported for text and multiple-choice source questions."
        })

    if source_type == Question.QuestionType.NUMBER:
        valid = isinstance(value, (int, float)) and not isinstance(value, bool)
    elif source_type == Question.QuestionType.YES_NO:
        valid = isinstance(value, bool)
    elif source_type in (
        Question.QuestionType.SINGLE_CHOICE,
        Question.QuestionType.DROPDOWN,
    ):
        valid = isinstance(value, str) and value in option_values
    elif source_type in (
        Question.QuestionType.SHORT_TEXT,
        Question.QuestionType.LONG_TEXT,
    ):
        valid = isinstance(value, str)
    else:
        valid = False
    if not valid:
        raise serializers.ValidationError({
            "display_value": "The comparison value is not valid for the source question type."
        })


def _validate_nested_display_conditions(sections):
    ordered_sections = sorted(
        enumerate(sections),
        key=lambda item: (item[1].get("order", 0), item[0]),
    )
    ordered_questions = []
    for _, section in ordered_sections:
        ordered_questions.extend(
            question
            for _, question in sorted(
                enumerate(section.get("questions", [])),
                key=lambda item: (item[1].get("order", 0), item[0]),
            )
        )
    questions_by_key = {}
    for index, question in enumerate(ordered_questions):
        question_key = question["question_key"]
        if question_key in questions_by_key:
            raise serializers.ValidationError({
                "sections": "Question keys must be unique within a questionnaire."
            })
        questions_by_key[question_key] = (index, question)

    for index, question in enumerate(ordered_questions):
        source_key = question.get("display_source_key")
        operator = question.get("display_operator", "")
        value = question.get("display_value")
        if source_key is None:
            if operator or value is not None:
                raise serializers.ValidationError({
                    "sections": "A display condition requires a source question."
                })
            continue
        source_entry = questions_by_key.get(source_key)
        if source_entry is None or source_entry[0] >= index:
            raise serializers.ValidationError({
                "sections": "A display condition must refer to an earlier question in the same questionnaire."
            })
        source = source_entry[1]
        source_options = [
            option["value"]
            for option in source.get("options", [])
        ]
        _validate_display_condition(
            source["question_type"],
            operator,
            value,
            source_options,
        )


class SurveySerializer(serializers.ModelSerializer):
    code = serializers.ReadOnlyField()
    organization = serializers.PrimaryKeyRelatedField(
        queryset=Organization.objects.all(),
        required=False,
    )

    class Meta:
        model = Survey
        fields = [
            "id",
            "code",
            "name",
            "organization",
            "survey_type",
            "description",
            "start_date",
            "end_date",
            "status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
        ]

    def validate_organization(self, organization):
        request = self.context.get("request")
        if request and not can_create_survey(request.user, organization):
            raise serializers.ValidationError(
                "You cannot create surveys in this organization."
            )
        return organization

    @transaction.atomic
    def create(self, validated_data):
        request = self.context["request"]
        organization = validated_data.pop("organization", None)
        if organization is None:
            memberships = request.user.organization_memberships.filter(
                is_active=True,
                role__in=(
                    OrganizationMembership.Role.OWNER,
                    OrganizationMembership.Role.ADMIN,
                    OrganizationMembership.Role.SUPERVISOR,
                ),
            )
            if memberships.count() != 1:
                raise serializers.ValidationError({
                    "organization": "Select an organization where you can create surveys."
                })
            organization = memberships.get().organization

        survey = Survey.objects.create(organization=organization, **validated_data)
        organization_member = request.user.organization_memberships.filter(
            organization=organization,
            is_active=True,
        ).first()
        role = (
            SurveyMembership.Role.SUPERVISOR
            if organization_member and organization_member.role == OrganizationMembership.Role.SUPERVISOR
            else SurveyMembership.Role.MANAGER
        )
        SurveyMembership.objects.get_or_create(
            survey=survey,
            user=request.user,
            defaults={"role": role},
        )
        return survey

    def update(self, instance, validated_data):
        organization = validated_data.pop("organization", instance.organization)
        if organization != instance.organization:
            raise serializers.ValidationError({
                "organization": "A survey cannot be moved to another organization."
            })
        return super().update(instance, validated_data)


class QuestionOptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = QuestionOption
        fields = ["id", "question", "label", "value", "order"]
        read_only_fields = ["id"]

    def validate_question(self, question):
        if self.instance and question.pk != self.instance.question_id:
            raise serializers.ValidationError(
                "An option cannot be moved to another question."
            )
        return question

    def validate(self, attrs):
        question = attrs.get("question", getattr(self.instance, "question", None))
        if question and (
            question.section.questionnaire.status != Questionnaire.Status.DRAFT
            or question.section.questionnaire.interviews.exists()
        ):
            raise serializers.ValidationError(
                "Options can only be changed on draft questionnaires with no interviews."
            )
        return attrs


class QuestionSerializer(serializers.ModelSerializer):
    options = QuestionOptionSerializer(many=True, read_only=True)

    class Meta:
        model = Question
        fields = [
            "id",
            "question_key",
            "section",
            "label",
            "question_type",
            "required",
            "min_value",
            "max_value",
            "min_length",
            "max_length",
            "min_selections",
            "max_selections",
            "display_source_key",
            "display_operator",
            "display_value",
            "order",
            "options",
        ]
        read_only_fields = ["id", "question_key", "options"]

    def validate_section(self, section):
        if self.instance and section.pk != self.instance.section_id:
            raise serializers.ValidationError(
                "A question cannot be moved to another section."
            )
        return section

    def validate(self, attrs):
        section = attrs.get("section", getattr(self.instance, "section", None))
        if section and (
            section.questionnaire.status != Questionnaire.Status.DRAFT
            or section.questionnaire.interviews.exists()
        ):
            raise serializers.ValidationError(
                "Questions can only be changed on draft questionnaires with no interviews."
            )
        question_type = attrs.get(
            "question_type",
            getattr(self.instance, "question_type", None),
        )
        _validate_question_rules(question_type, attrs, self.instance)
        questionnaire = section.questionnaire if section else None
        if questionnaire:
            source_key = attrs.get(
                "display_source_key",
                getattr(self.instance, "display_source_key", None),
            )
            operator = attrs.get(
                "display_operator",
                getattr(self.instance, "display_operator", ""),
            )
            value = attrs.get(
                "display_value",
                getattr(self.instance, "display_value", None),
            )
            if source_key is None:
                if operator or value is not None:
                    raise serializers.ValidationError({
                        "display_source_key": "A display condition requires a source question."
                    })
            else:
                source = Question.objects.filter(
                    question_key=source_key,
                    section__questionnaire=questionnaire,
                ).first()
                if source is None or (self.instance and source.pk == self.instance.pk):
                    raise serializers.ValidationError({
                        "display_source_key": "Choose a different question from this questionnaire."
                    })
                target_order = attrs.get(
                    "order",
                    self.instance.order if self.instance else 0,
                )
                target_position = (
                    section.order,
                    section.pk,
                    target_order,
                    self.instance.pk if self.instance else float("inf"),
                )
                source_position = (
                    source.section.order,
                    source.section_id,
                    source.order,
                    source.pk,
                )
                if source_position >= target_position:
                    raise serializers.ValidationError({
                        "display_source_key": "A display condition must refer to an earlier question."
                    })
                _validate_display_condition(
                    source.question_type,
                    operator,
                    value,
                    source.options.values_list("value", flat=True),
                )
        return attrs


class QuestionnaireSectionSerializer(serializers.ModelSerializer):
    questions = QuestionSerializer(many=True, read_only=True)

    class Meta:
        model = QuestionnaireSection
        fields = ["id", "questionnaire", "title", "description", "order", "questions"]
        read_only_fields = ["id", "questions"]

    def validate_questionnaire(self, questionnaire):
        if self.instance and questionnaire.pk != self.instance.questionnaire_id:
            raise serializers.ValidationError(
                "A section cannot be moved to another questionnaire."
            )
        return questionnaire

    def validate(self, attrs):
        questionnaire = attrs.get(
            "questionnaire",
            getattr(self.instance, "questionnaire", None),
        )
        if questionnaire and (
            questionnaire.status != Questionnaire.Status.DRAFT
            or questionnaire.interviews.exists()
        ):
            raise serializers.ValidationError(
                "Sections can only be changed on draft questionnaires with no interviews."
            )
        return attrs


class NestedQuestionOptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = QuestionOption
        fields = ["id", "label", "value", "order"]
        read_only_fields = ["id"]


class NestedQuestionSerializer(serializers.ModelSerializer):
    question_key = serializers.UUIDField(required=False, default=uuid.uuid4)
    options = NestedQuestionOptionSerializer(many=True, required=False)

    class Meta:
        model = Question
        fields = [
            "id",
            "question_key",
            "label",
            "question_type",
            "required",
            "min_value",
            "max_value",
            "min_length",
            "max_length",
            "min_selections",
            "max_selections",
            "display_source_key",
            "display_operator",
            "display_value",
            "order",
            "options",
        ]
        read_only_fields = ["id"]

    def validate(self, attrs):
        question_type = attrs.get(
            "question_type",
            getattr(self.instance, "question_type", None),
        )
        _validate_question_rules(question_type, attrs, self.instance)
        return attrs


class NestedQuestionnaireSectionSerializer(serializers.ModelSerializer):
    questions = NestedQuestionSerializer(many=True, required=False)

    class Meta:
        model = QuestionnaireSection
        fields = ["id", "title", "description", "order", "questions"]
        read_only_fields = ["id"]


class QuestionnaireSerializer(serializers.ModelSerializer):
    sections = NestedQuestionnaireSectionSerializer(many=True, required=False)

    class Meta:
        model = Questionnaire
        fields = [
            "id",
            "survey",
            "previous_version",
            "version_number",
            "title",
            "description",
            "status",
            "created_at",
            "updated_at",
            "sections",
        ]
        read_only_fields = [
            "id",
            "previous_version",
            "version_number",
            "created_at",
            "updated_at",
        ]

    def validate_survey(self, survey):
        if self.instance and survey.pk != self.instance.survey_id:
            raise serializers.ValidationError(
                "A questionnaire cannot be moved to another survey."
            )
        return survey

    def validate(self, attrs):
        if self.instance and self.instance.status == Questionnaire.Status.PUBLISHED:
            if any(field in attrs for field in ("survey", "title", "description", "sections")):
                raise serializers.ValidationError({
                    "detail": "Published questionnaires are immutable. Create a new version to make changes."
                })
            if attrs.get("status", self.instance.status) == Questionnaire.Status.DRAFT:
                raise serializers.ValidationError({
                    "status": "A published questionnaire cannot be returned to draft."
                })
        elif self.instance and self.instance.status == Questionnaire.Status.ARCHIVED and attrs:
            raise serializers.ValidationError({
                "detail": "Archived questionnaires are immutable."
            })
        if "sections" in attrs:
            _validate_nested_display_conditions(attrs["sections"])
        return attrs

    def _create_sections(self, questionnaire, sections_data):
        for section_data in sections_data:
            questions_data = section_data.pop("questions", [])
            section = QuestionnaireSection.objects.create(
                questionnaire=questionnaire,
                **section_data,
            )

            for question_data in questions_data:
                options_data = question_data.pop("options", [])
                question = Question.objects.create(
                    section=section,
                    **question_data,
                )
                QuestionOption.objects.bulk_create([
                    QuestionOption(question=question, **option_data)
                    for option_data in options_data
                ])

    @transaction.atomic
    def create(self, validated_data):
        sections_data = validated_data.pop("sections", [])
        version_source = self.context.get("version_source")
        if version_source:
            validated_data["previous_version"] = version_source
            validated_data["version_number"] = version_source.version_number + 1
        questionnaire = Questionnaire.objects.create(**validated_data)
        self._create_sections(questionnaire, sections_data)
        return questionnaire

    @transaction.atomic
    def update(self, instance, validated_data):
        sections_data = validated_data.pop("sections", None)

        if instance.status == Questionnaire.Status.PUBLISHED and sections_data is not None:
            raise serializers.ValidationError({
                "sections": "Published questionnaires cannot be changed. Save a new draft version instead.",
            })

        if sections_data is not None and instance.interviews.exists():
            raise serializers.ValidationError({
                "sections": "This questionnaire has interviews. Create a new questionnaire version instead of replacing its questions.",
            })

        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()

        if sections_data is not None:
            instance.sections.all().delete()
            self._create_sections(instance, sections_data)

        return instance


class SurveyMembershipSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)

    class Meta:
        model = SurveyMembership
        fields = [
            "id",
            "survey",
            "user",
            "username",
            "role",
            "is_active",
            "created_at",
        ]
        read_only_fields = ["id", "username", "created_at"]

    def validate(self, attrs):
        survey = attrs.get("survey", getattr(self.instance, "survey", None))
        user = attrs.get("user", getattr(self.instance, "user", None))
        role = attrs.get("role", getattr(self.instance, "role", None))
        request = self.context.get("request")

        if self.instance and survey != self.instance.survey:
            raise serializers.ValidationError({
                "survey": "A membership cannot be moved to another survey."
            })
        if user and (not user.is_active or not OrganizationMembership.objects.filter(
            user=user,
            organization=survey.organization,
            is_active=True,
        ).exists()):
            raise serializers.ValidationError({
                "user": "The user must be active and belong to the survey's organization."
            })

        actor = getattr(request, "user", None)
        actor_is_organization_admin = (
            actor
            and organization_role(actor, survey.organization) in ORGANIZATION_ADMIN_ROLES
        )
        if role == SurveyMembership.Role.MANAGER and not actor_is_organization_admin:
            raise serializers.ValidationError({
                "role": "Only an organization administrator can assign survey manager access."
            })
        if (
            role == SurveyMembership.Role.SUPERVISOR
            and not actor_is_organization_admin
            and not has_survey_role(actor, survey, ("manager",))
        ):
            raise serializers.ValidationError({
                "role": "Only an organization administrator or survey manager can assign supervisor access."
            })
        if user and SurveyMembership.objects.filter(
            survey=survey,
            user=user,
        ).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError({
                "user": "This user is already a member of the survey."
            })
        return attrs
