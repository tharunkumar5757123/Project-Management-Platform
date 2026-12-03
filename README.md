# Orbit Project Management

A lightweight project and task management platform built for the Full Stack Engineer assignment. The app combines a Django REST API with a responsive React client and a MySQL database.

## Features

- JWT registration, login, refresh, and logout (refresh-token blacklist).
- Member-scoped project visibility, owner-controlled project management and membership.
- Project tasks with assignment, status, priority, due date, search, filters, and pagination.
- Centralized policy-based authorization; no role-based permissions.
- Workspace dashboard statistics, responsive UI, validation, loading, empty, and error states.
- Docker Compose deployment, OpenAPI/Swagger documentation, and CI checks.

## Architecture

```text
React/Vite frontend (:8080)
          │ Bearer JWT / JSON
          ▼
Django REST Framework API (:8000)
  ├── platform_app/views.py       HTTP endpoints
  ├── platform_app/serializers.py Input/output validation
  ├── platform_app/policies.py    Central PBAC decision point
  └── platform_app/models.py      Project, membership, task entities
          │
          ▼
       MySQL 8.4
```

The API keeps authorization decisions in `authorize(user, action, resource)` and its `require_authorized` guard. Views invoke the policy layer but do not implement policy rules themselves. Projects and memberships use a normalized many-to-many relation with a uniqueness constraint; task indexes support common project/status/priority/assignee queries.

## Run with Docker

1. Copy `.env.example` to `.env` and replace the example secrets/passwords.
2. From the repository root, run:

   ```sh
   docker compose up --build
   ```

3. Open the client at `http://localhost:8080`. The API is at `http://localhost:8000/api/` and interactive Swagger documentation is at `http://localhost:8000/api/docs/`.

The backend runs migrations on startup. MySQL data is persisted in the `mysql_data` volume. Create an account through the client registration form.

## Local development

The recommended path is Docker Compose because it provisions the required MySQL database. Django automatically loads the repository-root `.env` for local commands. Direct local development defaults to SQLite, so it does not depend on a locally installed MySQL service:

- Backend: install `backend/requirements.txt`, then run `python manage.py migrate` and `python manage.py runserver` from `backend/`. For a local MySQL server instead, set `DJANGO_DB_ENGINE=mysql` and configure valid local MySQL credentials in `.env`. Compose explicitly overrides the database engine and host to use its MySQL service.
- Frontend: run `npm install` and `npm run dev` from `frontend/`; set `VITE_API_URL` to the backend API URL.

## Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `DJANGO_SECRET_KEY` | Django signing key; set a unique secret outside development | Development-only fallback |
| `DJANGO_DEBUG` | Django debug mode | `False` |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated allowed hostnames | `localhost,127.0.0.1,backend` |
| `MYSQL_DATABASE` | Database name | `project_management` |
| `MYSQL_USER` / `MYSQL_PASSWORD` | Application DB credentials | `app` / `app` |
| `MYSQL_ROOT_PASSWORD` | MySQL root password used by Compose | `root-change-me` |
| `MYSQL_HOST` / `MYSQL_PORT` | MySQL connection location | `db` / `3306` |
| `CORS_ALLOWED_ORIGINS` | Comma-separated browser origins | Compose config |
| `VITE_API_URL` | API base URL compiled into the client | `http://localhost:8000/api` |
| `LOG_LEVEL` | Python root log level | `INFO` |

Compose interpolates values from the root `.env` file. Do not commit it.

## API

All API routes use `/api/`; protected routes require `Authorization: Bearer <access-token>`.

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/auth/register/` | Register a user |
| `POST` | `/auth/token/` | Obtain access and refresh tokens |
| `POST` | `/auth/token/refresh/` | Rotate/refresh tokens |
| `POST` | `/auth/logout/` | Blacklist a refresh token |
| `GET` | `/auth/me/` | Current user |
| `GET` | `/dashboard/` | Project/task statistics |
| `GET, POST` | `/projects/` | List visible projects / create a project |
| `GET, PUT, PATCH, DELETE` | `/projects/{id}/` | Read or owner-manage a project |
| `GET, POST` | `/projects/{id}/members/` | List members / owner adds a member by email |
| `DELETE` | `/projects/{id}/members/{user_id}/` | Owner removes a member |
| `GET, POST` | `/tasks/` | List visible tasks / create a task |
| `GET, PUT, PATCH, DELETE` | `/tasks/{id}/` | Read or policy-manage a task |
| `GET` | `/schema/`, `/docs/` | OpenAPI schema and Swagger UI |

Task listing supports `search`, `status`, `priority`, `project_id`, `ordering`, `page`, and `page_size` query parameters. Responses use standard DRF pagination (`count`, `next`, `previous`, `results`). Task status values: `todo`, `in_progress`, `completed`; priorities: `low`, `medium`, `high`.

## Authorization policies

- Project visibility and task visibility require project membership.
- Only the project owner may update/delete the project or manage its members.
- Project members may create tasks.
- A task may be updated by its creator or assignee.
- A task may be deleted only while it is `todo`, and only by the project owner.
- Completion requires project membership, an assignee, title, and description.
- Assignees must be project members; a task cannot be moved between projects through task updates.

## Testing and CI

Backend tests cover project visibility, owner-only project updates, task visibility/editing, and task deletion policy. CI runs Django checks, backend tests/migration consistency checks against MySQL, and a production client build.

```sh
cd backend
DJANGO_DB_ENGINE=sqlite DJANGO_SECRET_KEY=local-test-secret-key-for-tests-at-least-32-bytes python manage.py test

cd ../frontend
npm install
npm run build
```

## Assumptions and trade-offs

- MySQL is used for the required relational production-style setup; Compose provisions MySQL 8.4.
- Refresh tokens are rotated and blacklisted at logout. Access tokens expire after 30 minutes.
- Membership administration is owner-only; the creator is automatically added as a project member.
- The client uses browser local storage for JWTs for assignment simplicity. A production deployment should prefer secure, HTTP-only cookies and enforce HTTPS.
- Configurable policy files and drag-and-drop are optional bonus features and are not included.
