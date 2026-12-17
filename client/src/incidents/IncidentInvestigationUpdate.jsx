import { useState } from "react";
import { incidentApi } from "./api.js";

export default function IncidentInvestigationUpdate({ incident, user, onActivity }) {
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const canUpdate = user.role === "admin" ||
    (user.role === "responder" && incident.responders.some((entry) =>
      String(entry.user?._id ?? entry.user) === user.id
    ));

  if (!canUpdate) return null;

  async function submit(event) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      await incidentApi.addInvestigationUpdate(incident.incidentId, body.trim());
      setBody("");
      onActivity();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel detail-card incident-detail-card">
      <div className="panel-header"><div><p className="section-kicker">INVESTIGATION</p><h2>Investigation update</h2></div></div>
      {error && <div className="error-alert global-alert" role="alert">{error}</div>}
      <form className="incident-investigation-update" onSubmit={submit}>
        <label className="form-field">
          <span>Record a finding or investigation update</span>
          <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={3} maxLength={5000} required placeholder="Capture findings, hypotheses, mitigation progress or follow-up information…" />
        </label>
        <button className="button button-primary" disabled={saving || !body.trim()}>
          {saving ? "Recording…" : "Add update"}
        </button>
      </form>
    </section>
  );
}
