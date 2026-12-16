import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { bugApi } from "./api.js";
import ContextPackagePanel from "./ContextPackagePanel.jsx";

const transitions = {
  Open: ["Assigned"],
  Assigned: ["In Progress", "Reopened"],
  "In Progress": ["Fixed", "Reopened"],
  Fixed: ["Ready for QA", "Reopened"],
  "Ready for QA": ["Closed", "Reopened"],
  Closed: ["Reopened"],
  Reopened: ["Assigned", "In Progress"]
};

const developerTransitions = new Set(["In Progress", "Fixed", "Ready for QA", "Reopened"]);

function dateTime(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function evidenceReference(reference) {
  try {
    const url = new URL(reference);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return <a href={url.href} target="_blank" rel="noreferrer">{reference}</a>;
    }
  } catch {
    return <span>{reference}</span>;
  }
  return <span>{reference}</span>;
}

function editableValues(bug) {
  return {
    title: bug.title,
    description: bug.description,
    reproductionSteps: bug.reproductionSteps.join("\n"),
    expectedResult: bug.expectedResult,
    actualResult: bug.actualResult,
    severity: bug.severity,
    priority: bug.priority,
    evidenceReferences: bug.evidenceReferences.join("\n")
  };
}

function editPayload(form) {
  const values = Object.fromEntries(new FormData(form).entries());
  return {
    title: values.title.trim(),
    description: values.description.trim(),
    reproductionSteps: values.reproductionSteps.split(/\r?\n/).map((step) => step.trim()).filter(Boolean),
    expectedResult: values.expectedResult.trim(),
    actualResult: values.actualResult.trim(),
    severity: values.severity,
    priority: values.priority,
    evidenceReferences: values.evidenceReferences.split(/\r?\n/).map((reference) => reference.trim()).filter(Boolean)
  };
}

