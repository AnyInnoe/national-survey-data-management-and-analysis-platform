from django.contrib import admin

# Register your models here.
from django.contrib import admin

from .models import Survey, SurveyMembership


class SurveyMembershipInline(admin.TabularInline):
    model = SurveyMembership
    extra = 0


@admin.register(Survey)
class SurveyAdmin(admin.ModelAdmin):
    list_display = ("name", "organization", "status", "survey_type", "created_at")
    list_filter = ("organization", "status", "survey_type")
    search_fields = ("name", "description")
    inlines = [SurveyMembershipInline]


@admin.register(SurveyMembership)
class SurveyMembershipAdmin(admin.ModelAdmin):
    list_display = ("survey", "user", "role", "is_active", "created_at")
    list_filter = ("survey__organization", "role", "is_active")
    search_fields = ("survey__name", "user__username", "user__email")
