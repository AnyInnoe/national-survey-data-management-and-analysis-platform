from rest_framework import serializers

from accounts.access import (
    can_access_survey,
    field_officer_survey_ids,
    has_survey_role,
)
from accounts.permissions import SURVEY_MANAGEMENT_ROLES
from surveys.models import Questionnaire

from .models import (
    FieldAssignment,
    FieldTeam,
    GeographyArea,
    Household,
    Interview,
    InterviewReview,
    Respondent,
    SamplingUnit,
)


def _can_collect_for_household(user, household):
    if not field_officer_survey_ids(user).filter(
        survey_id=household.survey_id
    ).exists():
        return True
    sampling_unit = household.sampling_unit
    return bool(
        sampling_unit
        and sampling_unit.geography_area_id
        and FieldAssignment.objects.filter(
            survey_id=household.survey_id,
            user=user,
            geography_area_id=sampling_unit.geography_area_id,
            is_active=True,
        ).exists()
    )


def _geography_location_errors(area, values):
    location_fields = {
        GeographyArea.Level.ENUMERATION_AREA: "village_ea",
        GeographyArea.Level.PARISH: "parish",
        GeographyArea.Level.DISTRICT: "district",
        GeographyArea.Level.REGION: "region",
    }
    errors = {}
    for level, field in location_fields.items():
        if area is None or area.level != level:
            return {"geography_area": "The selected area has an incomplete geography hierarchy."}
        if values.get(field) != area.name:
            errors[field] = "This value must match the selected geography catalog area."
        area = area.parent
    return errors


