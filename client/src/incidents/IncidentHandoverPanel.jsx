import { useEffect, useState } from "react";
import { incidentApi } from "./api.js";

function idOf(value) {
  return value?._id ?? value?.id ?? value;
}

function dateTime(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function splitLines(value) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export default function IncidentHandoverPanel({ incident, user, onIncidentChange, onActivity }) {
  const [handovers, setHandovers] = useState([]);
  const [values, setValues] = useState({
    outgoingResponderId: "",
    incomingResponderId: "",
    summary: "",
    currentState: "",
    risks: "",
    nextSteps: ""
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canHandover = user.role === "admin" ||
    (user.role === "responder" && incident.owner === user.id);
  const responders = incident.responders ?? [];

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    incidentApi.handovers(incident.incidentId, { signal: controller.signal })
      .then(({ handovers: loaded }) => setHandovers(loaded))
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [incident.incidentId]);

  function update(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    setSaving(true);
    const payload = {
      outgoingResponderId: values.outgoingResponderId || undefined,
      incomingResponderId: values.incomingResponderId,
      summary: values.summary.trim(),
      currentState: values.currentState.trim(),
      risks: splitLines(values.risks),
      nextSteps: splitLines(values.nextSteps)
    };
    try {
      const { handover } = await incidentApi.createHandover(incident.incidentId, payload);
      setHandovers((current) => [handover, ...current]);
      setValues({
        outgoingResponderId: "",
        incomingResponderId: "",
        summary: "",
        currentState: "",
        risks: "",
        nextSteps: ""
      });
      onIncidentChange({
        ...incident,
        owner: handover.incomingResponder,
        ownerName: handover.incomingResponderName
      });
      onActivity();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel detail-card incident-detail-card">
      <div className="panel-header">
        <div><p className="section-kicker">SHIFT TRANSFER</p><h2>Handovers</h2></div>
        <span className="count-pill">{handovers.length}</span>
      </div>
      {error && <div className="error-alert global-alert" role="alert">{error}</div>}
      {loading ? <p className="muted">Loading handovers…</p> : handovers.length === 0 ? (
        <p className="muted quiet-empty">No handovers recorded yet.</p>
      ) : (
        <ol className="handover-history">
          {handovers.map((handover) => (
            <li key={handover._id}>
              <div className="handover-history-heading">
                <strong>{handover.outgoingResponderName} → {handover.incomingResponderName}</strong>
                <time>{dateTime(handover.createdAt)}</time>
              </div>
              <p>{handover.summary}</p>
              <details>
                <summary>Handover notes</summary>
                <p><strong>Current state:</strong> {handover.currentState}</p>
                {handover.risks.length > 0 && <p><strong>Risks:</strong> {handover.risks.join(" · ")}</p>}
                {handover.nextSteps.length > 0 && <p><strong>Next steps:</strong> {handover.nextSteps.join(" · ")}</p>}
              </details>
            </li>
          ))}
        </ol>
      )}
      {canHandover && responders.length > 1 && (
        <form className="incident-handover-form" onSubmit={submit}>
          <h3>Record handover</h3>
          {user.role === "admin" && (
            <label className="form-field">
              <span>Outgoing responder</span>
              <select name="outgoingResponderId" value={values.outgoingResponderId} onChange={update} required>
                <option value="">Choose outgoing responder</option>
                {responders.map((responder) => (
                  <option key={idOf(responder.user)} value={idOf(responder.user)}>{responder.name}</option>
                ))}
              </select>
            </label>
          )}
          <div className="form-grid">
            <label className="form-field">
              <span>Incoming responder</span>
              <select name="incomingResponderId" value={values.incomingResponderId} onChange={update} required>
                <option value="">Choose incoming responder</option>
                {responders
                  .filter((responder) => String(idOf(responder.user)) !== String(incident.owner))
                  .map((responder) => (
                    <option key={idOf(responder.user)} value={idOf(responder.user)}>{responder.name}</option>
                  ))}
              </select>
            </label>
            <label className="form-field">
              <span>Handover summary</span>
              <input name="summary" value={values.summary} onChange={update} maxLength={5000} required />
            </label>
            <label className="form-field full-width">
              <span>Current state</span>
              <textarea name="currentState" value={values.currentState} onChange={update} rows={3} maxLength={5000} required />
            </label>
            <label className="form-field">
              <span>Risks <small>One per line</small></span>
              <textarea name="risks" value={values.risks} onChange={update} rows={3} />
            </label>
            <label className="form-field">
              <span>Next steps <small>One per line</small></span>
              <textarea name="nextSteps" value={values.nextSteps} onChange={update} rows={3} />
            </label>
          </div>
          <button className="button button-primary" type="submit" disabled={saving}>
            {saving ? "Recording…" : "Record handover and transfer ownership"}
          </button>
        </form>
      )}
    </section>
  );
}