export default function BugDetailPage() {
  const { bugId } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const [bug, setBug] = useState(null);
  const [developers, setDevelopers] = useState([]);
  const [values, setValues] = useState(null);
  const [assigneeId, setAssigneeId] = useState("");
  const [nextStatus, setNextStatus] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(location.state?.success ?? "");

  const canEditReport = ["admin", "tester"].includes(user.role);
  const canAssign = canEditReport;
  const canAddNote = canEditReport ||
    (user.role === "developer" && bug?.assignee === user.id);
  const allowedStatuses = useMemo(() => {
    if (!bug) return [];
    const valid = transitions[bug.status] ?? [];
    if (user.role === "admin") return valid;
    if (user.role === "tester") return valid.filter((status) => ["Closed", "Reopened"].includes(status));
    if (user.role === "developer" && bug.assignee === user.id) {
      return valid.filter((status) => developerTransitions.has(status));
    }
    return [];
  }, [bug, user.id, user.role]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    bugApi.get(bugId, { signal: controller.signal })
      .then(({ bug: loadedBug }) => {
        setBug(loadedBug);
        setValues(editableValues(loadedBug));
        setAssigneeId(loadedBug.assignee ?? "");
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [bugId]);

  useEffect(() => {
    if (!canAssign) return undefined;
    let active = true;
    bugApi.developers()
      .then(({ developers: eligible }) => {
        if (active) setDevelopers(eligible);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [canAssign]);

  function updateField(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function perform(action, message) {
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const { bug: updated } = await action();
      setBug(updated);
      setValues(editableValues(updated));
      setAssigneeId(updated.assignee ?? "");
      setSuccess(message);
      setNote("");
      setNextStatus("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function saveReport(event) {
    event.preventDefault();
    const payload = editPayload(event.currentTarget);
    if (payload.reproductionSteps.length === 0) {
      setError("Add at least one non-empty reproduction step.");
      return;
    }
    if (payload.reproductionSteps.length > 50 || payload.evidenceReferences.length > 20) {
      setError("A report can have up to 50 reproduction steps and 20 evidence references.");
      return;
    }
    return perform(
      () => bugApi.update(bugId, payload),
      "Bug report details saved."
    );
  }

  function assignBug(event) {
    event.preventDefault();
    if (!assigneeId) {
      setError("Choose a developer to assign this bug.");
      return;
    }
    return perform(
      () => bugApi.assign(bugId, assigneeId),
      "Bug assignment updated."
    );
  }

  function updateStatus(event) {
    event.preventDefault();
    if (!nextStatus) return;
    return perform(
      () => bugApi.changeStatus(bugId, nextStatus),
      `Status changed to ${nextStatus}.`
    );
  }

  function addNote(event) {
    event.preventDefault();
    if (!note.trim()) {
      setError("Write a note before adding it to the investigation.");
      return;
    }
    return perform(
      () => bugApi.addNote(bugId, note.trim()),
      "Investigation note added."
    );
  }

  if (loading) {
    return <main className="page-container"><div className="state-card" role="status"><span className="loading-spinner" /> Loading bug details…</div></main>;
  }
  if (error && !bug) {
    return <main className="page-container"><div className="breadcrumbs"><Link to="/bugs">Bug reports</Link><span>/</span><span>Details</span></div><div className="state-card error-alert" role="alert"><strong>Couldn’t load this bug</strong><span>{error}</span><Link className="button button-quiet" to="/bugs">Back to BugTrail</Link></div></main>;
  }
  if (!bug || !values) return null;

  return (
    <main className="page-container">
      <div className="breadcrumbs"><Link to="/bugs">Bug reports</Link><span>/</span><span>{bug.bugId}</span></div>
      {success && <div className="success-alert global-alert" role="status">{success}</div>}
      {error && <div className="error-alert global-alert" role="alert">{error}</div>}
      <section className="detail-heading">
        <div>
          <div className="detail-id-row"><span className="bug-id">{bug.bugId}</span><span className={`status-badge status-${bug.status.toLowerCase().replaceAll(" ", "-")}`}>{bug.status}</span></div>
          <h1>{bug.title}</h1>
          <p className="page-subtitle">Reported by {bug.reporterName} · Updated {dateTime(bug.updatedAt)}</p>
        </div>
        <div className="detail-heading-actions">
          <Link className="button button-quiet" to="/bugs">Back to issues</Link>
        </div>
      </section>

      <div className="detail-layout">
        <div className="detail-main-column">
          <section className="panel detail-card">
            <div className="panel-header"><div><p className="section-kicker">BUG REPORT</p><h2>Issue details</h2></div></div>
            {canEditReport ? (
              <form className="bug-form compact-form" onSubmit={saveReport}>
                <div className="form-grid">
                  <label className="form-field full-width"><span>Title</span><input name="title" value={values.title} onChange={updateField} required maxLength={200} /></label>
                  <label className="form-field full-width"><span>Description</span><textarea name="description" value={values.description} onChange={updateField} required maxLength={10000} rows={4} /></label>
                  <label className="form-field"><span>Severity</span><select name="severity" value={values.severity} onChange={updateField}><option>Critical</option><option>High</option><option>Medium</option><option>Low</option></select></label>
                  <label className="form-field"><span>Priority</span><select name="priority" value={values.priority} onChange={updateField}><option>P1</option><option>P2</option><option>P3</option><option>P4</option></select></label>
                  <label className="form-field full-width"><span>Reproduction steps</span><textarea name="reproductionSteps" value={values.reproductionSteps} onChange={updateField} required rows={4} /></label>
                  <label className="form-field"><span>Expected result</span><textarea name="expectedResult" value={values.expectedResult} onChange={updateField} required maxLength={5000} rows={3} /></label>
                  <label className="form-field"><span>Actual result</span><textarea name="actualResult" value={values.actualResult} onChange={updateField} required maxLength={5000} rows={3} /></label>
                  <label className="form-field full-width"><span>Evidence references</span><textarea name="evidenceReferences" value={values.evidenceReferences} onChange={updateField} rows={2} placeholder="One reference per line" /></label>
                </div>
                <div className="inline-form-actions"><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : "Save report changes"}</button></div>
              </form>
            ) : (
              <div className="read-only-details">
                <p>{bug.description}</p>
                <div className="detail-facts"><span><small>Severity</small><strong>{bug.severity}</strong></span><span><small>Priority</small><strong>{bug.priority}</strong></span></div>
                <div className="read-only-field"><h3>Reproduction steps</h3><ol>{bug.reproductionSteps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}</ol></div>
                <div className="read-only-field"><h3>Expected result</h3><p>{bug.expectedResult}</p></div>
                <div className="read-only-field"><h3>Actual result</h3><p>{bug.actualResult}</p></div>
                {bug.evidenceReferences.length > 0 && <div className="read-only-field"><h3>Evidence references</h3><ul>{bug.evidenceReferences.map((reference) => <li key={reference}>{evidenceReference(reference)}</li>)}</ul></div>}
              </div>
            )}
          </section>

          <section className="panel detail-card notes-card">
            <div className="panel-header"><div><p className="section-kicker">INVESTIGATION</p><h2>Notes <span className="count-pill">{bug.investigationNotes.length}</span></h2></div></div>
            {canAddNote && (
              <form className="note-form" onSubmit={addNote}>
                <label className="form-field"><span>Add an investigation note</span><textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={5000} rows={3} placeholder="Capture findings, hypotheses or useful context…" /></label>
                <button className="button button-primary" disabled={saving || !note.trim()}>{saving ? "Adding…" : "Add note"}</button>
              </form>
            )}
            {bug.investigationNotes.length === 0 ? (
              <p className="muted quiet-empty">No investigation notes yet.</p>
            ) : (
              <div className="notes-list">
                {bug.investigationNotes.slice().reverse().map((entry) => (
                  <article className="note-entry" key={entry._id}>
                    <div className="note-avatar">{entry.authorName.slice(0, 1).toUpperCase()}</div>
                    <div><div className="entry-heading"><strong>{entry.authorName}</strong><time>{dateTime(entry.createdAt)}</time></div><p>{entry.body}</p></div>
                  </article>
                ))}
              </div>
            )}
          </section>
          <ContextPackagePanel bug={bug} user={user} />
        </div>

        <aside className="detail-side-column">
          <section className="panel side-card">
            <p className="section-kicker">WORKFLOW</p>
            <h2>Update status</h2>
            {allowedStatuses.length > 0 ? (
              <form className="stacked-form" onSubmit={updateStatus}>
                <label className="form-field"><span>Next status</span><select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)} required><option value="">Choose a transition</option>{allowedStatuses.map((status) => <option key={status}>{status}</option>)}</select></label>
                <button className="button button-primary" disabled={saving || !nextStatus}>{saving ? "Updating…" : "Update status"}</button>
              </form>
            ) : <p className="muted">No status transitions are available for your role.</p>}
          </section>

          <section className="panel side-card">
            <p className="section-kicker">OWNERSHIP</p>
            <h2>Assignee</h2>
            {canAssign ? (
              <form className="stacked-form" onSubmit={assignBug}>
                <label className="form-field"><span>Developer</span><select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}><option value="">Choose a developer</option>{developers.map((developer) => <option key={developer._id ?? developer.id} value={developer._id ?? developer.id}>{developer.name} · {developer.email}</option>)}</select></label>
                <button className="button button-secondary" disabled={saving || !assigneeId}>{saving ? "Assigning…" : bug.assignee ? "Change assignee" : "Assign bug"}</button>
              </form>
            ) : <p className="assignee-display">{bug.assigneeName ?? "Unassigned"}</p>}
            <div className="meta-row"><span>Reporter</span><strong>{bug.reporterName}</strong></div>
            <div className="meta-row"><span>Created</span><strong>{dateTime(bug.createdAt)}</strong></div>
          </section>

          <section className="panel side-card activity-card">
            <p className="section-kicker">HISTORY</p>
            <h2>Activity</h2>
            <ol className="activity-timeline">
              {bug.activity.slice().reverse().map((entry, index) => (
                <li className="activity-entry" key={entry._id ?? `${entry.type}-${index}`}>
                  <span className={`activity-dot activity-${entry.type}`} />
                  <div><strong>{entry.actorName}</strong><p>{entry.message}</p><time>{dateTime(entry.createdAt)}</time></div>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </main>
  );
}
