from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Organization, OrganizationMembership
from surveys.models import Survey, SurveyMembership

from .models import GeneratedReport


User = get_user_model()


class GeneratedReportAccessTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="report-analyst", password="test-password")
        north = Organization.objects.create(name="North", slug="north-reports")
        south = Organization.objects.create(name="South", slug="south-reports")
        OrganizationMembership.objects.create(
            organization=north,
            user=self.user,
            role=OrganizationMembership.Role.ANALYST,
        )
        self.survey = Survey.objects.create(name="North survey", organization=north)
        other_survey = Survey.objects.create(name="South survey", organization=south)
        SurveyMembership.objects.create(
            survey=self.survey,
            user=self.user,
            role=SurveyMembership.Role.ANALYST,
        )
        self.allowed_report = GeneratedReport.objects.create(
            title="Allowed snapshot",
            report_type=GeneratedReport.ReportType.OVERVIEW,
            survey_name="All surveys",
            generated_by=self.user,
        )
        self.allowed_report.survey_scope.add(self.survey)
        self.restricted_report = GeneratedReport.objects.create(
            title="Mixed-scope snapshot",
            report_type=GeneratedReport.ReportType.OVERVIEW,
            survey_name="All surveys",
            generated_by=self.user,
        )
        self.restricted_report.survey_scope.add(self.survey, other_survey)
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_all_survey_report_is_hidden_if_any_included_survey_is_inaccessible(self):
        response = self.client.get("/api/reports/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [report["id"] for report in response.data],
            [self.allowed_report.pk],
        )
