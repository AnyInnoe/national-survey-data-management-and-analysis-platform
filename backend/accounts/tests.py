from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from rest_framework.test import APIClient

from .models import AuditEvent, Organization, OrganizationMembership


User = get_user_model()


class AuthenticationEndpointTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="survey-user",
            password="Complex-test-password-2026!",
            first_name="Survey",
            last_name="User",
            email="survey@example.org",
        )
        self.client = Client(enforce_csrf_checks=True)

    def _csrf_token(self):
        response = self.client.get("/api/auth/csrf/")
        self.assertEqual(response.status_code, 200)
        return response.json()["csrf_token"]

    def test_login_requires_csrf_token(self):
        response = self.client.post(
            "/api/auth/login/",
            data={"username": self.user.username, "password": "Complex-test-password-2026!"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)

    def test_login_returns_identity_and_creates_session(self):
        csrf_token = self._csrf_token()

        response = self.client.post(
            "/api/auth/login/",
            data={"username": self.user.username, "password": "Complex-test-password-2026!"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["username"], self.user.username)
        self.assertEqual(response.json()["user"]["full_name"], "Survey User")
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)

    def test_invalid_credentials_do_not_create_session(self):
        csrf_token = self._csrf_token()

        response = self.client.post(
            "/api/auth/login/",
            data={"username": self.user.username, "password": "incorrect-password"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()["detail"],
            "Invalid username or password.",
        )
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        event = AuditEvent.objects.get(path="/api/auth/login/")
        self.assertEqual(event.method, "POST")
        self.assertEqual(event.status_code, 400)
        self.assertIsNone(event.actor)

    def test_logout_clears_session(self):
        csrf_token = self._csrf_token()
        self.client.post(
            "/api/auth/login/",
            data={"username": self.user.username, "password": "Complex-test-password-2026!"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        csrf_token = self._csrf_token()

        response = self.client.post(
            "/api/auth/logout/",
            data={},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)


class OrganizationEndpointTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="org-user", password="test-password")
        self.organization = Organization.objects.create(
            name="Member organization",
            slug="member-organization",
        )
        self.other_organization = Organization.objects.create(
            name="Unrelated organization",
            slug="unrelated-organization",
        )
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=self.user,
            role=OrganizationMembership.Role.SUPERVISOR,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_user_lists_only_active_organizations_they_belong_to(self):
        response = self.client.get("/api/organizations/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.data], [self.organization.pk])
        self.assertTrue(response.data[0]["can_create_surveys"])

    def test_supervisor_cannot_manage_organization_memberships(self):
        response = self.client.post(
            "/api/organization-memberships/",
            {
                "organization": self.organization.pk,
                "user": self.user.pk,
                "role": OrganizationMembership.Role.ANALYST,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 403)

    def test_organization_admin_can_add_an_active_member(self):
        admin = User.objects.create_user(username="org-admin", password="test-password")
        target = User.objects.create_user(username="org-member", password="test-password")
        OrganizationMembership.objects.create(
            organization=self.organization,
            user=admin,
            role=OrganizationMembership.Role.ADMIN,
        )
        client = APIClient()
        client.force_authenticate(admin)

        response = client.post(
            "/api/organization-memberships/",
            {
                "organization": self.organization.pk,
                "user": target.pk,
                "role": OrganizationMembership.Role.ANALYST,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            OrganizationMembership.objects.filter(
                organization=self.organization,
                user=target,
                role=OrganizationMembership.Role.ANALYST,
                is_active=True,
            ).exists()
        )
