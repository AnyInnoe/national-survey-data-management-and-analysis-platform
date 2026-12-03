from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Organization, OrganizationMembership
from surveys.models import (
    Question,
    Questionnaire,
    QuestionnaireSection,
    Survey,
    SurveyMembership,
)

from .models import (
    FieldAssignment,
    GeographyArea,
    Household,
    Interview,
    InterviewReview,
    InterviewResponse,
    SamplingUnit,
)


User = get_user_model()


class InterviewValidationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="field-worker", password="test-password")
        self.organization = Organization.objects.create(
            name="Interview Org",
            slug="interview-org",
        )
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=self.user,
            role=OrganizationMembership.Role.FIELD_OFFICER,
        )
        self.survey = Survey.objects.create(
            name="Interview survey",
            organization=self.organization,
        )
        SurveyMembership.objects.create(
            survey=self.survey,
            user=self.user,
            role=SurveyMembership.Role.FIELD_OFFICER,
        )
        self.questionnaire = Questionnaire.objects.create(
            survey=self.survey,
            title="Household questionnaire",
            status=Questionnaire.Status.PUBLISHED,
        )
        section = QuestionnaireSection.objects.create(
            questionnaire=self.questionnaire,
            title="Household",
        )
        self.question = Question.objects.create(
            section=section,
            label="Household size",
            question_type=Question.QuestionType.NUMBER,
            required=True,
            min_value=1,
            max_value=10,
        )
        household = Household.objects.create(
            survey=self.survey,
            district="Central",
            parish="North",
            village_ea="Village 1",
            region="Central",
        )
        region = GeographyArea.objects.create(
            survey=self.survey,
            level=GeographyArea.Level.REGION,
            code="R-1",
            name="Central",
        )
        district = GeographyArea.objects.create(
            survey=self.survey,
            parent=region,
            level=GeographyArea.Level.DISTRICT,
            code="D-1",
            name="Central",
        )
        parish = GeographyArea.objects.create(
            survey=self.survey,
            parent=district,
            level=GeographyArea.Level.PARISH,
            code="P-1",
            name="North",
        )
        enumeration_area = GeographyArea.objects.create(
            survey=self.survey,
            parent=parish,
            level=GeographyArea.Level.ENUMERATION_AREA,
            code="EA-1",
            name="Village 1",
        )
        sampling_unit = SamplingUnit.objects.create(
            survey=self.survey,
            geography_area=enumeration_area,
            code="EA-1",
            region="Central",
            district="Central",
            parish="North",
            village_ea="Village 1",
        )
        household.sampling_unit = sampling_unit
        household.save(update_fields=["sampling_unit"])
        FieldAssignment.objects.create(
            survey=self.survey,
            user=self.user,
            geography_area=enumeration_area,
        )
        self.interview = Interview.objects.create(
            survey=self.survey,
            questionnaire=self.questionnaire,
            household=household,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_numeric_rules_are_enforced_before_saving_or_completing(self):
        url = f"/api/interviews/{self.interview.pk}/session/"
        invalid_response = self.client.put(
            url,
            {
                "answers": [{"question": self.question.pk, "answer": 0}],
                "complete": False,
            },
            format="json",
        )

        self.assertEqual(invalid_response.status_code, 400)
        self.assertFalse(InterviewResponse.objects.filter(interview=self.interview).exists())

        valid_response = self.client.put(
            url,
            {
                "answers": [{"question": self.question.pk, "answer": 10}],
                "complete": True,
            },
            format="json",
        )

        self.assertEqual(valid_response.status_code, 200)
        self.interview.refresh_from_db()
        self.assertEqual(self.interview.status, Interview.Status.COMPLETED)
        self.assertEqual(
            InterviewResponse.objects.get(interview=self.interview, question=self.question).answer,
            10,
        )
        self.assertEqual(self.interview.review_status, Interview.ReviewStatus.PENDING)

    def complete_interview(self):
        return self.client.put(
            f"/api/interviews/{self.interview.pk}/session/",
            {
                "answers": [{"question": self.question.pk, "answer": 2}],
                "complete": True,
            },
            format="json",
        )

    def create_reviewer_client(self):
        reviewer = User.objects.create_user(username="survey-supervisor", password="test-password")
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=reviewer,
            role=OrganizationMembership.Role.SUPERVISOR,
        )
        SurveyMembership.objects.create(
            survey=self.survey,
            user=reviewer,
            role=SurveyMembership.Role.SUPERVISOR,
        )
        client = APIClient()
        client.force_authenticate(reviewer)
        return client

    def test_supervisor_can_approve_completed_interview(self):
        self.assertEqual(self.complete_interview().status_code, 200)
        reviewer_client = self.create_reviewer_client()

        response = reviewer_client.post(
            f"/api/interviews/{self.interview.pk}/review/",
            {"decision": "approved"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["review_status"], Interview.ReviewStatus.APPROVED)
        self.assertTrue(response.data["can_review"] is False)
        self.assertEqual(
            InterviewReview.objects.get(interview=self.interview).decision,
            InterviewReview.Decision.APPROVED,
        )

    def test_revision_requires_note_and_resubmission_resets_review(self):
        self.assertEqual(self.complete_interview().status_code, 200)
        reviewer_client = self.create_reviewer_client()
        review_url = f"/api/interviews/{self.interview.pk}/review/"

        missing_note = reviewer_client.post(
            review_url,
            {"decision": "needs_revision"},
            format="json",
        )
        self.assertEqual(missing_note.status_code, 400)

        returned = reviewer_client.post(
            review_url,
            {"decision": "needs_revision", "note": "Check the household count."},
            format="json",
        )
        self.assertEqual(returned.status_code, 200)
        self.assertEqual(returned.data["status"], Interview.Status.IN_PROGRESS)
        self.assertEqual(returned.data["review_status"], Interview.ReviewStatus.NEEDS_REVISION)

        resubmitted = self.complete_interview()
        self.assertEqual(resubmitted.status_code, 200)
        self.interview.refresh_from_db()
        self.assertEqual(self.interview.review_status, Interview.ReviewStatus.PENDING)
        self.assertEqual(self.interview.review_note, "")
        self.assertIsNone(self.interview.reviewed_by)
        self.assertEqual(self.interview.reviews.count(), 1)

    def test_field_officer_cannot_review_and_invalid_decisions_are_rejected(self):
        self.assertEqual(self.complete_interview().status_code, 200)
        review_url = f"/api/interviews/{self.interview.pk}/review/"

        forbidden = self.client.post(
            review_url,
            {"decision": "approved"},
            format="json",
        )
        self.assertEqual(forbidden.status_code, 403)

        reviewer_client = self.create_reviewer_client()
        invalid = reviewer_client.post(
            review_url,
            {"decision": "discard"},
            format="json",
        )
        self.assertEqual(invalid.status_code, 400)

    def test_hidden_required_question_does_not_block_completion(self):
        dependent_question = Question.objects.create(
            section=self.question.section,
            label="Additional household size",
            question_type=Question.QuestionType.NUMBER,
            required=True,
            display_source_key=self.question.question_key,
            display_operator=Question.DisplayOperator.EQUALS,
            display_value=5,
            order=1,
        )
        response = self.client.put(
            f"/api/interviews/{self.interview.pk}/session/",
            {
                "answers": [{"question": self.question.pk, "answer": 4}],
                "complete": True,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertFalse(
            InterviewResponse.objects.filter(
                interview=self.interview,
                question=dependent_question,
            ).exists()
        )

    def test_visible_required_question_is_still_required(self):
        dependent_question = Question.objects.create(
            section=self.question.section,
            label="Additional household size",
            question_type=Question.QuestionType.NUMBER,
            required=True,
            display_source_key=self.question.question_key,
            display_operator=Question.DisplayOperator.EQUALS,
            display_value=5,
            order=1,
        )
        response = self.client.put(
            f"/api/interviews/{self.interview.pk}/session/",
            {
                "answers": [{"question": self.question.pk, "answer": 5}],
                "complete": True,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn(dependent_question.label, response.data["detail"])

    def test_answers_are_removed_when_a_follow_up_becomes_hidden(self):
        dependent_question = Question.objects.create(
            section=self.question.section,
            label="Additional household size",
            question_type=Question.QuestionType.NUMBER,
            display_source_key=self.question.question_key,
            display_operator=Question.DisplayOperator.EQUALS,
            display_value=5,
            order=1,
        )
        url = f"/api/interviews/{self.interview.pk}/session/"
        visible_response = self.client.put(
            url,
            {
                "answers": [
                    {"question": self.question.pk, "answer": 5},
                    {"question": dependent_question.pk, "answer": 3},
                ],
                "complete": False,
            },
            format="json",
        )
        hidden_response = self.client.put(
            url,
            {
                "answers": [{"question": self.question.pk, "answer": 4}],
                "complete": False,
            },
            format="json",
        )

        self.assertEqual(visible_response.status_code, 200)
        self.assertEqual(hidden_response.status_code, 200)
        self.assertFalse(
            InterviewResponse.objects.filter(
                interview=self.interview,
                question=dependent_question,
            ).exists()
        )

    def test_nonempty_answer_for_hidden_question_is_rejected(self):
        dependent_question = Question.objects.create(
            section=self.question.section,
            label="Additional household size",
            question_type=Question.QuestionType.NUMBER,
            display_source_key=self.question.question_key,
            display_operator=Question.DisplayOperator.EQUALS,
            display_value=5,
            order=1,
        )

        response = self.client.put(
            f"/api/interviews/{self.interview.pk}/session/",
            {
                "answers": [
                    {"question": self.question.pk, "answer": 4},
                    {"question": dependent_question.pk, "answer": 3},
                ],
                "complete": False,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("not currently applicable", response.data["detail"])

    def test_manager_can_create_sampling_unit_and_assign_household(self):
        SurveyMembership.objects.filter(
            survey=self.survey,
            user=self.user,
        ).update(role=SurveyMembership.Role.MANAGER)
        unit_response = self.client.post(
            "/api/sampling-units/",
            {
                "survey": self.survey.pk,
                "code": "EA-001",
                "region": "Central Region",
                "district": "Central",
                "parish": "North",
                "village_ea": "Village 1",
                "target_households": 25,
            },
            format="json",
        )

        self.assertEqual(unit_response.status_code, 201)
        household_response = self.client.post(
            "/api/households/",
            {
                "survey": self.survey.pk,
                "sampling_unit": unit_response.data["id"],
                "district": "Central",
                "parish": "North",
                "village_ea": "Village 1",
                "region": "Central Region",
            },
            format="json",
        )

        self.assertEqual(household_response.status_code, 201)
        self.assertEqual(household_response.data["sampling_unit"], unit_response.data["id"])
        self.assertEqual(
            self.client.get(
                f"/api/sampling-units/?survey={self.survey.pk}"
            ).data[0]["household_count"],
            1,
        )

    def test_household_cannot_be_assigned_to_another_surveys_sampling_unit(self):
        other_survey = Survey.objects.create(
            name="Other survey",
            organization=self.organization,
        )
        other_unit = SamplingUnit.objects.create(
            survey=other_survey,
            code="OTHER-001",
            region="Central",
            district="Central",
            parish="North",
            village_ea="Village 1",
        )

        response = self.client.post(
            "/api/households/",
            {
                "survey": self.survey.pk,
                "sampling_unit": other_unit.pk,
                "district": "Central",
                "parish": "North",
                "village_ea": "Village 1",
                "region": "Central",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("sampling_unit", response.data)

    def test_manager_can_create_hierarchy_and_use_catalog_area_in_sampling_frame(self):
        SurveyMembership.objects.filter(
            survey=self.survey,
            user=self.user,
        ).update(role=SurveyMembership.Role.MANAGER)
        hierarchy = [
            (GeographyArea.Level.REGION, None, "R-2", "Central Region"),
            (GeographyArea.Level.DISTRICT, 0, "D-2", "Central District"),
            (GeographyArea.Level.PARISH, 1, "P-2", "North Parish"),
            (GeographyArea.Level.ENUMERATION_AREA, 2, "EA-2", "Village 2"),
        ]
        created_areas = []

        for level, parent_index, code, name in hierarchy:
            response = self.client.post(
                "/api/geography-areas/",
                {
                    "survey": self.survey.pk,
                    "parent": (
                        created_areas[parent_index]["id"]
                        if parent_index is not None
                        else None
                    ),
                    "level": level,
                    "code": code,
                    "name": name,
                },
                format="json",
            )
            self.assertEqual(response.status_code, 201)
            created_areas.append(response.data)

        unit_response = self.client.post(
            "/api/sampling-units/",
            {
                "survey": self.survey.pk,
                "geography_area": created_areas[3]["id"],
                "code": "EA-001",
                "region": "Central Region",
                "district": "Central District",
                "parish": "North Parish",
                "village_ea": "Village 2",
                "target_households": 25,
            },
            format="json",
        )

        self.assertEqual(unit_response.status_code, 201)
        self.assertEqual(unit_response.data["geography_area"], created_areas[3]["id"])
        mismatched_unit_response = self.client.post(
            "/api/sampling-units/",
            {
                "survey": self.survey.pk,
                "geography_area": created_areas[3]["id"],
                "code": "EA-002",
                "region": "Central Region",
                "district": "Wrong District",
                "parish": "North Parish",
                "village_ea": "Village 2",
                "target_households": 25,
            },
            format="json",
        )
        self.assertEqual(mismatched_unit_response.status_code, 400)
        self.assertIn("district", mismatched_unit_response.data)

    def test_geography_catalog_rejects_missing_or_cross_survey_parent(self):
        SurveyMembership.objects.filter(
            survey=self.survey,
            user=self.user,
        ).update(role=SurveyMembership.Role.MANAGER)
        missing_parent_response = self.client.post(
            "/api/geography-areas/",
            {
                "survey": self.survey.pk,
                "level": GeographyArea.Level.DISTRICT,
                "code": "D-1",
                "name": "District",
            },
            format="json",
        )
        other_survey = Survey.objects.create(
            name="Other geography survey",
            organization=self.organization,
        )
        other_region = GeographyArea.objects.create(
            survey=other_survey,
            level=GeographyArea.Level.REGION,
            code="R-1",
            name="Other region",
        )
        cross_survey_response = self.client.post(
            "/api/geography-areas/",
            {
                "survey": self.survey.pk,
                "parent": other_region.pk,
                "level": GeographyArea.Level.DISTRICT,
                "code": "D-1",
                "name": "District",
            },
            format="json",
        )

        self.assertEqual(missing_parent_response.status_code, 400)
        self.assertEqual(cross_survey_response.status_code, 400)

    def test_field_officer_only_sees_households_in_assigned_enumeration_areas(self):
        assigned_area = self.interview.household.sampling_unit.geography_area
        other_area = GeographyArea.objects.create(
            survey=self.survey,
            parent=assigned_area.parent,
            level=GeographyArea.Level.ENUMERATION_AREA,
            code="EA-OTHER",
            name="Other village",
        )
        other_unit = SamplingUnit.objects.create(
            survey=self.survey,
            geography_area=other_area,
            code="EA-OTHER",
            region="Central",
            district="Central",
            parish="North",
            village_ea="Other village",
        )
        other_household = Household.objects.create(
            survey=self.survey,
            sampling_unit=other_unit,
            district="Central",
            parish="North",
            village_ea="Other village",
            region="Central",
        )

        list_response = self.client.get("/api/households/")
        detail_response = self.client.get(f"/api/households/{other_household.pk}/")
        create_response = self.client.post(
            "/api/households/",
            {
                "survey": self.survey.pk,
                "sampling_unit": other_unit.pk,
                "district": "Central",
                "parish": "North",
                "village_ea": "Other village",
                "region": "Central",
            },
            format="json",
        )

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual([item["id"] for item in list_response.data], [self.interview.household_id])
        self.assertEqual(detail_response.status_code, 404)
        self.assertEqual(create_response.status_code, 400)
        self.assertIn("sampling_unit", create_response.data)

    def test_manager_can_create_team_and_assign_field_officer(self):
        manager = User.objects.create_user(username="team-manager", password="test-password")
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=manager,
            role=OrganizationMembership.Role.FIELD_OFFICER,
        )
        SurveyMembership.objects.create(
            survey=self.survey,
            user=manager,
            role=SurveyMembership.Role.MANAGER,
        )
        manager_client = APIClient()
        manager_client.force_authenticate(manager)
        team_response = manager_client.post(
            "/api/field-teams/",
            {
                "survey": self.survey.pk,
                "name": "Central Team",
                "supervisor": manager.pk,
            },
            format="json",
        )

        self.assertEqual(team_response.status_code, 201)
        assignment = FieldAssignment.objects.get(
            survey=self.survey,
            user=self.user,
            geography_area=self.interview.household.sampling_unit.geography_area,
        )
        assignment_response = manager_client.patch(
            f"/api/field-assignments/{assignment.pk}/",
            {"team": team_response.data["id"]},
            format="json",
        )

        self.assertEqual(assignment_response.status_code, 200)
        self.assertEqual(assignment_response.data["team"], team_response.data["id"])
        self.assertEqual(
            manager_client.get(
                f"/api/field-teams/?survey={self.survey.pk}"
            ).data[0]["assignment_count"],
            1,
        )
