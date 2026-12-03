import { useCallback, useEffect, useState } from "react";
import api, { errorMessage } from "./api.js";

const emptyStats = {
  total_projects: 0,
  active_projects: 0,
  total_tasks: 0,
  completed_tasks: 0,
  pending_tasks: 0,
};

function App() {
  const [authenticated, setAuthenticated] = useState(Boolean(localStorage.getItem("access")));
  const [registering, setRegistering] = useState(false);
  const [projects, setProjects] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [stats, setStats] = useState(emptyStats);
  const [selectedProject, setSelectedProject] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [taskPage, setTaskPage] = useState(null);
  const [taskQuery, setTaskQuery] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadWorkspace = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    setError("");
    try {
      const [projectResponse, dashboardResponse, userResponse] = await Promise.all([
        api.get("/projects/"),
        api.get("/dashboard/"),
        api.get("/auth/me/"),
      ]);
      setProjects(projectResponse.data.results);
      setStats(dashboardResponse.data);
      setCurrentUser(userResponse.data);
    } catch (requestError) {
      setError(errorMessage(requestError));
      if (requestError.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        setAuthenticated(false);
      }
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  async function loadTasks(project, query = {}) {
    setSelectedProject(project);
    setTaskQuery(query);
    setError("");
    setLoading(true);
    try {
      const response = await api.get("/tasks/", {
        params: {
          project_id: project.id,
          page_size: 10,
          ...query,
        },
      });
      setTasks(response.data.results);
      setTaskPage(response.data);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function updateProject(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const response = await api.patch(`/projects/${selectedProject.id}/`, {
        name: form.get("name"),
        description: form.get("description"),
      });
      setSelectedProject(response.data);
      setProjects((current) => current.map((project) => project.id === response.data.id ? response.data : project));
      setNotice("Project updated.");
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  async function deleteProject() {
    if (!window.confirm(`Delete "${selectedProject.name}" and all its tasks?`)) return;
    try {
      await api.delete(`/projects/${selectedProject.id}/`);
      setSelectedProject(null);
      setTasks([]);
      setTaskPage(null);
      setNotice("Project deleted.");
      await loadWorkspace();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  async function signIn(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setLoading(true);
    try {
      if (registering) {
        await api.post("/auth/register/", {
          username: form.get("username"),
          email: form.get("email"),
          password: form.get("password"),
        });
      }
      const response = await api.post("/auth/token/", {
        username: form.get("username"),
        password: form.get("password"),
      });
      localStorage.setItem("access", response.data.access);
      localStorage.setItem("refresh", response.data.refresh);
      setAuthenticated(true);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    try {
      const refresh = localStorage.getItem("refresh");
      if (refresh) await api.post("/auth/logout/", { refresh });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      localStorage.removeItem("access");
      localStorage.removeItem("refresh");
      setAuthenticated(false);
      setSelectedProject(null);
      setNotice("");
    }
  }

  async function createProject(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await api.post("/projects/", {
        name: form.get("name"),
        description: form.get("description"),
      });
      formElement.reset();
      setNotice("Project created.");
      await loadWorkspace();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  async function createTask(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await api.post("/tasks/", {
        project_id: selectedProject.id,
        title: form.get("title"),
        description: form.get("description"),
        priority: form.get("priority"),
        assignee_id: form.get("assignee_id") || null,
        due_date: form.get("due_date") || null,
      });
      formElement.reset();
      setNotice("Task created.");
      await loadTasks(selectedProject, taskQuery);
      await loadWorkspace();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  async function updateTask(task, values, query = taskQuery) {
    try {
      await api.patch(`/tasks/${task.id}/`, values);
      setNotice(values.status ? "Task status updated." : "Task updated.");
      await loadTasks(selectedProject, query);
      await loadWorkspace();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  async function deleteTask(task, query = taskQuery) {
    try {
      await api.delete(`/tasks/${task.id}/`);
      setNotice("Task deleted.");
      await loadTasks(selectedProject, query);
      await loadWorkspace();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  async function addMember(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await api.post(`/projects/${selectedProject.id}/members/`, {
        email: form.get("email"),
      });
      formElement.reset();
      setNotice("Project member added.");
      const response = await api.get(`/projects/${selectedProject.id}/`);
      setSelectedProject(response.data);
      setProjects((current) => current.map((project) => project.id === response.data.id ? response.data : project));
      await loadTasks(response.data, taskQuery);
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  async function removeMember(userId) {
    try {
      await api.delete(`/projects/${selectedProject.id}/members/${userId}/`);
      const response = await api.get(`/projects/${selectedProject.id}/`);
      setSelectedProject(response.data);
      setProjects((current) => current.map((project) => project.id === response.data.id ? response.data : project));
      setNotice("Project member removed.");
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  if (!authenticated) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="brand-mark">O</div>
          <p className="eyebrow">ORBIT WORKSPACE</p>
          <h1>{registering ? "Create your account" : "Welcome back"}</h1>
          <p className="muted">Plan work clearly. Keep your team moving.</p>
          {error && <div className="alert error">{error}</div>}
          <form onSubmit={signIn} className="stack">
            <label>
              Username
              <input name="username" required autoComplete="username" />
            </label>
            {registering && (
              <label>
                Email
                <input name="email" type="email" required autoComplete="email" />
              </label>
            )}
            <label>
              Password
              <input name="password" type="password" required minLength="8" autoComplete={registering ? "new-password" : "current-password"} />
            </label>
            <button className="primary full" disabled={loading}>
              {loading ? "Please wait..." : registering ? "Create account" : "Sign in"}
            </button>
          </form>
          <button className="text-button" onClick={() => { setRegistering(!registering); setError(""); }}>
            {registering ? "Already have an account? Sign in" : "New to Orbit? Create an account"}
          </button>
        </section>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark small">O</span><strong>orbit</strong></div>
        <p className="eyebrow side-label">WORKSPACE</p>
        <button className={`nav-item ${!selectedProject ? "active" : ""}`} onClick={() => setSelectedProject(null)}>
          <span>▦</span> Overview
        </button>
        <div className="side-heading">YOUR PROJECTS</div>
        <div className="project-nav">
          {projects.map((project) => (
            <button key={project.id} className={`nav-item ${selectedProject?.id === project.id ? "active" : ""}`} onClick={() => loadTasks(project)}>
              <span className="project-dot">{project.name.charAt(0).toUpperCase()}</span>
              <span className="truncate">{project.name}</span>
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="user-chip"><div className="avatar">{currentUser?.username?.charAt(0).toUpperCase() || "U"}</div><div><strong>{currentUser?.username || "Workspace user"}</strong><small>Team member</small></div></div>
          <button className="nav-item signout" onClick={signOut}>↪ <span>Sign out</span></button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div><p className="eyebrow">MONDAY, LET'S GET THINGS DONE</p><h1>{selectedProject ? selectedProject.name : "Your workspace"}</h1></div>
          <button className="secondary" onClick={loadWorkspace}>↻ <span>Refresh</span></button>
        </header>
        <div className="content">
          {error && <div className="alert error">{error}<button onClick={() => setError("")}>×</button></div>}
          {notice && <div className="alert success">{notice}<button onClick={() => setNotice("")}>×</button></div>}
          {loading && <div className="loading"><span className="spinner" /> Loading workspace...</div>}

          {!selectedProject ? (
            <>
              <section className="welcome-panel">
                <div><p className="eyebrow">WORK OVERVIEW</p><h2>A little progress adds up.</h2><p>Here’s what’s happening across your projects.</p></div>
                <div className="welcome-art" aria-hidden="true">✦</div>
              </section>
              <section className="stat-grid">
                <StatCard label="Total projects" value={stats.total_projects} icon="◫" tone="blue" />
                <StatCard label="Active projects" value={stats.active_projects} icon="◉" tone="purple" />
                <StatCard label="Total tasks" value={stats.total_tasks} icon="☷" tone="orange" />
                <StatCard label="Completed tasks" value={stats.completed_tasks} icon="✓" tone="green" />
                <StatCard label="Pending tasks" value={stats.pending_tasks} icon="◷" tone="pink" />
              </section>
              <section className="section-heading"><div><p className="eyebrow">YOUR WORK</p><h2>Projects</h2></div></section>
              <form className="create-form project-form" onSubmit={createProject}>
                <input name="name" placeholder="New project name" maxLength="150" required aria-label="New project name" />
                <input name="description" placeholder="Short description (optional)" aria-label="Project description" />
                <button className="primary" disabled={loading}>＋ Create project</button>
              </form>
              {projects.length === 0 && !loading ? (
                <EmptyState title="No projects yet" text="Create a project to organize your team's work." />
              ) : (
                <div className="project-grid">
                  {projects.map((project) => (
                    <button className="project-card" key={project.id} onClick={() => loadTasks(project)}>
                      <div className="project-card-top"><span className="project-icon">{project.name.slice(0, 1).toUpperCase()}</span><span className={`status-pill ${project.is_active ? "active-pill" : ""}`}>{project.is_active ? "Active" : "Paused"}</span></div>
                      <h3>{project.name}</h3><p>{project.description || "No description yet."}</p>
                      <div className="project-meta"><span>◉ {project.members.length} members</span><span>Open project →</span></div>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <ProjectTasks key={selectedProject.id} project={selectedProject} tasks={tasks} page={taskPage} query={taskQuery} currentUser={currentUser} onQuery={(query) => loadTasks(selectedProject, query)} onCreate={createTask} onUpdate={updateTask} onDelete={deleteTask} onUpdateProject={updateProject} onDeleteProject={deleteProject} onAddMember={addMember} onRemoveMember={removeMember} />
          )}
        </div>
      </main>
    </div>
  );
}

function StatCard({ label, value, icon, tone }) {
  return <article className="stat-card"><span className={`stat-icon ${tone}`}>{icon}</span><div><p>{label}</p><strong>{value}</strong></div></article>;
}

function ProjectTasks({ project, tasks, page, query, currentUser, onQuery, onCreate, onUpdate, onDelete, onUpdateProject, onDeleteProject, onAddMember, onRemoveMember }) {
  const [editingTask, setEditingTask] = useState(null);
  const [editingProject, setEditingProject] = useState(false);
  const isOwner = currentUser?.id === project.owner.id;
  const canEditTask = (task) => currentUser?.id === task.creator.id || currentUser?.id === task.assignee?.id;
  const searchTasks = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onQuery({ ...query, search: form.get("search"), page: 1 });
  };
  return (
    <>
      <div className="project-detail-head">
        <div><p className="eyebrow">PROJECT DETAILS</p><p className="muted">{project.description || "No description provided."}</p></div>
        <div className="project-detail-actions"><span className="status-pill active-pill">{project.members.length} members</span>{isOwner && <><button className="secondary" onClick={() => setEditingProject(!editingProject)}>Edit project</button><button className="secondary danger-button" onClick={onDeleteProject}>Delete</button></>}</div>
      </div>
      {editingProject && <form className="create-form project-edit-form" onSubmit={(event) => { onUpdateProject(event); setEditingProject(false); }}>
        <input name="name" defaultValue={project.name} required maxLength="150" aria-label="Project name" />
        <input name="description" defaultValue={project.description} aria-label="Project description" />
        <button className="primary">Save changes</button><button type="button" className="secondary" onClick={() => setEditingProject(false)}>Cancel</button>
      </form>}
      {isOwner && <section className="members-panel">
        <div><p className="eyebrow">TEAM</p><div className="member-list">{project.members.map((member) => <span className="member-chip" key={member.id}>{member.username}{member.id !== project.owner.id && <button type="button" onClick={() => onRemoveMember(member.id)} aria-label={`Remove ${member.username}`}>×</button>}</span>)}</div></div>
        <form className="member-form" onSubmit={onAddMember}><input name="email" type="email" required placeholder="Add member by email" aria-label="Member email" /><button className="secondary">＋ Add</button></form>
      </section>}
      <div className="section-heading task-heading"><div><p className="eyebrow">PROJECT BOARD</p><h2>Tasks <span className="count-badge">{page?.count ?? 0}</span></h2></div>
        <div className="task-filters">
          <select value={query.status || ""} onChange={(event) => onQuery({ ...query, status: event.target.value, page: 1 })} aria-label="Filter tasks by status"><option value="">All statuses</option><option value="todo">Todo</option><option value="in_progress">In Progress</option><option value="completed">Completed</option></select>
          <select value={query.priority || ""} onChange={(event) => onQuery({ ...query, priority: event.target.value, page: 1 })} aria-label="Filter tasks by priority"><option value="">All priorities</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select>
        </div>
      </div>
      <form className="task-search" onSubmit={searchTasks}><input name="search" defaultValue={query.search || ""} placeholder="Search task titles and descriptions" aria-label="Search tasks" /><button className="secondary">Search</button></form>
      <form className="create-form task-form" onSubmit={onCreate}>
        <input name="title" placeholder="Task title" maxLength="200" required aria-label="Task title" />
        <input name="description" placeholder="Description" required aria-label="Task description" />
        <select name="priority" defaultValue="medium" aria-label="Task priority"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select>
        <select name="assignee_id" defaultValue="" aria-label="Assign task"><option value="">Unassigned</option>{project.members.map((member) => <option value={member.id} key={member.id}>{member.username}</option>)}</select>
        <input name="due_date" type="date" aria-label="Due date" />
        <button className="primary">＋ Add task</button>
      </form>
      {tasks.length === 0 ? <EmptyState title={page?.count ? "No tasks match" : "No tasks in this project"} text={page?.count ? "Try a different search or filter." : "Add a task to get this project moving."} /> : (
        <div className="task-list">
          {tasks.map((task) => editingTask === task.id ? <TaskEditForm key={task.id} task={task} members={project.members} onCancel={() => setEditingTask(null)} onSave={(values) => { onUpdate(task, values); setEditingTask(null); }} /> : <article className="task-row" key={task.id}>
            <div className={`task-check ${task.status === "completed" ? "checked" : ""}`}>{task.status === "completed" ? "✓" : ""}</div>
            <div className="task-main"><h3>{task.title}</h3><p>{task.description}</p><div className="task-meta"><span className={`priority ${task.priority}`}>{task.priority}</span>{task.assignee && <span>Assigned to {task.assignee.username}</span>}{task.due_date && <span>Due {task.due_date}</span>}<span>Updated {new Date(task.updated_at).toLocaleDateString()}</span></div></div>
            {canEditTask(task) && <><select value={task.status} onChange={(event) => onUpdate(task, { status: event.target.value })} aria-label={`Status for ${task.title}`}><option value="todo">Todo</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select><button className="icon-button" onClick={() => setEditingTask(task.id)} title="Edit task" aria-label={`Edit ${task.title}`}>✎</button></>}
            {task.status === "todo" && isOwner && <button className="icon-button danger-text" onClick={() => onDelete(task)} title="Delete task" aria-label={`Delete ${task.title}`}>×</button>}
          </article>)}
        </div>
      )}
      {page?.count > 10 && <div className="pagination"><button className="secondary" disabled={!page.previous} onClick={() => onQuery({ ...query, page: Math.max(1, Number(query.page || 1) - 1) })}>← Previous</button><span>Page {query.page || 1} of {Math.ceil(page.count / 10)}</span><button className="secondary" disabled={!page.next} onClick={() => onQuery({ ...query, page: Number(query.page || 1) + 1 })}>Next →</button></div>}
    </>
  );
}

function TaskEditForm({ task, members, onCancel, onSave }) {
  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({
      title: form.get("title"),
      description: form.get("description"),
      priority: form.get("priority"),
      assignee_id: form.get("assignee_id") || null,
      due_date: form.get("due_date") || null,
    });
  }
  return <form className="task-edit-form" onSubmit={submit}>
    <input name="title" defaultValue={task.title} required maxLength="200" aria-label="Task title" />
    <textarea name="description" defaultValue={task.description} required aria-label="Task description" />
    <div><select name="priority" defaultValue={task.priority} aria-label="Task priority"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select>
      <select name="assignee_id" defaultValue={task.assignee?.id || ""} aria-label="Task assignee"><option value="">Unassigned</option>{members.map((member) => <option key={member.id} value={member.id}>{member.username}</option>)}</select>
      <input name="due_date" type="date" defaultValue={task.due_date || ""} aria-label="Due date" /></div>
    <footer><button className="primary">Save task</button><button type="button" className="secondary" onClick={onCancel}>Cancel</button></footer>
  </form>;
}

function EmptyState({ title, text }) {
  return <div className="empty-state"><div className="empty-icon">✦</div><h3>{title}</h3><p>{text}</p></div>;
}

export default App;
