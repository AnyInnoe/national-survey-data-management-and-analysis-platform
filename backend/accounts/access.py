from django.db.models import Q

from .models import OrganizationMembership


ORGANIZATION_ADMIN_ROLES = {
    OrganizationMembership.Role.OWNER,
    OrganizationMembership.Role.ADMIN,
}


def accessible_surveys(user):
    from surveys.models import Survey

    if not getattr(user, "is_authenticated", False):
        return Survey.objects.none()
    if user.is_staff or user.is_superuser:
        return Survey.objects.all()

    return Survey.objects.filter(
        Q(
            memberships__user=user,
            memberships__is_active=True,
            organization__is_active=True,
            organization__memberships__user=user,
            organization__memberships__is_active=True,
        )
        | Q(
            organization__memberships__user=user,
            organization__memberships__is_active=True,
            organization__is_active=True,
            organization__memberships__role__in=ORGANIZATION_ADMIN_ROLES,
        )
    ).distinct()


def field_officer_survey_ids(user):
    from surveys.models import Survey, SurveyMembership

    if not getattr(user, "is_authenticated", False) or user.is_staff or user.is_superuser:
        return Survey.objects.none().values_list("pk", flat=True)
    administrator_organizations = OrganizationMembership.objects.filter(
        user=user,
        is_active=True,
        role__in=ORGANIZATION_ADMIN_ROLES,
    ).values_list("organization_id", flat=True)
    return SurveyMembership.objects.filter(
        user=user,
        is_active=True,
        role=SurveyMembership.Role.FIELD_OFFICER,
        survey__organization__is_active=True,
    ).exclude(
        survey__organization_id__in=administrator_organizations
    ).values_list("survey_id", flat=True)


def assigned_field_area_ids(user):
    from data_collection.models import FieldAssignment
    from surveys.models import SurveyMembership

    return FieldAssignment.objects.filter(
        user=user,
        is_active=True,
        survey_id__in=field_officer_survey_ids(user),
        survey__memberships__user=user,
        survey__memberships__is_active=True,
        survey__memberships__role=SurveyMembership.Role.FIELD_OFFICER,
    ).values_list("geography_area_id", flat=True)


def organization_role(user, organization):
    if not getattr(user, "is_authenticated", False):
        return None
    if user.is_staff or user.is_superuser:
        return OrganizationMembership.Role.OWNER
    if not organization.is_active:
        return None
    membership = OrganizationMembership.objects.filter(
        user=user,
        organization=organization,
        is_active=True,
    ).first()
    return membership.role if membership else None


def can_create_survey(user, organization):
    return organization.is_active and organization_role(user, organization) in {
        OrganizationMembership.Role.OWNER,
        OrganizationMembership.Role.ADMIN,
        OrganizationMembership.Role.SUPERVISOR,
    }


def has_survey_role(user, survey, roles):
    if not getattr(user, "is_authenticated", False):
        return False
    if user.is_staff or user.is_superuser:
        return True
    if not survey.organization.is_active:
        return False

    if organization_role(user, survey.organization) in ORGANIZATION_ADMIN_ROLES:
        return True
    if organization_role(user, survey.organization) is None:
        return False

    from surveys.models import SurveyMembership

    return SurveyMembership.objects.filter(
        user=user,
        survey=survey,
        is_active=True,
        role__in=roles,
    ).exists()


def can_access_survey(user, survey):
    from surveys.models import SurveyMembership

    return has_survey_role(
        user,
        survey,
        [choice[0] for choice in SurveyMembership.Role.choices],
    ) or (
        organization_role(user, survey.organization)
        in ORGANIZATION_ADMIN_ROLES
    )


def survey_for_object(obj):
    from data_collection.models import (
        FieldAssignment,
        FieldTeam,
        GeographyArea,
        Household,
        Interview,
        Respondent,
        SamplingUnit,
    )
    from surveys.models import (
        Question,
        Questionnaire,
        QuestionnaireSection,
        QuestionOption,
        Survey,
    )

    if isinstance(obj, Survey):
        return obj
    if isinstance(obj, Questionnaire):
        return obj.survey
    if isinstance(obj, QuestionnaireSection):
        return obj.questionnaire.survey
    if isinstance(obj, Question):
        return obj.section.questionnaire.survey
    if isinstance(obj, QuestionOption):
        return obj.question.section.questionnaire.survey
    if isinstance(obj, Household):
        return obj.survey
    if isinstance(obj, Respondent):
        return obj.household.survey
    if isinstance(obj, Interview):
        return obj.survey
    if isinstance(obj, SamplingUnit):
        return obj.survey
    if isinstance(obj, GeographyArea):
        return obj.survey
    if isinstance(obj, FieldTeam):
        return obj.survey
    if isinstance(obj, FieldAssignment):
        return obj.survey
    return None


def survey_from_create_payload(view, data):
    from data_collection.models import (
        FieldAssignment,
        FieldTeam,
        GeographyArea,
        Household,
        Interview,
        Respondent,
        SamplingUnit,
    )
    from surveys.models import (
        Question,
        Questionnaire,
        QuestionnaireSection,
        QuestionOption,
        Survey,
    )

    model = getattr(getattr(view, "queryset", None), "model", None)
    if model is None:
        model = getattr(getattr(view, "serializer_class", None), "Meta", None)
        model = getattr(model, "model", None)

    relation_lookup = {
        Questionnaire: ("survey", None),
        QuestionnaireSection: ("questionnaire", Questionnaire),
        Question: ("section", QuestionnaireSection),
        QuestionOption: ("question", Question),
        Household: ("survey", None),
        SamplingUnit: ("survey", None),
        GeographyArea: ("survey", None),
        FieldTeam: ("survey", None),
        FieldAssignment: ("survey", None),
        Respondent: ("household", Household),
        Interview: ("survey", None),
    }
    if model is Survey:
        return None
    relation = relation_lookup.get(model)
    if relation is None:
        return None

    field, parent_model = relation
    value = data.get(field)
    if value in (None, ""):
        return None

    try:
        parent = (parent_model or Survey).objects.get(pk=value)
    except ((parent_model or Survey).DoesNotExist, ValueError, TypeError):
        return None

    return survey_for_object(parent)
