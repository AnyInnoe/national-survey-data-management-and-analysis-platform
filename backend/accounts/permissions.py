from rest_framework.permissions import BasePermission, SAFE_METHODS

from .access import (
    ORGANIZATION_ADMIN_ROLES,
    can_access_survey,
    can_create_survey,
    has_survey_role,
    organization_role,
    survey_for_object,
    survey_from_create_payload,
)


SURVEY_MANAGEMENT_ROLES = ("manager", "supervisor")
DATA_COLLECTION_ROLES = ("manager", "supervisor", "field_officer")


class SurveyScopedPermission(BasePermission):
    write_roles = SURVEY_MANAGEMENT_ROLES

    def has_permission(self, request, view):
        if not request.user.is_authenticated:
            return False
        if request.method in SAFE_METHODS:
            return True
        if getattr(view, "action", None) != "create":
            return True

        model = getattr(getattr(view, "queryset", None), "model", None)
        if model is None:
            model = getattr(getattr(view, "serializer_class", None), "Meta", None)
            model = getattr(model, "model", None)

        from surveys.models import Survey

        if model is Survey:
            organization_id = request.data.get("organization")
            memberships = request.user.organization_memberships.filter(
                is_active=True,
                role__in=("owner", "admin", "supervisor"),
            )
            if not organization_id:
                return memberships.count() == 1
            try:
                from .models import Organization

                organization = Organization.objects.get(pk=organization_id)
            except (Organization.DoesNotExist, ValueError, TypeError):
                return False
            return can_create_survey(request.user, organization)

        survey = survey_from_create_payload(view, request.data)
        return bool(survey and has_survey_role(request.user, survey, self.write_roles))

    def has_object_permission(self, request, view, obj):
        survey = survey_for_object(obj)
        if survey is None or not can_access_survey(request.user, survey):
            return False
        if request.method in SAFE_METHODS:
            return True
        return has_survey_role(request.user, survey, self.write_roles)


class DataCollectionPermission(SurveyScopedPermission):
    write_roles = DATA_COLLECTION_ROLES


class InterviewPermission(DataCollectionPermission):
    def has_object_permission(self, request, view, obj):
        if getattr(view, "action", None) == "review":
            survey = survey_for_object(obj)
            return bool(
                survey
                and can_access_survey(request.user, survey)
                and has_survey_role(request.user, survey, SURVEY_MANAGEMENT_ROLES)
            )
        return super().has_object_permission(request, view, obj)


class OrganizationMembershipPermission(BasePermission):
    def has_permission(self, request, view):
        if not request.user.is_authenticated:
            return False
        if request.method in SAFE_METHODS:
            return True
        if getattr(view, "action", None) != "create":
            return True

        if not hasattr(request.data, "get"):
            return False
        organization_id = request.data.get("organization")
        if not organization_id:
            return False
        from .models import Organization

        try:
            organization = Organization.objects.get(pk=organization_id)
        except (Organization.DoesNotExist, ValueError, TypeError):
            return False
        return organization_role(request.user, organization) in ORGANIZATION_ADMIN_ROLES

    def has_object_permission(self, request, view, obj):
        return organization_role(request.user, obj.organization) in ORGANIZATION_ADMIN_ROLES


class SurveyMembershipPermission(BasePermission):
    manager_roles = ("manager", "supervisor")

    def has_permission(self, request, view):
        if not request.user.is_authenticated:
            return False
        if request.method in SAFE_METHODS:
            return True
        if getattr(view, "action", None) != "create":
            return True

        if not hasattr(request.data, "get"):
            return False
        survey_id = request.data.get("survey")
        if not survey_id:
            return False
        from surveys.models import Survey

        try:
            survey = Survey.objects.get(pk=survey_id)
        except (Survey.DoesNotExist, ValueError, TypeError):
            return False
        return has_survey_role(request.user, survey, self.manager_roles)

    def has_object_permission(self, request, view, obj):
        if request.method in SAFE_METHODS and obj.user_id == request.user.pk:
            return True
        return has_survey_role(request.user, obj.survey, self.manager_roles)
