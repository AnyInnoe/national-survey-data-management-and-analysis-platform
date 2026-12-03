from django.contrib import admin

from .models import (
    CleaningAction,
    FieldAssignment,
    FieldTeam,
    GeographyArea,
    Household,
    Interview,
    InterviewResponse,
    Respondent,
    SamplingUnit,
)


@admin.register(FieldTeam)
class FieldTeamAdmin(admin.ModelAdmin):
    list_display = ("name", "survey", "supervisor", "created_at")
    list_filter = ("survey",)
    search_fields = ("name", "supervisor__username")


@admin.register(FieldAssignment)
class FieldAssignmentAdmin(admin.ModelAdmin):
    list_display = ("user", "survey", "geography_area", "team", "is_active", "assigned_by")
    list_filter = ("survey", "team", "is_active")
    search_fields = ("user__username", "geography_area__name", "team__name")


@admin.register(GeographyArea)
class GeographyAreaAdmin(admin.ModelAdmin):
    list_display = ("name", "code", "survey", "level", "parent")
    list_filter = ("survey", "level")
    search_fields = ("name", "code", "parent__name")


@admin.register(SamplingUnit)
class SamplingUnitAdmin(admin.ModelAdmin):
    list_display = (
        "code",
        "survey",
        "region",
        "district",
        "parish",
        "village_ea",
        "geography_area",
        "target_households",
        "status",
    )
    list_filter = ("survey", "region", "status")
    search_fields = ("code", "district", "parish", "village_ea")


@admin.register(Household)
class HouseholdAdmin(admin.ModelAdmin):
    list_display = ("household_id", "survey", "sampling_unit", "district", "parish", "village_ea", "region", "created_at")
    list_filter = ("survey", "sampling_unit", "region", "district")
    search_fields = ("household_id", "district", "parish", "village_ea")


@admin.register(Respondent)
class RespondentAdmin(admin.ModelAdmin):
    list_display = ("person_id", "name", "household", "sex", "age", "relationship")
    list_filter = ("sex",)
    search_fields = ("person_id", "name", "household__household_id")


@admin.register(Interview)
class InterviewAdmin(admin.ModelAdmin):
    list_display = ("id", "survey", "household", "status", "started_at", "completed_at")
    list_filter = ("status", "survey")
    search_fields = ("household__household_id", "household__district")


@admin.register(InterviewResponse)
class InterviewResponseAdmin(admin.ModelAdmin):
    list_display = ("interview", "question", "updated_at")
    search_fields = ("interview__household__household_id", "question__label")


@admin.register(CleaningAction)
class CleaningActionAdmin(admin.ModelAdmin):
    list_display = ("record_id", "field", "status", "severity", "updated_by", "updated_at")
    list_filter = ("status", "severity", "module")
    search_fields = ("issue_key", "record_id", "field", "issue", "note")
