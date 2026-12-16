import { useEffect, useState } from "react";
import { incidentApi } from "./api.js";

function idOf(value) {
  return value?._id ?? value?.id ?? value;
}

function editableTask(task) {
  return {
    title: task.title,
    description: task.description ?? "",
    status: task.status,
    assigneeId: task.assignee ? String(idOf(task.assignee)) : ""
  };
}

export default function InvestigationTaskList({ incident, user, refreshToken, onActivity }) {
  const [tasks, setTasks] = useState([]);
  const [values, setValues] = useState({ title: "", description: "", assigneeId: "" });
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canManage = user.role === "admin" ||
    (user.role === "responder" && incident.responders.some((entry) => String(idOf(entry.user)) === user.id));

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    incidentApi.listTasks(incident.incidentId, { signal: controller.signal })
      .then(({ tasks: loaded }) => {
        setTasks(loaded);
        setDrafts(Object.fromEntries(loaded.map((task) => [task._id, editableTask(task)])));
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [incident.incidentId, refreshToken]);

  async function refreshTasks() {
    const { tasks: loaded } = await incidentApi.listTasks(incident.incidentId);
    setTasks(loaded);
    setDrafts(Object.fromEntries(loaded.map((task) => [task._id, editableTask(task)])));
    onActivity();
  }

  async function createTask(event) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      await incidentApi.createTask(incident.incidentId, values);
      setValues({ title: "", description: "", assigneeId: "" });
      await refreshTasks();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateTask(event, taskId) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      await incidentApi.updateTask(incident.incidentId, taskId, drafts[taskId]);
      await refreshTasks();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function updateDraft(taskId, event) {
    setDrafts((current) => ({
      ...current,
      [taskId]: { ...current[taskId], [event.target.name]: event.target.value }
    }));
  }

  return (
    <section className="panel detail-card incident-detail-card">
      <div className="panel-header">
        <div><p className="section-kicker">INVESTIGATION</p><h2>Tasks</h2></div>
        <span className="count-pill">{tasks.length}</span>
      </div>
      {error && <div className="error-alert global-alert" role="alert">{error}</div>}
      {loading ? <p className="muted">Loading tasks…</p> : tasks.length === 0 ? (
        <p className="muted quiet-empty">No investigation tasks yet.</p>
      ) : (
        <div className="incident-task-list">
          {tasks.map((task) => (
            <form className="incident-task" key={task._id} onSubmit={(event) => updateTask(event, task._id)}>
              {canManage ? (
                <>
                  <div className="form-grid">
                    <label className="form-field">
                      <span>Task</span>
                      <input name="title" value={drafts[task._id]?.title ?? ""} onChange={(event) => updateDraft(task._id, event)} maxLength={200} required />
                    </label>
                    <label className="form-field">
                      <span>Status</span>
                      <select name="status" value={drafts[task._id]?.status ?? task.status} onChange={(event) => updateDraft(task._id, event)}>
                        <option value="pending">Pending</option>
                        <option value="in-progress">In progress</option>
                        <option value="completed">Completed</option>
                      </select>
                    </label>
                    <label className="form-field full-width">
                      <span>Description</span>
                      <textarea name="description" value={drafts[task._id]?.description ?? ""} onChange={(event) => updateDraft(task._id, event)} rows={2} maxLength={5000} />
                    </label>
                    <label className="form-field">
                      <span>Assigned responder</span>
                      <select name="assigneeId" value={drafts[task._id]?.assigneeId ?? ""} onChange={(event) => updateDraft(task._id, event)}>
                        <option value="">Unassigned</option>
                        {incident.responders.map((responder) => (
                          <option key={idOf(responder.user)} value={idOf(responder.user)}>{responder.name}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <button className="button button-quiet" type="submit" disabled={saving}>Save task</button>
                </>
              ) : (
                <div className="incident-task-readonly">
                  <strong>{task.title}</strong>
                  <span className={`task-status task-status-${task.status}`}>{task.status.replace("-", " ")}</span>
                  {task.description && <p>{task.description}</p>}
                  <small>{task.assigneeName ? `Assigned to ${task.assigneeName}` : "Unassigned"}</small>
                </div>
              )}
            </form>
          ))}
        </div>
      )}
      {canManage && (
        <form className="incident-task-create" onSubmit={createTask}>
          <h3>Add investigation task</h3>
          <div className="form-grid">
            <label className="form-field">
              <span>Task title</span>
              <input value={values.title} onChange={(event) => setValues((current) => ({ ...current, title: event.target.value }))} maxLength={200} required />
            </label>
            <label className="form-field">
              <span>Assign responder</span>
              <select value={values.assigneeId} onChange={(event) => setValues((current) => ({ ...current, assigneeId: event.target.value }))}>
                <option value="">Unassigned</option>
                {incident.responders.map((responder) => (
                  <option key={idOf(responder.user)} value={idOf(responder.user)}>{responder.name}</option>
                ))}
              </select>
            </label>
            <label className="form-field full-width">
              <span>Description</span>
              <textarea value={values.description} onChange={(event) => setValues((current) => ({ ...current, description: event.target.value }))} rows={2} maxLength={5000} />
            </label>
          </div>
          <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Create task"}</button>
        </form>
      )}
    </section>
  );
}
