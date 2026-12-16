import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { incidentApi } from "./api.js";

const initialValues = {
  title: "",
  description: "",
  severity: "SEV-2",
  impact: "",
  affectedServices: ""
};

function incidentFromForm(form) {
  const values = Object.fromEntries(new FormData(form).entries());
  return {
    title: values.title.trim(),
    description: values.description.trim(),
    severity: values.severity,
    impact: values.impact.trim(),
    affectedServices: values.affectedServices
      .split(/\r?\n/)
      .map((service) => service.trim())
      .filter(Boolean)
  };
}

export default function IncidentCreatePage() {
  const navigate = useNavigate();
  const [values, setValues] = useState(initialValues);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function update(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    const incident = incidentFromForm(event.currentTarget);
    if (incident.affectedServices.length === 0) {
      setError("Add at least one affected service.");
      return;
    }
    if (incident.affectedServices.length > 30) {
      setError("An incident can include up to 30 affected services.");
      return;
    }
    setSaving(true);
    try {
      const { incident: created } = await incidentApi.create(incident);
      navigate(`/incidents/${encodeURIComponent(created.incidentId)}`, {
        replace: true,
        state: { success: `${created.incidentId} was created successfully.` }
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="page-container narrow-container">
      <div className="breadcrumbs"><Link to="/incidents">Incidents</Link><span>/</span><span>New incident</span></div>
      <section className="form-page-heading">
        <p className="section-kicker">INCIDENT INTAKE</p>
        <h1>Create an incident</h1>
        <p className="page-subtitle">Capture the production impact and services that need a coordinated response.</p>
      </section>
      <form className="panel bug-form incident-form" onSubmit={submit}>
        <div className="form-section">
          <div className="form-section-heading"><span>01</span><div><h2>Incident summary</h2><p>Describe what is happening and who or what is affected.</p></div></div>
          <div className="form-grid">
            <label className="form-field full-width">
              <span>Title <em>Required</em></span>
              <input name="title" value={values.title} onChange={update} required maxLength={200} placeholder="e.g. Checkout requests failing in production" />
            </label>
            <label className="form-field full-width">
              <span>Description <em>Required</em></span>
              <textarea name="description" value={values.description} onChange={update} required maxLength={10000} rows={4} />
            </label>
            <label className="form-field">
              <span>Severity <em>Required</em></span>
              <select name="severity" value={values.severity} onChange={update}>
                <option>SEV-1</option><option>SEV-2</option><option>SEV-3</option><option>SEV-4</option>
              </select>
            </label>
            <label className="form-field">
              <span>Impact <em>Required</em></span>
              <textarea name="impact" value={values.impact} onChange={update} required maxLength={5000} rows={3} placeholder="Customer, operational or business impact" />
            </label>
            <label className="form-field full-width">
              <span>Affected services <em>Required</em></span>
              <textarea name="affectedServices" value={values.affectedServices} onChange={update} required rows={3} placeholder={"One service per line"} />
              <small>Enter up to 30 services, one per line.</small>
            </label>
          </div>
        </div>
        {error && <div className="error-alert form-alert" role="alert">{error}</div>}
        <div className="form-footer">
          <Link className="button button-quiet" to="/incidents">Cancel</Link>
          <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Creating…" : "Create incident"}</button>
        </div>
      </form>
    </main>
  );
}
