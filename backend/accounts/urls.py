from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .auth_views import csrf_cookie_view, current_user_view, login_view, logout_view
from .views import (
    AccountSettingsView,
    ChangePasswordView,
    OrganizationListView,
    OrganizationMembershipViewSet,
    UserAdminViewSet,
)

router = DefaultRouter()
router.register("organization-memberships", OrganizationMembershipViewSet, basename="organization-membership")
router.register("users", UserAdminViewSet, basename="user-admin")

urlpatterns = [
    path("auth/csrf/", csrf_cookie_view, name="auth-csrf"),
    path("auth/login/", login_view, name="auth-login"),
    path("auth/logout/", logout_view, name="auth-logout"),
    path("auth/me/", current_user_view, name="auth-current-user"),
    path("organizations/", OrganizationListView.as_view(), name="organization-list"),
    path("account/settings/", AccountSettingsView.as_view(), name="account-settings"),
    path("account/password/", ChangePasswordView.as_view(), name="account-password"),
    path("", include(router.urls)),
]
