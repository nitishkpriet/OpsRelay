import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { bugApi } from "./api.js";

const initialValues = {
  title: "",
  description: "",
  reproductionSteps: "",
  expectedResult: "",
  actualResult: "",
  severity: "Medium",
  priority: "P3",
  evidenceReferences: ""
};

function reportFromForm(form) {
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

export default function BugCreatePage() {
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
    const report = reportFromForm(event.currentTarget);
    if (report.reproductionSteps.length === 0) {
      setError("Add at least one non-empty reproduction step.");
      return;
    }
    if (report.reproductionSteps.length > 50 || report.evidenceReferences.length > 20) {
      setError("A report can have up to 50 reproduction steps and 20 evidence references.");
      return;
    }

    setSaving(true);
    try {
      const { bug } = await bugApi.create(report);
      navigate(`/bugs/${encodeURIComponent(bug.bugId)}`, {
        replace: true,
        state: { success: `${bug.bugId} was created successfully.` }
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="page-container narrow-container">
      <div className="breadcrumbs"><Link to="/bugs">Bug reports</Link><span>/</span><span>New report</span></div>
      <section className="form-page-heading">
        <p className="section-kicker">BUGTRAIL INTAKE</p>
        <h1>Report a bug</h1>
        <p className="page-subtitle">Share clear steps and expected behavior so the team can investigate quickly.</p>
      </section>
      <form className="panel bug-form" onSubmit={submit}>
        <div className="form-section">
          <div className="form-section-heading"><span>01</span><div><h2>Issue summary</h2><p>Give the report a concise, recognizable title.</p></div></div>
          <div className="form-grid">
            <label className="form-field full-width">
              <span>Title <em>Required</em></span>
              <input name="title" value={values.title} onChange={update} required maxLength={200} placeholder="e.g. Settings page freezes after saving" />
            </label>
            <label className="form-field full-width">
              <span>Description <em>Required</em></span>
              <textarea name="description" value={values.description} onChange={update} required maxLength={10000} rows={4} placeholder="What happened, and where did you encounter it?" />
            </label>
            <label className="form-field">
              <span>Severity <em>Required</em></span>
              <select name="severity" value={values.severity} onChange={update}>
                <option>Critical</option><option>High</option><option>Medium</option><option>Low</option>
              </select>
            </label>
            <label className="form-field">
              <span>Priority <em>Required</em></span>
              <select name="priority" value={values.priority} onChange={update}>
                <option>P1</option><option>P2</option><option>P3</option><option>P4</option>
              </select>
            </label>
          </div>
        </div>

        <div className="form-section">
          <div className="form-section-heading"><span>02</span><div><h2>Reproduction details</h2><p>One step per line helps the team reproduce the issue.</p></div></div>
          <div className="form-grid">
            <label className="form-field full-width">
              <span>Steps to reproduce <em>Required</em></span>
              <textarea name="reproductionSteps" value={values.reproductionSteps} onChange={update} required rows={5} placeholder={"1. Open Settings\n2. Change a preference\n3. Select Save"} />
              <small>Enter one step on each line.</small>
            </label>
            <label className="form-field">
              <span>Expected result <em>Required</em></span>
              <textarea name="expectedResult" value={values.expectedResult} onChange={update} required maxLength={5000} rows={3} placeholder="What should happen?" />
            </label>
            <label className="form-field">
              <span>Actual result <em>Required</em></span>
              <textarea name="actualResult" value={values.actualResult} onChange={update} required maxLength={5000} rows={3} placeholder="What happened instead?" />
            </label>
            <label className="form-field full-width">
              <span>Evidence references <small>Optional</small></span>
              <textarea name="evidenceReferences" value={values.evidenceReferences} onChange={update} rows={2} placeholder={"One URL or evidence reference per line"} />
              <small>References are stored with the bug report; uploads are not supported.</small>
            </label>
          </div>
        </div>
        {error && <div className="error-alert form-alert" role="alert">{error}</div>}
        <div className="form-footer">
          <Link className="button button-quiet" to="/bugs">Cancel</Link>
          <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Creating report…" : "Create bug report"}</button>
        </div>
      </form>
    </main>
  );
}
