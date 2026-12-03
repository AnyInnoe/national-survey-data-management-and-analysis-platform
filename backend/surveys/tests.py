import uuid

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Organization, OrganizationMembership
from data_collection.models import Household

from .models import (
    Question,
    Questionnaire,
    QuestionnaireSection,
    Survey,
    SurveyMembership,
)


User = get_user_model()


class SurveyAccessTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="analyst", password="test-password")
        self.other_user = User.objects.create_user(username="other", password="test-password")
        self.organization = Organization.objects.create(name="North", slug="north")
        self.other_organization = Organization.objects.create(name="South", slug="south")
        self.organization_membership = OrganizationMembership.objects.create(
            organization=self.organization,
            user=self.user,
            role=OrganizationMembership.Role.ANALYST,
        )
        self.survey = Survey.objects.create(
            name="North survey",
            organization=self.organization,
        )
        self.other_survey = Survey.objects.create(
            name="South survey",
            organization=self.other_organization,
        )
        SurveyMembership.objects.create(
            survey=self.survey,
            user=self.user,
            role=SurveyMembership.Role.ANALYST,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_list_and_detail_are_limited_to_assigned_surveys(self):
        response = self.client.get("/api/surveys/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.data], [self.survey.pk])
        self.assertEqual(response.data[0]["code"], f"SUR-{self.survey.pk:07d}")
        self.assertEqual(
            self.client.get(f"/api/surveys/{self.other_survey.pk}/").status_code,
            404,
        )

    def test_analyst_can_read_but_cannot_change_survey(self):
        response = self.client.patch(
            f"/api/surveys/{self.survey.pk}/",
            {"name": "Changed name"},
            format="json",
        )

        self.assertEqual(response.status_code, 403)

    def test_organization_admin_can_read_all_surveys_in_their_organization(self):
        OrganizationMembership.objects.update_or_create(
            organization=self.organization,
            user=self.other_user,
            defaults={"role": OrganizationMembership.Role.ADMIN},
        )
        client = APIClient()
        client.force_authenticate(self.other_user)

        response = client.get("/api/surveys/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.data], [self.survey.pk])

    def test_organization_membership_alone_does_not_grant_survey_access(self):
        client = APIClient()
        client.force_authenticate(self.other_user)
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=self.other_user,
            role=OrganizationMembership.Role.ANALYST,
        )

        response = client.get("/api/surveys/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

    def test_deactivated_organization_membership_revokes_survey_access(self):
        self.organization_membership.is_active = False
        self.organization_membership.save(update_fields=["is_active"])

        response = self.client.get("/api/surveys/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

    def test_questionnaires_and_households_are_scoped_by_survey(self):
        own_questionnaire = Questionnaire.objects.create(
            survey=self.survey,
            title="Own questionnaire",
        )
        Questionnaire.objects.create(survey=self.other_survey, title="Private questionnaire")
        Household.objects.create(
            survey=self.survey,
            district="North district",
            parish="North parish",
            village_ea="North village",
            region="North region",
        )
        Household.objects.create(
            survey=self.other_survey,
            district="South district",
            parish="South parish",
            village_ea="South village",
            region="South region",
        )

        questionnaires = self.client.get("/api/questionnaires/")
        households = self.client.get("/api/households/")

        self.assertEqual(questionnaires.status_code, 200)
        self.assertEqual([item["id"] for item in questionnaires.data], [own_questionnaire.pk])
        self.assertEqual(households.status_code, 200)
        self.assertEqual(len(households.data), 1)

    def test_supervisor_creating_survey_is_granted_scoped_membership(self):
        supervisor = User.objects.create_user(username="supervisor", password="test-password")
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=supervisor,
            role=OrganizationMembership.Role.SUPERVISOR,
        )
        client = APIClient()
        client.force_authenticate(supervisor)

        response = client.post(
            "/api/surveys/",
            {"name": "New survey"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        created = Survey.objects.get(pk=response.data["id"])
        self.assertEqual(response.data["code"], created.code)
        self.assertEqual(created.organization, self.organization)
        self.assertTrue(
            SurveyMembership.objects.filter(
                survey=created,
                user=supervisor,
                role=SurveyMembership.Role.SUPERVISOR,
                is_active=True,
            ).exists()
        )

    def test_analyst_cannot_create_collection_records(self):
        response = self.client.post(
            "/api/households/",
            {
                "survey": self.survey.pk,
                "district": "District",
                "parish": "Parish",
                "village_ea": "Village",
                "region": "Region",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 403)

    def test_survey_manager_can_assign_organization_member(self):
        target = User.objects.create_user(username="assigned-user", password="test-password")
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=target,
            role=OrganizationMembership.Role.FIELD_OFFICER,
        )
        SurveyMembership.objects.filter(survey=self.survey, user=self.user).update(
            role=SurveyMembership.Role.MANAGER
        )

        response = self.client.post(
            "/api/survey-memberships/",
            {
                "survey": self.survey.pk,
                "user": target.pk,
                "role": SurveyMembership.Role.FIELD_OFFICER,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            SurveyMembership.objects.filter(
                survey=self.survey,
                user=target,
                role=SurveyMembership.Role.FIELD_OFFICER,
                is_active=True,
            ).exists()
        )

    def test_analyst_cannot_manage_survey_memberships(self):
        target = User.objects.create_user(username="unassigned-user", password="test-password")
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=target,
            role=OrganizationMembership.Role.FIELD_OFFICER,
        )

        response = self.client.post(
            "/api/survey-memberships/",
            {
                "survey": self.survey.pk,
                "user": target.pk,
                "role": SurveyMembership.Role.FIELD_OFFICER,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 403)


class QuestionnaireVersioningTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="manager", password="test-password")
        self.organization = Organization.objects.create(
            name="Versioning Org",
            slug="versioning-org",
        )
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=self.user,
            role=OrganizationMembership.Role.ADMIN,
        )
        self.survey = Survey.objects.create(
            name="Versioned survey",
            organization=self.organization,
        )
        self.questionnaire = Questionnaire.objects.create(
            survey=self.survey,
            title="Baseline questionnaire",
            status=Questionnaire.Status.PUBLISHED,
        )
        self.section = QuestionnaireSection.objects.create(
            questionnaire=self.questionnaire,
            title="Household",
        )
        self.question = Question.objects.create(
            section=self.section,
            label="Household size",
            question_type=Question.QuestionType.NUMBER,
            required=True,
        )
        SurveyMembership.objects.create(
            survey=self.survey,
            user=self.user,
            role=SurveyMembership.Role.MANAGER,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_published_questionnaires_cannot_be_modified_or_deleted(self):
        update_response = self.client.patch(
            f"/api/questionnaires/{self.questionnaire.pk}/",
            {"title": "Changed title"},
            format="json",
        )
        question_response = self.client.patch(
            f"/api/questions/{self.question.pk}/",
            {"label": "Changed question"},
            format="json",
        )
        section_response = self.client.patch(
            f"/api/questionnaire-sections/{self.section.pk}/",
            {"title": "Changed section"},
            format="json",
        )
        section_delete_response = self.client.delete(
            f"/api/questionnaire-sections/{self.section.pk}/"
        )
        questionnaire_delete_response = self.client.delete(
            f"/api/questionnaires/{self.questionnaire.pk}/"
        )

        self.assertEqual(update_response.status_code, 400)
        self.assertEqual(question_response.status_code, 400)
        self.assertEqual(section_response.status_code, 400)
        self.assertEqual(section_delete_response.status_code, 400)
        self.assertEqual(questionnaire_delete_response.status_code, 400)
        self.questionnaire.refresh_from_db()
        self.question.refresh_from_db()
        self.assertEqual(self.questionnaire.title, "Baseline questionnaire")
        self.assertEqual(self.question.label, "Household size")

    def test_new_version_is_linked_and_editable_without_changing_published_source(self):
        response = self.client.post(
            f"/api/questionnaires/{self.questionnaire.pk}/create-version/",
            {
                "title": "Updated questionnaire",
                "description": "Revised questions",
                "sections": [
                    {
                        "title": "Household",
                        "questions": [
                            {
                                "label": "Number of household members",
                                "question_type": Question.QuestionType.NUMBER,
                                "required": True,
                                "options": [],
                            }
                        ],
                    }
                ],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        version = Questionnaire.objects.get(pk=response.data["id"])
        self.assertEqual(response.data["version_number"], 2)
        self.assertEqual(response.data["previous_version"], self.questionnaire.pk)
        self.assertEqual(version.status, Questionnaire.Status.DRAFT)
        self.assertEqual(
            version.sections.get().questions.get().label,
            "Number of household members",
        )
        self.assertEqual(
            self.questionnaire.sections.get().questions.get().label,
            "Household size",
        )

        edit_response = self.client.patch(
            f"/api/questionnaires/{version.pk}/",
            {"description": "Draft edits are allowed"},
            format="json",
        )
        self.assertEqual(edit_response.status_code, 200)

        duplicate_response = self.client.post(
            f"/api/questionnaires/{self.questionnaire.pk}/create-version/",
            {"title": "Another version"},
            format="json",
        )
        self.assertEqual(duplicate_response.status_code, 400)

    def test_new_version_defaults_to_a_copy_of_source_structure(self):
        response = self.client.post(
            f"/api/questionnaires/{self.questionnaire.pk}/create-version/",
            {},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        version = Questionnaire.objects.get(pk=response.data["id"])
        self.assertEqual(version.title, self.questionnaire.title)
        self.assertEqual(version.description, self.questionnaire.description)
        self.assertEqual(version.version_number, self.questionnaire.version_number + 1)
        self.assertEqual(
            version.sections.get().questions.get().label,
            self.questionnaire.sections.get().questions.get().label,
        )

    def test_numeric_validation_limits_must_be_ordered(self):
        response = self.client.post(
            "/api/questionnaires/",
            {
                "survey": self.survey.pk,
                "title": "Invalid limits",
                "sections": [
                    {
                        "title": "Section",
                        "questions": [
                            {
                                "label": "Invalid range",
                                "question_type": Question.QuestionType.NUMBER,
                                "min_value": 10,
                                "max_value": 1,
                            }
                        ],
                    }
                ],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_display_conditions_require_an_earlier_supported_question(self):
        source_key = str(uuid.uuid4())
        cases = [
            {
                "name": "missing source",
                "questions": [
                    {
                        "label": "Conditional",
                        "question_type": Question.QuestionType.NUMBER,
                        "display_source_key": str(uuid.uuid4()),
                        "display_operator": Question.DisplayOperator.EQUALS,
                        "display_value": 1,
                    }
                ],
            },
            {
                "name": "later source",
                "questions": [
                    {
                        "label": "Conditional",
                        "question_type": Question.QuestionType.NUMBER,
                        "display_source_key": source_key,
                        "display_operator": Question.DisplayOperator.EQUALS,
                        "display_value": 1,
                        "order": 0,
                    },
                    {
                        "label": "Source",
                        "question_key": source_key,
                        "question_type": Question.QuestionType.NUMBER,
                        "order": 1,
                    },
                ],
            },
            {
                "name": "unsupported source type",
                "questions": [
                    {
                        "label": "Date source",
                        "question_type": Question.QuestionType.DATE,
                    },
                    {
                        "label": "Conditional",
                        "question_type": Question.QuestionType.NUMBER,
                        "display_source_key": source_key,
                        "display_operator": Question.DisplayOperator.EQUALS,
                        "display_value": "2025-01-01",
                        "order": 1,
                    },
                ],
            },
        ]
        cases[-1]["questions"][0]["question_key"] = source_key

        for case in cases:
            with self.subTest(case=case["name"]):
                response = self.client.post(
                    "/api/questionnaires/",
                    {
                        "survey": self.survey.pk,
                        "title": f"Invalid condition - {case['name']}",
                        "sections": [
                            {
                                "title": "Section",
                                "questions": case["questions"],
                            }
                        ],
                    },
                    format="json",
                )

                self.assertEqual(response.status_code, 400)
