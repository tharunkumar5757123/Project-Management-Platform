from django.contrib.auth import get_user_model
from rest_framework import serializers

from .models import Project, ProjectMembership, Task

User = get_user_model()


class UserSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "username", "email"]


class RegisterSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(required=True)
    password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = User
        fields = ["id", "username", "email", "password"]
        read_only_fields = ["id"]

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return value

    def create(self, validated_data):
        return User.objects.create_user(**validated_data)


class ProjectSerializer(serializers.ModelSerializer):
    owner = UserSummarySerializer(read_only=True)
    members = UserSummarySerializer(many=True, read_only=True)

    class Meta:
        model = Project
        fields = [
            "id",
            "name",
            "description",
            "owner",
            "members",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "owner", "members", "created_at", "updated_at"]


class AddMemberSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        try:
            self.user = User.objects.get(email__iexact=value)
        except User.DoesNotExist as exc:
            raise serializers.ValidationError("No user exists with this email.") from exc
        return value

    def save(self, **kwargs):
        return ProjectMembership.objects.get_or_create(
            project=self.context["project"], user=self.user
        )[0]


class TaskSerializer(serializers.ModelSerializer):
    creator = UserSummarySerializer(read_only=True)
    assignee = UserSummarySerializer(read_only=True)
    assignee_id = serializers.PrimaryKeyRelatedField(
        source="assignee",
        queryset=User.objects.all(),
        required=False,
        allow_null=True,
        write_only=True,
    )
    project_id = serializers.PrimaryKeyRelatedField(
        source="project", queryset=Project.objects.all(), write_only=True
    )

    class Meta:
        model = Task
        fields = [
            "id",
            "project",
            "project_id",
            "title",
            "description",
            "creator",
            "assignee",
            "assignee_id",
            "status",
            "priority",
            "due_date",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "project", "creator", "created_at", "updated_at"]

    def validate(self, attrs):
        project = attrs.get("project", getattr(self.instance, "project", None))
        if self.instance and project != self.instance.project:
            raise serializers.ValidationError(
                {"project_id": "A task cannot be moved to another project."}
            )
        assignee = attrs.get("assignee", getattr(self.instance, "assignee", None))
        if project and assignee and not project.members.filter(pk=assignee.pk).exists():
            raise serializers.ValidationError(
                {"assignee_id": "Assignee must be a member of this project."}
            )
        return attrs

    def validate_status(self, value):
        if value == Task.Status.COMPLETED:
            instance = self.instance
            assignee = self.initial_data.get(
                "assignee_id", instance.assignee_id if instance else None
            )
            title = self.initial_data.get("title", instance.title if instance else "")
            description = self.initial_data.get(
                "description", instance.description if instance else ""
            )
            if not assignee or not str(title).strip() or not str(description).strip():
                raise serializers.ValidationError(
                    "A task needs an assignee, title, and description before completion."
                )
        return value
