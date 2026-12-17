import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { contextPackageApi } from "./context-package-api.js";
import { incidentApi } from "../incidents/api.js";

function splitLines(value) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function dateTime(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function lines(values = []) {
  return values.join("\n");
}

function formValues(contextPackage) {
  return {
    evidenceReferences: lines(contextPackage.evidenceReferences),
    completedTasks: lines(contextPackage.completedTasks),
    pendingTasks: lines(contextPackage.pendingTasks)
  };
}

export default function ContextPackagePanel({ bug, user }) {
  const [contextPackage, setContextPackage] = useState(null);
  const [validation, setValidation] = useState(null);
  const [values, setValues] = useState(null);
  const [packageMissing, setPackageMissing] = useState(false);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [linkedIncident, setLinkedIncident] = useState(null);
  const [escalationValues, setEscalationValues] = useState(null);
  const [showEscalationForm, setShowEscalationForm] = useState(false);
  const [escalationLoading, setEscalationLoading] = useState(false);
  const [escalationSaving, setEscalationSaving] = useState(false);
  const [escalationError, setEscalationError] = useState("");

  const canEdit = ["admin", "tester"].includes(user.role) ||
    (user.role === "developer" && bug.assignee === user.id);
  const canCreate = ["admin", "tester"].includes(user.role) ||
    (user.role === "developer" && (
      String(bug.assignee?._id ?? bug.assignee) === user.id ||
      String(bug.reporter?._id ?? bug.reporter) === user.id
    ));
  const canEscalate = ["admin", "tester"].includes(user.role) ||
    (user.role === "developer" && bug.assignee === user.id);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError("");
    setContextPackage(null);
    setValidation(null);
    setValues(null);
    setPackageMissing(false);

    async function load() {
      try {
        const { contextPackage: loaded } = await contextPackageApi.get(bug.bugId, {
          signal: controller.signal
        });
        const completeness = await contextPackageApi.validate(bug.bugId, {
          signal: controller.signal
        });
        if (active) {
          setContextPackage(loaded);
          setValues(formValues(loaded));
          setValidation(completeness);
        }
      } catch (requestError) {
        if (active && requestError.status === 404) {
          setPackageMissing(true);
        } else if (active && requestError.name !== "AbortError") {
          setError(requestError.message);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [bug.bugId]);

  useEffect(() => {
    setEscalationValues({
      title: bug.title,
      description: bug.description,
      severity: "SEV-2",
      impact: "",
      affectedServices: ""
    });
    setLinkedIncident(null);
    setEscalationError("");
    setShowEscalationForm(false);
    if (!canEscalate) return undefined;
    const controller = new AbortController();
    setEscalationLoading(true);
    incidentApi.getByBug(bug.bugId, { signal: controller.signal })
      .then(({ incident }) => setLinkedIncident(incident))
      .catch((requestError) => {
        if (requestError.status !== 404 && requestError.name !== "AbortError") {
          setEscalationError(requestError.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setEscalationLoading(false);
      });
    return () => controller.abort();
  }, [bug.bugId, bug.title, bug.description, canEscalate]);

  function updateField(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function createPackage() {
    setSaving(true);
    setError("");
    try {
      let result;
      try {
        result = await contextPackageApi.create(bug.bugId);
      } catch (requestError) {
        if (requestError.status !== 409) throw requestError;
        result = await contextPackageApi.get(bug.bugId);
      }
      const created = result.contextPackage;
      setContextPackage(created);
      setValues(formValues(created));
      setPackageMissing(false);
      setSuccess("Context package created.");
      setValidation(await contextPackageApi.validate(bug.bugId));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function save(changes, message) {
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const { contextPackage: updated } = await contextPackageApi.update(bug.bugId, changes);
      setContextPackage(updated);
      setValues(formValues(updated));
      setNote("");
      setSuccess(message);
      try {
        setValidation(await contextPackageApi.validate(bug.bugId));
      } catch (validationError) {
        setError(`Context was saved, but completeness could not be refreshed: ${validationError.message}`);
      }
    } catch (requestError) {
      const missing = requestError.missingFields?.length
        ? ` Missing: ${requestError.missingFields.join(", ")}.`
        : "";
      setError(`${requestError.message}${missing}`);
    } finally {
      setSaving(false);
    }
  }

  function saveContext(event) {
    event.preventDefault();
    const changes = {
      evidenceReferences: splitLines(values.evidenceReferences),
      completedTasks: splitLines(values.completedTasks),
      pendingTasks: splitLines(values.pendingTasks)
    };
    if (note.trim()) changes.investigationNotes = [{ body: note.trim() }];
    return save(changes, "Context package saved.");
  }

  function changeReadiness() {
    return save(
      { ready: !contextPackage.ready },
      contextPackage.ready ? "Context package is no longer marked ready." : "Context package is ready for handover."
    );
  }

  function updateEscalationField(event) {
    setEscalationValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function escalate(event) {
    event.preventDefault();
    setEscalationError("");
    const incident = {
      ...escalationValues,
      title: escalationValues.title.trim(),
      description: escalationValues.description.trim(),
      impact: escalationValues.impact.trim(),
      affectedServices: splitLines(escalationValues.affectedServices)
    };
    if (!incident.affectedServices.length) {
      setEscalationError("Add at least one affected service.");
      return;
    }
    if (incident.affectedServices.length > 30) {
      setEscalationError("An incident can include up to 30 affected services.");
      return;
    }
    setEscalationSaving(true);
    try {
      const { incident: created } = await incidentApi.escalate(bug.bugId, incident);
      setLinkedIncident(created);
      setShowEscalationForm(false);
      setSuccess(`${bug.bugId} was escalated to ${created.incidentId}.`);
    } catch (requestError) {
      setEscalationError(requestError.message);
      if (requestError.status === 409) {
        try {
          const { incident: existing } = await incidentApi.getByBug(bug.bugId);
          setLinkedIncident(existing);
        } catch (lookupError) {
          if (lookupError.status !== 404) {
            setEscalationError(`${requestError.message} ${lookupError.message}`);
          }
        }
      }
    } finally {
      setEscalationSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="panel detail-card context-package-panel" aria-labelledby="context-heading">
        <div className="state-card" role="status"><span className="loading-spinner" /> Loading context package…</div>
      </section>
    );
  }

  if (!contextPackage || !values) {
    return (
      <section className="panel detail-card context-package-panel" aria-labelledby="context-heading">
        <div className="panel-header"><div><p className="section-kicker">CONTEXT CONTINUITY</p><h2 id="context-heading">Investigation context</h2></div></div>
        {packageMissing ? (
          <div className="context-create-prompt">
            <p className="muted">No context package exists for this bug yet.</p>
            {canCreate ? (
              <>
                <p className="muted">Create one to collect investigation handover details.</p>
                <button className="button button-primary" type="button" onClick={createPackage} disabled={saving}>{saving ? "Creating…" : "Create context package"}</button>
              </>
            ) : <p className="muted">You do not have permission to create a context package for this bug.</p>}
            {error && <div className="error-alert" role="alert">{error}</div>}
          </div>
        ) : <div className="error-alert" role="alert">{error || "Context package could not be loaded."}</div>}
      </section>
    );
  }

  const source = contextPackage.source;
  const missingFields = validation?.missingFields ?? [];

  return (
    <section className="panel detail-card context-package-panel" aria-labelledby="context-heading">
      <div className="panel-header context-package-header">
        <div>
          <p className="section-kicker">CONTEXT CONTINUITY</p>
          <h2 id="context-heading">Investigation context</h2>
          <p className="muted">Structured handover context linked to {source.bugId}.</p>
        </div>
        <span className={`context-readiness ${contextPackage.ready ? "is-ready" : ""}`}>
          {contextPackage.ready ? "Ready for handover" : "In progress"}
        </span>
      </div>

      {success && <div className="success-alert global-alert" role="status">{success}</div>}
      {error && <div className="error-alert global-alert" role="alert">{error}</div>}

      <details className="context-source">
        <summary>Source bug snapshot · {source.title}</summary>
        <dl className="context-source-grid">
          <div><dt>Bug</dt><dd>{source.bugId}</dd></div>
          <div><dt>Reporter</dt><dd>{source.reporterName}</dd></div>
          <div><dt>Assigned developer</dt><dd>{source.assigneeName ?? "Unassigned"}</dd></div>
          <div><dt>Source updated</dt><dd>{dateTime(source.bugUpdatedAt)}</dd></div>
          <div className="context-source-wide"><dt>Description</dt><dd>{source.description}</dd></div>
          <div className="context-source-wide"><dt>Reproduction steps</dt><dd><ol>{source.reproductionSteps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}</ol></dd></div>
          <div><dt>Expected behaviour</dt><dd>{source.expectedResult}</dd></div>
          <div><dt>Actual behaviour</dt><dd>{source.actualResult}</dd></div>
        </dl>
      </details>

      {validation && (
        <div className={`context-completeness ${validation.complete ? "is-complete" : ""}`} role="status">
          <strong>{validation.complete ? "All required context is complete." : `${missingFields.length} required ${missingFields.length === 1 ? "field is" : "fields are"} missing.`}</strong>
          {!validation.complete && <span>{missingFields.join(" · ")}</span>}
        </div>
      )}

      {canEscalate && (
        <section className="bug-escalation-panel" aria-label="Bug escalation">
          <div className="bug-escalation-heading">
            <div>
              <p className="section-kicker">OPSRELAY ESCALATION</p>
              <h3>Production incident</h3>
            </div>
            {linkedIncident && (
              <Link className="button button-secondary" to={`/incidents/${encodeURIComponent(linkedIncident.incidentId)}`}>
                Open {linkedIncident.incidentId}
              </Link>
            )}
          </div>
          {escalationError && <div className="error-alert global-alert" role="alert">{escalationError}</div>}
          {escalationLoading ? (
            <p className="muted">Checking for a linked incident…</p>
          ) : linkedIncident ? (
            <p className="muted">This bug is already linked to {linkedIncident.incidentId}; duplicate escalation is disabled.</p>
          ) : !contextPackage.ready || !validation?.complete ? (
            <p className="muted">Complete and mark the Context Package ready before escalating this bug.</p>
          ) : (
            <>
              {!showEscalationForm ? (
                <button className="button button-primary" type="button" onClick={() => setShowEscalationForm(true)}>
                  Escalate to incident
                </button>
              ) : (
                <form className="incident-escalation-form" onSubmit={escalate}>
                  <div className="form-grid">
                    <label className="form-field full-width">
                      <span>Incident title</span>
                      <input name="title" value={escalationValues?.title ?? ""} onChange={updateEscalationField} required maxLength={200} />
                    </label>
                    <label className="form-field full-width">
                      <span>Description</span>
                      <textarea name="description" value={escalationValues?.description ?? ""} onChange={updateEscalationField} required rows={3} maxLength={10000} />
                    </label>
                    <label className="form-field">
                      <span>Severity</span>
                      <select name="severity" value={escalationValues?.severity ?? "SEV-2"} onChange={updateEscalationField}>
                        <option>SEV-1</option><option>SEV-2</option><option>SEV-3</option><option>SEV-4</option>
                      </select>
                    </label>
                    <label className="form-field">
                      <span>Impact</span>
                      <textarea name="impact" value={escalationValues?.impact ?? ""} onChange={updateEscalationField} rows={2} maxLength={5000} required />
                    </label>
                    <label className="form-field full-width">
                      <span>Affected services <small>One per line</small></span>
                      <textarea name="affectedServices" value={escalationValues?.affectedServices ?? ""} onChange={updateEscalationField} rows={2} required />
                    </label>
                  </div>
                  <div className="inline-form-actions">
                    <button className="button button-quiet" type="button" onClick={() => setShowEscalationForm(false)} disabled={escalationSaving}>Cancel</button>
                    <button className="button button-primary" type="submit" disabled={escalationSaving}>
                      {escalationSaving ? "Escalating…" : "Create linked incident"}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>
      )}

      {canEdit ? (
        <form className="context-form" onSubmit={saveContext}>
          <div className="form-grid">
            <label className="form-field full-width">
              <span>Evidence references</span>
              <textarea name="evidenceReferences" value={values.evidenceReferences} onChange={updateField} rows={2} placeholder="One screenshot, log or attachment reference per line" />
            </label>
            <label className="form-field">
              <span>Completed investigation tasks</span>
              <textarea name="completedTasks" value={values.completedTasks} onChange={updateField} rows={3} placeholder="One completed task per line" />
            </label>
            <label className="form-field">
              <span>Pending investigation tasks</span>
              <textarea name="pendingTasks" value={values.pendingTasks} onChange={updateField} rows={3} placeholder="One pending task per line" />
            </label>
            <label className="form-field full-width">
              <span>Add investigation note</span>
              <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={5000} rows={3} placeholder="Record findings for the next investigator…" />
            </label>
          </div>
          <div className="inline-form-actions context-actions">
            <button className="button button-primary" disabled={saving}>{saving ? "Saving…" : "Save context"}</button>
            <button className="button button-secondary" type="button" onClick={changeReadiness} disabled={saving || (!contextPackage.ready && !validation?.complete)}>
              {saving ? "Updating…" : contextPackage.ready ? "Remove ready status" : "Mark ready"}
            </button>
          </div>
        </form>
      ) : (
        <div className="context-readonly-grid">
          <div><h3>Evidence references</h3><ul>{contextPackage.evidenceReferences.map((reference) => <li key={reference}>{reference}</li>)}</ul></div>
          <div><h3>Completed tasks</h3><ul>{contextPackage.completedTasks.map((task) => <li key={task}>{task}</li>)}</ul></div>
          <div><h3>Pending tasks</h3><ul>{contextPackage.pendingTasks.map((task) => <li key={task}>{task}</li>)}</ul></div>
        </div>
      )}

      <div className="context-history-grid">
        <section>
          <h3>Investigation notes <span className="count-pill">{contextPackage.investigationNotes.length}</span></h3>
          {contextPackage.investigationNotes.length === 0 ? <p className="muted">No investigation notes captured.</p> : (
            <ol className="context-timeline">
              {contextPackage.investigationNotes.slice().reverse().map((entry) => (
                <li key={entry._id}><strong>{entry.authorName}</strong><time>{dateTime(entry.createdAt)}</time><p>{entry.body}</p></li>
              ))}
            </ol>
          )}
        </section>
        <section>
          <h3>Relevant activity</h3>
          {contextPackage.relevantActivity.length === 0 ? <p className="muted">No source activity was captured.</p> : (
            <ol className="context-timeline">
              {contextPackage.relevantActivity.slice().reverse().map((entry, index) => (
                <li key={entry._id ?? `${entry.type}-${index}`}><strong>{entry.actorName}</strong><time>{dateTime(entry.createdAt)}</time><p>{entry.message}</p></li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </section>
  );
}
