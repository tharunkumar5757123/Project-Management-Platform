from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from .models import Project, ProjectMembership, Task

User = get_user_model()


class PlatformApiTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            username="owner", email="owner@example.com", password="StrongPass123!"
        )
        self.member = User.objects.create_user(
            username="member", email="member@example.com", password="StrongPass123!"
        )
        self.outsider = User.objects.create_user(
            username="outsider", email="outsider@example.com", password="StrongPass123!"
        )
        self.project = Project.objects.create(name="Roadmap", owner=self.owner)
        ProjectMembership.objects.create(project=self.project, user=self.owner)
        ProjectMembership.objects.create(project=self.project, user=self.member)
        self.client = APIClient()

    def authenticate(self, user):
        self.client.force_authenticate(user=user)

    def test_project_list_only_includes_member_projects(self):
        self.authenticate(self.outsider)
        response = self.client.get("/api/projects/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 0)

    def test_only_project_owner_can_update_project(self):
        self.authenticate(self.member)
        response = self.client.patch(
            f"/api/projects/{self.project.pk}/", {"name": "Changed"}, format="json"
        )
        self.assertEqual(response.status_code, 403)

    def test_task_creator_can_update_and_nonmember_cannot_view(self):
        task = Task.objects.create(
            project=self.project,
            title="Prepare demo",
            description="Create the demo flow",
            creator=self.member,
        )
        self.authenticate(self.member)
        response = self.client.patch(
            f"/api/tasks/{task.pk}/", {"priority": "high"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.authenticate(self.outsider)
        response = self.client.get(f"/api/tasks/{task.pk}/")
        self.assertEqual(response.status_code, 404)

    def test_task_delete_requires_todo_and_project_owner(self):
        task = Task.objects.create(
            project=self.project,
            title="Prepare demo",
            description="Create the demo flow",
            creator=self.member,
        )
        self.authenticate(self.owner)
        response = self.client.delete(f"/api/tasks/{task.pk}/")
        self.assertEqual(response.status_code, 204)

    def test_completion_requires_assignee_and_complete_task_information(self):
        task = Task.objects.create(
            project=self.project,
            title="Prepare demo",
            description="Create the demo flow",
            creator=self.member,
        )
        self.authenticate(self.member)
        response = self.client.patch(
            f"/api/tasks/{task.pk}/", {"status": "completed"}, format="json"
        )
        self.assertEqual(response.status_code, 403)

        response = self.client.patch(
            f"/api/tasks/{task.pk}/", {"assignee_id": self.member.pk}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        response = self.client.patch(
            f"/api/tasks/{task.pk}/", {"status": "completed"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "completed")

    def test_registration_hashes_password(self):
        response = self.client.post(
            "/api/auth/register/",
            {
                "username": "new-user",
                "email": "new@example.com",
                "password": "AnotherStrong123!",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        user = User.objects.get(username="new-user")
        self.assertTrue(user.check_password("AnotherStrong123!"))
        self.assertNotIn("password", response.data)

    def test_logout_only_blacklists_the_authenticated_users_refresh_token(self):
        owner_refresh = str(RefreshToken.for_user(self.owner))
        self.authenticate(self.member)
        response = self.client.post(
            "/api/auth/logout/", {"refresh": owner_refresh}, format="json"
        )
        self.assertEqual(response.status_code, 403)

        self.authenticate(self.owner)
        response = self.client.post(
            "/api/auth/logout/", {"refresh": owner_refresh}, format="json"
        )
        self.assertEqual(response.status_code, 204)
        response = self.client.post(
            "/api/auth/logout/", {"refresh": owner_refresh}, format="json"
        )
        self.assertEqual(response.status_code, 400)
