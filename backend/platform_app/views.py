from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from django.db import transaction
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from .models import Project, ProjectMembership, Task
from .policies import require_authorized, visible_projects, visible_tasks
from .serializers import (
    AddMemberSerializer,
    ProjectSerializer,
    RegisterSerializer,
    TaskSerializer,
    UserSummarySerializer,
)

User = get_user_model()


class HealthView(APIView):
    permission_classes = [permissions.AllowAny]

    @extend_schema(
        responses=inline_serializer(
            name="HealthResponse", fields={"status": serializers.CharField()}
        )
    )
    def get(self, request):
        return Response({"status": "ok"})


class RegisterView(APIView):
    permission_classes = [permissions.AllowAny]

    @extend_schema(request=RegisterSerializer, responses={201: UserSummarySerializer})
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(
            {"id": user.pk, "username": user.username, "email": user.email},
            status=status.HTTP_201_CREATED,
        )


class LogoutView(APIView):
    @extend_schema(
        request=inline_serializer(
            name="LogoutRequest", fields={"refresh": serializers.CharField()}
        ),
        responses={204: None},
    )
    def post(self, request):
        raw_token = request.data.get("refresh")
        if not raw_token:
            raise ValidationError({"refresh": "This field is required."})
        try:
            token = RefreshToken(raw_token)
        except TokenError as exc:
            raise ValidationError({"refresh": "Invalid or expired refresh token."}) from exc
        if str(token.get("user_id")) != str(request.user.pk):
            raise PermissionDenied("Refresh token does not belong to the current user.")
        token.blacklist()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    @extend_schema(responses=UserSummarySerializer)
    def get(self, request):
        return Response(
            {"id": request.user.pk, "username": request.user.username, "email": request.user.email}
        )


class ProjectViewSet(viewsets.ModelViewSet):
    serializer_class = ProjectSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Project.objects.none()
        return (
            visible_projects(self.request.user)
            .select_related("owner")
            .prefetch_related("members")
            .distinct()
        )

    def retrieve(self, request, *args, **kwargs):
        project = self.get_object()
        require_authorized(request.user, "project.view", project)
        return super().retrieve(request, *args, **kwargs)

    def perform_create(self, serializer):
        require_authorized(self.request.user, "project.create", None)
        with transaction.atomic():
            project = serializer.save(owner=self.request.user)
            ProjectMembership.objects.create(project=project, user=self.request.user)

    def update(self, request, *args, **kwargs):
        project = self.get_object()
        require_authorized(request.user, "project.update", project)
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        project = self.get_object()
        require_authorized(request.user, "project.delete", project)
        return super().destroy(request, *args, **kwargs)

    @extend_schema(
        request=AddMemberSerializer,
        responses={
            201: inline_serializer(
                name="ProjectMemberAdded",
                fields={
                    "user_id": serializers.IntegerField(),
                    "project_id": serializers.IntegerField(),
                },
            )
        },
        methods=["POST"],
    )
    @extend_schema(
        request=None, responses=UserSummarySerializer(many=True), methods=["GET"]
    )
    @action(detail=True, methods=["post", "get"], url_path="members")
    def members(self, request, pk=None):
        project = self.get_object()
        if request.method == "GET":
            require_authorized(request.user, "project.view", project)
            return Response(UserSummarySerializer(project.members.all(), many=True).data)
        require_authorized(request.user, "project.manage_members", project)
        serializer = AddMemberSerializer(
            data=request.data, context={"project": project}
        )
        serializer.is_valid(raise_exception=True)
        membership = serializer.save()
        return Response(
            {"user_id": membership.user_id, "project_id": project.pk},
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        parameters=[
            OpenApiParameter("user_id", int, OpenApiParameter.PATH),
        ],
        responses={204: None},
    )
    @action(detail=True, methods=["delete"], url_path=r"members/(?P<user_id>[^/.]+)")
    def remove_member(self, request, pk=None, user_id=None):
        project = self.get_object()
        require_authorized(request.user, "project.manage_members", project)
        if str(project.owner_id) == str(user_id):
            raise ValidationError("The project owner cannot be removed from the project.")
        deleted, _ = ProjectMembership.objects.filter(
            project=project, user_id=user_id
        ).delete()
        if not deleted:
            return Response(status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TaskViewSet(viewsets.ModelViewSet):
    serializer_class = TaskSerializer
    filterset_fields = ["status", "priority", "project_id"]
    search_fields = ["title", "description"]
    ordering_fields = ["created_at", "updated_at", "due_date", "priority"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Task.objects.none()
        return (
            visible_tasks(self.request.user)
            .select_related("project", "creator", "assignee")
            .distinct()
        )

    def retrieve(self, request, *args, **kwargs):
        task = self.get_object()
        require_authorized(request.user, "task.view", task)
        return super().retrieve(request, *args, **kwargs)

    def perform_create(self, serializer):
        project = serializer.validated_data["project"]
        require_authorized(self.request.user, "task.create", project)
        assignee = serializer.validated_data.get("assignee")
        if assignee and not project.members.filter(pk=assignee.pk).exists():
            raise ValidationError({"assignee_id": "Assignee must be a project member."})
        serializer.save(creator=self.request.user)

    def authorize_update(self, request, task):
        require_authorized(request.user, "task.update", task)
        if request.data.get("status") == Task.Status.COMPLETED:
            require_authorized(request.user, "task.complete", task)

    def update(self, request, *args, **kwargs):
        task = self.get_object()
        self.authorize_update(request, task)
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        task = self.get_object()
        self.authorize_update(request, task)
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        task = self.get_object()
        require_authorized(request.user, "task.delete", task)
        return super().destroy(request, *args, **kwargs)


class DashboardView(APIView):
    @extend_schema(
        responses=inline_serializer(
            name="DashboardResponse",
            fields={
                "total_projects": serializers.IntegerField(),
                "active_projects": serializers.IntegerField(),
                "total_tasks": serializers.IntegerField(),
                "completed_tasks": serializers.IntegerField(),
                "pending_tasks": serializers.IntegerField(),
            },
        )
    )
    def get(self, request):
        projects = visible_projects(request.user).distinct()
        tasks = visible_tasks(request.user)
        totals = tasks.aggregate(
            total=Count("id"),
            completed=Count("id", filter=Q(status=Task.Status.COMPLETED)),
        )
        return Response(
            {
                "total_projects": projects.count(),
                "active_projects": projects.filter(is_active=True).count(),
                "total_tasks": totals["total"],
                "completed_tasks": totals["completed"],
                "pending_tasks": totals["total"] - totals["completed"],
            }
        )
