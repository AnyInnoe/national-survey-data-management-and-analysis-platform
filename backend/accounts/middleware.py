from .models import AuditEvent


class APIAuditMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)

        if request.path.startswith("/api/") and request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            user = getattr(request, "user", None)
            AuditEvent.objects.create(
                actor=user if getattr(user, "is_authenticated", False) else None,
                method=request.method,
                path=request.path[:500],
                status_code=response.status_code,
                ip_address=request.META.get("REMOTE_ADDR"),
            )

        return response
