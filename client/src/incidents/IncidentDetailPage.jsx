import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import IncidentActivityTimeline from "./IncidentActivityTimeline.jsx";
import IncidentHandoverPanel from "./IncidentHandoverPanel.jsx";
import IncidentInvestigationUpdate from "./IncidentInvestigationUpdate.jsx";
import IncidentResolutionPanel from "./IncidentResolutionPanel.jsx";
import IncidentSeverityBadge from "./IncidentSeverityBadge.jsx";
import IncidentStatusBadge from "./IncidentStatusBadge.jsx";
import InvestigationTaskList from "./InvestigationTaskList.jsx";
import ResponderManager from "./ResponderManager.jsx";
import { incidentApi } from "./api.js";

const nextStatuses = {
  Open: ["Investigating"],
  Investigating: ["Mitigated"],
  Mitigated: [],
  Resolved: ["Closed"],
  Closed: []
};
const reopenableStatuses = new Set(["Mitigated", "Resolved", "Closed"]);

function dateTime(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function idOf(value) {
  return value?._id ?? value?.id ?? value;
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

function ContextSnapshot({ incident, user }) {
  const snapshot = incident.contextSnapshot;
  if (!snapshot) {
    return (
      <section className="panel detail-card incident-detail-card">
        <div className="panel-header"><div><p className="section-kicker">SOURCE</p><h2>Origin</h2></div></div>
        <p className="muted">This incident was created directly.</p>
      </section>
    );
  }
  const source = snapshot.source;
  const canOpenBug = user.role !== "responder";
  return (
    <section className="panel detail-card incident-detail-card">
      <div className="panel-header">
        <div>
          <p className="section-kicker">CONTEXT CONTINUITY</p>
          <h2>Escalated BugTrail context</h2>
        </div>
        {canOpenBug && <Link className="button button-quiet" to={`/bugs/${encodeURIComponent(source.bugId)}`}>Open source bug</Link>}
      </div>
      <div className="incident-source-summary">
        <span className="bug-id">{source.bugId}</span>
        <strong>{source.title}</strong>
        <p>{source.description}</p>
      </div>
      <dl className="context-source-grid">
        <div><dt>Source severity</dt><dd>{source.severity}</dd></div>
        <div><dt>Source status</dt><dd>{source.status}</dd></div>
        <div><dt>Reporter</dt><dd>{source.reporterName}</dd></div>
        <div><dt>Assignee</dt><dd>{source.assigneeName ?? "Unassigned"}</dd></div>
        <div className="context-source-wide">
          <dt>Reproduction steps</dt>
          <dd><ol>{source.reproductionSteps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}</ol></dd>
        </div>
        <div><dt>Expected result</dt><dd>{source.expectedResult}</dd></div>
        <div><dt>Actual result</dt><dd>{source.actualResult}</dd></div>
        <div><dt>Evidence references</dt><dd><ul>{snapshot.evidenceReferences.map((reference) => <li key={reference}>{evidenceReference(reference)}</li>)}</ul></dd></div>
        <div><dt>Completed context tasks</dt><dd><ul>{snapshot.completedTasks.map((task) => <li key={task}>{task}</li>)}</ul></dd></div>
        <div><dt>Pending context tasks</dt><dd><ul>{snapshot.pendingTasks.map((task) => <li key={task}>{task}</li>)}</ul></dd></div>
      </dl>
      <div className="incident-context-history">
        <section>
          <h3>Source investigation notes</h3>
          {snapshot.investigationNotes.length === 0 ? <p className="muted">No notes captured.</p> : (
            <ol className="context-timeline">
              {snapshot.investigationNotes.map((note) => (
                <li key={note._id}><strong>{note.authorName}</strong><time>{dateTime(note.createdAt)}</time><p>{note.body}</p></li>
              ))}
            </ol>
          )}
        </section>
        <section>
          <h3>Source activity</h3>
          {snapshot.relevantActivity.length === 0 ? <p className="muted">No activity captured.</p> : (
            <ol className="context-timeline">
              {snapshot.relevantActivity.map((entry, index) => (
                <li key={entry._id ?? `${entry.type}-${index}`}><strong>{entry.actorName}</strong><time>{dateTime(entry.createdAt)}</time><p>{entry.message}</p></li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </section>
  );
}

export default function IncidentDetailPage() {
  const { incidentId } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const [incident, setIncident] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [success, setSuccess] = useState(location.state?.success ?? "");
  const [nextStatus, setNextStatus] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [activityRevision, setActivityRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setIncident(null);
    incidentApi.get(incidentId, { signal: controller.signal })
      .then(({ incident: loaded }) => setIncident(loaded))
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [incidentId]);

  const canUpdateStatus = Boolean(incident && (
    user.role === "admin" ||
    (user.role === "responder" && (incident.responders ?? []).some((entry) =>
      String(idOf(entry.user)) === user.id
    ))
  ));
  const allowedStatuses = useMemo(
    () => {
      if (!incident || !canUpdateStatus) return [];
      if (incident.status === "Resolved" && !incident.activeVerification) return [];
      return nextStatuses[incident.status] ?? [];
    },
    [incident, canUpdateStatus]
  );
  const canReopen = incident && reopenableStatuses.has(incident.status) &&
    (user.role === "admin" || incident.owner === user.id);

  async function perform(action, message) {
    setSaving(true);
    setActionError("");
    setSuccess("");
    try {
      const { incident: updated } = await action();
      setIncident(updated);
      setNextStatus("");
      setSuccess(message);
      setActivityRevision((value) => value + 1);
    } catch (requestError) {
      setActionError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function updateStatus(event) {
    event.preventDefault();
    if (!nextStatus) return;
    return perform(
      () => incidentApi.changeStatus(incidentId, nextStatus),
      `Status changed to ${nextStatus}.`
    );
  }

  function reopen(event) {
    event.preventDefault();
    if (!reopenReason.trim()) {
      setActionError("Provide a reason before reopening this incident.");
      return;
    }
    return perform(
      () => incidentApi.reopen(incidentId, reopenReason.trim()),
      "Incident reopened for investigation."
    ).then(() => setReopenReason(""));
  }

  if (loading) {
    return <main className="page-container"><div className="state-card" role="status"><span className="loading-spinner" /> Loading incident…</div></main>;
  }
  if (error || !incident) {
    return (
      <main className="page-container">
        <div className="breadcrumbs"><Link to="/incidents">Incidents</Link><span>/</span><span>Details</span></div>
        <div className="state-card error-alert" role="alert">
          <strong>Couldn’t load this incident</strong><span>{error || "Incident not found"}</span>
          <Link className="button button-quiet" to="/incidents">Back to incidents</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="page-container">
      <div className="breadcrumbs"><Link to="/incidents">Incidents</Link><span>/</span><span>{incident.incidentId}</span></div>
      {success && <div className="success-alert global-alert" role="status">{success}</div>}
      {actionError && <div className="error-alert global-alert" role="alert">{actionError}</div>}
      <section className="detail-heading incident-detail-heading">
        <div>
          <div className="detail-id-row">
            <span className="bug-id">{incident.incidentId}</span>
            <IncidentSeverityBadge severity={incident.severity} />
            <IncidentStatusBadge status={incident.status} />
          </div>
          <h1>{incident.title}</h1>
          <p className="page-subtitle">Reported by {incident.reporterName} · Updated {dateTime(incident.updatedAt)}</p>
        </div>
        <div className="detail-heading-actions">
          <Link className="button button-quiet" to="/incidents">Back to incidents</Link>
        </div>
      </section>

      <div className="detail-layout incident-detail-layout">
        <div className="detail-main-column">
          <section className="panel detail-card incident-detail-card">
            <div className="panel-header"><div><p className="section-kicker">INCIDENT SUMMARY</p><h2>Impact and services</h2></div></div>
            <p className="incident-description">{incident.description}</p>
            <div className="incident-impact"><strong>Impact</strong><p>{incident.impact}</p></div>
            <div className="incident-services">
              <strong>Affected services</strong>
              <ul>{incident.affectedServices.map((service) => <li key={service}>{service}</li>)}</ul>
            </div>
          </section>
          <ContextSnapshot incident={incident} user={user} />
          <IncidentInvestigationUpdate
            incident={incident}
            user={user}
            onActivity={() => setActivityRevision((value) => value + 1)}
          />
          <InvestigationTaskList
            incident={incident}
            user={user}
            refreshToken={activityRevision}
            onActivity={() => setActivityRevision((value) => value + 1)}
          />
          <IncidentHandoverPanel
            incident={incident}
            user={user}
            onIncidentChange={setIncident}
            onActivity={() => setActivityRevision((value) => value + 1)}
          />
          <IncidentResolutionPanel
            incident={incident}
            user={user}
            refreshToken={activityRevision}
            onIncidentChange={setIncident}
            onActivity={() => setActivityRevision((value) => value + 1)}
          />
          <IncidentActivityTimeline incidentId={incident.incidentId} refreshToken={activityRevision} />
        </div>

        <aside className="detail-side-column">
          <section className="panel side-card">
            <p className="section-kicker">LIFECYCLE</p>
            <h2>Update status</h2>
            {allowedStatuses.length > 0 ? (
              <form className="stacked-form" onSubmit={updateStatus}>
                <label className="form-field">
                  <span>Next status</span>
                  <select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)} required>
                    <option value="">Choose a transition</option>
                    {allowedStatuses.map((status) => <option key={status}>{status}</option>)}
                  </select>
                </label>
                <button className="button button-primary" disabled={saving || !nextStatus}>
                  {saving ? "Updating…" : "Update status"}
                </button>
              </form>
            ) : <p className="muted">No forward status transitions are available.</p>}
            {canReopen && (
              <form className="incident-reopen-form" onSubmit={reopen}>
                <label className="form-field">
                  <span>Reopen reason</span>
                  <textarea value={reopenReason} onChange={(event) => setReopenReason(event.target.value)} rows={3} maxLength={2000} required />
                </label>
                <button className="button button-secondary" disabled={saving || !reopenReason.trim()}>
                  Reopen incident
                </button>
              </form>
            )}
          </section>
          <ResponderManager
            incident={incident}
            user={user}
            onIncidentChange={(updated) => {
              setIncident(updated);
              setActivityRevision((value) => value + 1);
            }}
          />
          <section className="panel side-card">
            <p className="section-kicker">RECORD</p>
            <h2>Incident details</h2>
            <div className="meta-row"><span>Reporter</span><strong>{incident.reporterName}</strong></div>
            <div className="meta-row"><span>Owner</span><strong>{incident.ownerName ?? "Unassigned"}</strong></div>
            <div className="meta-row"><span>Created</span><strong>{dateTime(incident.createdAt)}</strong></div>
            {incident.sourceBugId && <div className="meta-row"><span>Source bug</span><strong>{incident.sourceBugId}</strong></div>}
          </section>
        </aside>
      </div>
    </main>
  );
}
