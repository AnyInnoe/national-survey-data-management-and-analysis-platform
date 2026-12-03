import json
from json import JSONDecodeError

from django.contrib.auth import authenticate, get_user_model, login, logout
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST

from .serializers import UserRoleField


User = get_user_model()


def _user_payload(user):
    return {
        "id": user.pk,
        "username": user.get_username(),
        "full_name": user.get_full_name().strip() or user.get_username(),
        "email": user.email,
        "role": UserRoleField().to_representation(user),
    }


@ensure_csrf_cookie
@require_GET
def csrf_cookie_view(request):
    return JsonResponse({"csrf_token": get_token(request)})


@csrf_protect
@require_POST
def login_view(request):
    try:
        payload = json.loads(request.body)
    except (JSONDecodeError, UnicodeDecodeError):
        return JsonResponse({"detail": "Request body must be valid JSON."}, status=400)

    if not isinstance(payload, dict):
        return JsonResponse({"detail": "Request body must be a JSON object."}, status=400)

    username = payload.get("username")
    password = payload.get("password")
    if not isinstance(username, str) or not isinstance(password, str):
        return JsonResponse({"detail": "Username and password are required."}, status=400)

    user = authenticate(request, username=username, password=password)
    if user is None:
        return JsonResponse({"detail": "Invalid username or password."}, status=400)

    login(request, user)
    return JsonResponse({"user": _user_payload(user)})


@csrf_protect
@require_POST
def logout_view(request):
    if not request.user.is_authenticated:
        return JsonResponse({"detail": "Authentication credentials were not provided."}, status=401)

    logout(request)
    return JsonResponse({"detail": "Logged out successfully."})


@require_GET
def current_user_view(request):
    if not request.user.is_authenticated:
        return JsonResponse({"detail": "Authentication credentials were not provided."}, status=401)

    return JsonResponse(_user_payload(request.user))