class GeographyAreaSerializer(serializers.ModelSerializer):
    parent_name = serializers.CharField(
        source="parent.name",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = GeographyArea
        fields = [
            "id",
            "survey",
            "parent",
            "parent_name",
            "level",
            "code",
            "name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "parent_name", "created_at", "updated_at"]

    def validate_survey(self, survey):
        if self.instance and survey.pk != self.instance.survey_id:
            raise serializers.ValidationError(
                "A geography area cannot be moved to another survey."
            )
        return survey

    def validate(self, attrs):
        survey = attrs.get("survey", getattr(self.instance, "survey", None))
        parent = attrs.get("parent", getattr(self.instance, "parent", None))
        level = attrs.get("level", getattr(self.instance, "level", None))
        levels = GeographyArea.LEVEL_ORDER
        errors = {}
        if parent:
            if survey and parent.survey_id != survey.pk:
                errors["parent"] = "The parent area must belong to the same survey."
            if level not in levels or levels.index(level) != levels.index(parent.level) + 1:
                errors["level"] = "Choose the level immediately below the parent area."
        elif level != GeographyArea.Level.REGION:
            errors["parent"] = "A non-region area must have a parent area."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


class SamplingUnitSerializer(serializers.ModelSerializer):
    household_count = serializers.SerializerMethodField()
    geography_area_name = serializers.CharField(
        source="geography_area.name",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = SamplingUnit
        fields = [
            "id",
            "survey",
            "geography_area",
            "geography_area_name",
            "code",
            "region",
            "district",
            "parish",
            "village_ea",
            "target_households",
            "household_count",
            "status",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "geography_area_name",
            "household_count",
            "created_at",
            "updated_at",
        ]

    def get_household_count(self, obj):
        if hasattr(obj, "household_count"):
            return obj.household_count
        return obj.households.count()

    def validate_survey(self, survey):
        if self.instance and survey.pk != self.instance.survey_id:
            raise serializers.ValidationError(
                "A sampling unit cannot be moved to another survey."
            )
        return survey

    def validate(self, attrs):
        survey = attrs.get("survey", getattr(self.instance, "survey", None))
        geography_area = attrs.get(
            "geography_area",
            getattr(self.instance, "geography_area", None),
        )
        if geography_area and (
            geography_area.survey_id != survey.pk
            or geography_area.level != GeographyArea.Level.ENUMERATION_AREA
        ):
            raise serializers.ValidationError({
                "geography_area": "Select an enumeration area in the same survey."
            })
        if geography_area:
            values = {
                field: attrs.get(
                    field,
                    getattr(self.instance, field, None) if self.instance else None,
                )
                for field in ("region", "district", "parish", "village_ea")
            }
            errors = _geography_location_errors(geography_area, values)
            if errors:
                raise serializers.ValidationError(errors)
        return attrs


class FieldTeamSerializer(serializers.ModelSerializer):
    supervisor_username = serializers.CharField(
        source="supervisor.username",
        read_only=True,
    )
    assignment_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = FieldTeam
        fields = [
            "id",
            "survey",
            "name",
            "supervisor",
            "supervisor_username",
            "assignment_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "supervisor_username",
            "assignment_count",
            "created_at",
            "updated_at",
        ]

    def validate_survey(self, survey):
        if self.instance and survey.pk != self.instance.survey_id:
            raise serializers.ValidationError(
                "A field team cannot be moved to another survey."
            )
        return survey

    def validate(self, attrs):
        survey = attrs.get("survey", getattr(self.instance, "survey", None))
        supervisor = attrs.get(
            "supervisor",
            getattr(self.instance, "supervisor", None),
        )
        if survey and supervisor:
            from surveys.models import SurveyMembership

            if not SurveyMembership.objects.filter(
                survey=survey,
                user=supervisor,
                is_active=True,
                role__in=(
                    SurveyMembership.Role.MANAGER,
                    SurveyMembership.Role.SUPERVISOR,
                ),
            ).exists():
                raise serializers.ValidationError({
                    "supervisor": "Choose an active survey manager or supervisor."
                })
        return attrs


class FieldAssignmentSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)
    geography_area_name = serializers.CharField(
        source="geography_area.name",
        read_only=True,
    )
    team_name = serializers.CharField(
        source="team.name",
        read_only=True,
        allow_null=True,
    )
    assigned_by_username = serializers.CharField(
        source="assigned_by.username",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = FieldAssignment
        fields = [
            "id",
            "survey",
            "user",
            "username",
            "geography_area",
            "geography_area_name",
            "team",
            "team_name",
            "assigned_by_username",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "username",
            "geography_area_name",
            "team_name",
            "assigned_by_username",
            "created_at",
            "updated_at",
        ]

    def validate_survey(self, survey):
        if self.instance and survey.pk != self.instance.survey_id:
            raise serializers.ValidationError(
                "A field assignment cannot be moved to another survey."
            )
        return survey

    def validate(self, attrs):
        survey = attrs.get("survey", getattr(self.instance, "survey", None))
        user = attrs.get("user", getattr(self.instance, "user", None))
        area = attrs.get(
            "geography_area",
            getattr(self.instance, "geography_area", None),
        )
        team = attrs.get("team", getattr(self.instance, "team", None))
        if survey and user:
            from surveys.models import SurveyMembership

            if not SurveyMembership.objects.filter(
                survey=survey,
                user=user,
                is_active=True,
                role=SurveyMembership.Role.FIELD_OFFICER,
            ).exists():
                raise serializers.ValidationError({
                    "user": "Choose an active field officer assigned to this survey."
                })
        if area and survey and area.survey_id != survey.pk:
            raise serializers.ValidationError({
                "geography_area": "The assigned area must belong to this survey."
            })
        if area and area.level != GeographyArea.Level.ENUMERATION_AREA:
            raise serializers.ValidationError({
                "geography_area": "Assign field officers to an enumeration area."
            })
        if team and survey and team.survey_id != survey.pk:
            raise serializers.ValidationError({
                "team": "The team must belong to this survey."
            })
        return attrs


class HouseholdSerializer(serializers.ModelSerializer):
    members = serializers.SerializerMethodField()
    sampling_unit_code = serializers.CharField(
        source="sampling_unit.code",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = Household
        fields = [
            "id",
            "household_id",
            "survey",
            "sampling_unit",
            "sampling_unit_code",
            "district",
            "parish",
            "village_ea",
            "region",
            "members",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "household_id",
            "sampling_unit_code",
            "members",
            "created_at",
            "updated_at",
        ]

    def get_members(self, obj):
        if hasattr(obj, "member_count"):
            return obj.member_count
        return obj.respondents.count()

    def validate_survey(self, survey):
        if self.instance and survey.pk != self.instance.survey_id:
            raise serializers.ValidationError(
                "A household cannot be moved to another survey."
            )
        return survey

    def validate(self, attrs):
        survey = attrs.get("survey", getattr(self.instance, "survey", None))
        sampling_unit = attrs.get(
            "sampling_unit",
            getattr(self.instance, "sampling_unit", None),
        )
        if sampling_unit and survey and sampling_unit.survey_id != survey.pk:
            raise serializers.ValidationError({
                "sampling_unit": "The sampling unit must belong to the selected survey."
            })
        request = self.context.get("request")
        if (
            survey
            and request
            and field_officer_survey_ids(request.user).filter(
                survey_id=survey.pk
            ).exists()
            and not (
                sampling_unit
                and sampling_unit.geography_area_id
                and FieldAssignment.objects.filter(
                    survey=survey,
                    user=request.user,
                    geography_area_id=sampling_unit.geography_area_id,
                    is_active=True,
                ).exists()
            )
        ):
            raise serializers.ValidationError({
                "sampling_unit": "Assign the household to one of your active enumeration areas."
            })
        if sampling_unit and sampling_unit.geography_area_id:
            values = {
                field: attrs.get(
                    field,
                    getattr(self.instance, field, None) if self.instance else None,
                )
                for field in ("region", "district", "parish", "village_ea")
            }
            errors = _geography_location_errors(sampling_unit.geography_area, values)
            if errors:
                raise serializers.ValidationError(errors)
        return attrs


class RespondentSerializer(serializers.ModelSerializer):
    household_id = serializers.CharField(source="household.household_id", read_only=True)
    district = serializers.CharField(source="household.district", read_only=True)
    survey = serializers.IntegerField(source="household.survey_id", read_only=True)

    class Meta:
        model = Respondent
        fields = [
            "id",
            "person_id",
            "household",
            "household_id",
            "survey",
            "name",
            "sex",
            "age",
            "relationship",
            "district",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "person_id", "household_id", "survey", "district", "created_at", "updated_at"]

    def validate_household(self, household):
        if self.instance and household.pk != self.instance.household_id:
            raise serializers.ValidationError(
                "A respondent cannot be moved to another household."
            )
        request = self.context.get("request")
        if request and not _can_collect_for_household(request.user, household):
            raise serializers.ValidationError(
                "The household is outside your active field assignment."
            )
        return household


class InterviewReviewSerializer(serializers.ModelSerializer):
    reviewer_username = serializers.CharField(
        source="reviewer.username",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = InterviewReview
        fields = ["id", "decision", "note", "reviewer_username", "created_at"]
        read_only_fields = fields


class InterviewSerializer(serializers.ModelSerializer):
    household_id = serializers.CharField(source="household.household_id", read_only=True)
    can_review = serializers.SerializerMethodField()
    reviewed_by_username = serializers.CharField(
        source="reviewed_by.username",
        read_only=True,
        allow_null=True,
    )
    reviews = InterviewReviewSerializer(many=True, read_only=True)

    class Meta:
        model = Interview
        fields = [
            "id",
            "survey",
            "questionnaire",
            "household",
            "household_id",
            "status",
            "review_status",
            "review_note",
            "reviewed_by_username",
            "reviewed_at",
            "reviews",
            "can_review",
            "started_at",
            "completed_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "questionnaire",
            "household_id",
            "status",
            "review_status",
            "review_note",
            "reviewed_by_username",
            "reviewed_at",
            "reviews",
            "can_review",
            "completed_at",
            "created_at",
            "updated_at",
        ]

    def get_can_review(self, interview):
        request = self.context.get("request")
        if request is None or not request.user.is_authenticated:
            return False
        return bool(
            interview.status == Interview.Status.COMPLETED
            and interview.review_status == Interview.ReviewStatus.PENDING
            and can_access_survey(request.user, interview.survey)
            and has_survey_role(
                request.user,
                interview.survey,
                SURVEY_MANAGEMENT_ROLES,
            )
        )

    def validate(self, attrs):
        household = attrs.get("household", getattr(self.instance, "household", None))
        survey = attrs.get("survey", getattr(self.instance, "survey", None))
        if self.instance and survey and survey.pk != self.instance.survey_id:
            raise serializers.ValidationError({
                "survey": "An interview cannot be moved to another survey."
            })
        if household and survey and household.survey_id != survey.id:
            raise serializers.ValidationError({"household": "The household must belong to the selected survey."})
        request = self.context.get("request")
        if request and household and not _can_collect_for_household(request.user, household):
            raise serializers.ValidationError({
                "household": "The household is outside your active field assignment."
            })
        if not self.instance:
            questionnaire = Questionnaire.objects.filter(
                survey=survey, status=Questionnaire.Status.PUBLISHED
            ).first()
            if questionnaire is None:
                raise serializers.ValidationError({"survey": "Publish a questionnaire for this survey before starting an interview."})
            attrs["questionnaire"] = questionnaire
        else:
            questionnaire = attrs.get("questionnaire", self.instance.questionnaire)
            if questionnaire and survey and questionnaire.survey_id != survey.id:
                raise serializers.ValidationError({"survey": "The interview questionnaire must belong to the selected survey."})
        return attrs
