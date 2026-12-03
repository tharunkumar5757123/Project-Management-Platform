from rest_framework.exceptions import PermissionDenied

from .models import Project, Task


def visible_projects(user):
    if not user or not user.is_authenticated:
        return Project.objects.none()
    return Project.objects.filter(members=user)


def visible_tasks(user):
    return Task.objects.filter(project__in=visible_projects(user))


def authorize(user, action, resource):
    """Central policy decision point. Business endpoints call this for access decisions."""
    if not user or not user.is_authenticated:
        return False

    if action == "project.create":
        return True
    if isinstance(resource, Project):
        if action == "project.view":
            return resource.members.filter(pk=user.pk).exists()
        if action in {"project.update", "project.delete", "project.manage_members"}:
            return resource.owner_id == user.pk
        if action == "task.create":
            return resource.members.filter(pk=user.pk).exists()
    if isinstance(resource, Task):
        if action == "task.view":
            return resource.project.members.filter(pk=user.pk).exists()
        if action == "task.update":
            return resource.creator_id == user.pk or resource.assignee_id == user.pk
        if action == "task.delete":
            return (
                resource.status == Task.Status.TODO
                and resource.project.owner_id == user.pk
            )
        if action == "task.complete":
            return (
                resource.project.members.filter(pk=user.pk).exists()
                and bool(resource.assignee_id)
                and bool(resource.title.strip())
                and bool(resource.description.strip())
            )
    return False


def require_authorized(user, action, resource):
    if not authorize(user, action, resource):
        raise PermissionDenied("You are not allowed to perform this action.")
