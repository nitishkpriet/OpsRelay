import { useEffect, useMemo, useState } from "react";
import { incidentApi } from "./api.js";

const emptyResolution = {
  summary: "",
  rootCause: "",
  correctiveActions: "",
  evidenceReferences: ""
};

const emptyVerification = {
  result: "Pass",
  comments: "",
  evidenceReferences: ""
};

function idOf(value) {
  return value?._id ?? value?.id ?? value;
}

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

function EvidenceReferences({ references }) {
  if (!references?.length) return <span className="muted">None provided</span>;
  return (
    <ul className="resolution-evidence">
      {references.map((reference, index) => {
        let url;
        try {
          url = new URL(reference);
        } catch {
          url = null;
        }
        const isHttp = url && (url.protocol === "https:" || url.protocol === "http:");
        return (
          <li key={`${reference}-${index}`}>
            {isHttp
              ? <a href={url.href} target="_blank" rel="noreferrer">{reference}</a>
              : reference}
          </li>
        );
      })}
    </ul>
  );
}

export default function IncidentResolutionPanel({
  incident,
  user,
  refreshToken,
  onIncidentChange,
  onActivity
}) {
  const [resolutions, setResolutions] = useState([]);
  const [verifications, setVerifications] = useState([]);
  const [resolutionValues, setResolutionValues] = useState(emptyResolution);
  const [verificationValues, setVerificationValues] = useState(emptyVerification);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const canResolve = user.role === "admin" ||
    (user.role === "responder" && incident.responders.some((entry) =>
      String(idOf(entry.user)) === user.id
    ));
  const canVerify = user.role === "tester" || user.role === "admin";
  const activeResolution = useMemo(
    () => resolutions.find((entry) =>
      String(idOf(entry._id)) === String(idOf(incident.activeResolution))
    ),
    [incident.activeResolution, resolutions]
  );
  const activeVerification = useMemo(
    () => verifications.find((entry) =>
      String(idOf(entry.resolution)) === String(idOf(incident.activeResolution))
    ),
    [incident.activeResolution, verifications]
  );
  const isResolver = activeResolution &&
    String(idOf(activeResolution.resolver)) === user.id;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    incidentApi.resolutions(incident.incidentId, { signal: controller.signal })
      .then(({ resolutions: loadedResolutions, verifications: loadedVerifications }) => {
        setResolutions(loadedResolutions);
        setVerifications(loadedVerifications);
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [incident.incidentId, refreshToken]);

  async function refreshIncident() {
    const { incident: updated } = await incidentApi.get(incident.incidentId);
    onIncidentChange(updated);
    onActivity();
  }

  async function submitResolution(event) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      await incidentApi.createResolution(incident.incidentId, {
        summary: resolutionValues.summary,
        rootCause: resolutionValues.rootCause,
        correctiveActions: splitLines(resolutionValues.correctiveActions),
        evidenceReferences: splitLines(resolutionValues.evidenceReferences)
      });
      setResolutionValues(emptyResolution);
      await refreshIncident();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function submitVerification(event) {
    event.preventDefault();
    if (!activeResolution) return;
    setError("");
    setSaving(true);
    try {
      await incidentApi.createVerification(incident.incidentId, idOf(activeResolution._id), {
        result: verificationValues.result,
        comments: verificationValues.comments,
        evidenceReferences: splitLines(verificationValues.evidenceReferences)
      });
      setVerificationValues(emptyVerification);
      await refreshIncident();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel detail-card incident-detail-card">
      <div className="panel-header">
        <div><p className="section-kicker">RESOLUTION &amp; QA</p><h2>Resolution and verification</h2></div>
        <span className="count-pill">{resolutions.length}</span>
      </div>
      {error && <div className="error-alert global-alert" role="alert">{error}</div>}

      {incident.status === "Mitigated" && canResolve && (
        <form className="incident-resolution-form" onSubmit={submitResolution}>
          <h3>Record resolution</h3>
          <label className="form-field">
            <span>Resolution summary</span>
            <textarea value={resolutionValues.summary} onChange={(event) =>
              setResolutionValues((current) => ({ ...current, summary: event.target.value }))
            } rows={3} maxLength={5000} required />
          </label>
          <label className="form-field">
            <span>Root cause</span>
            <textarea value={resolutionValues.rootCause} onChange={(event) =>
              setResolutionValues((current) => ({ ...current, rootCause: event.target.value }))
            } rows={3} maxLength={5000} required />
          </label>
          <label className="form-field">
            <span>Corrective actions <small>One per line</small></span>
            <textarea value={resolutionValues.correctiveActions} onChange={(event) =>
              setResolutionValues((current) => ({ ...current, correctiveActions: event.target.value }))
            } rows={3} maxLength={5000} required />
          </label>
          <label className="form-field">
            <span>Evidence references <small>Optional, one per line</small></span>
            <textarea value={resolutionValues.evidenceReferences} onChange={(event) =>
              setResolutionValues((current) => ({ ...current, evidenceReferences: event.target.value }))
            } rows={2} maxLength={5000} />
          </label>
          <button className="button button-primary" type="submit" disabled={saving}>
            {saving ? "Submitting…" : "Submit resolution for QA"}
          </button>
        </form>
      )}

      {incident.status === "Resolved" && activeResolution && activeVerification && (
        <p className="resolution-state-message" role="status">
          QA passed. This incident is eligible to move to Closed.
        </p>
      )}

      {incident.status === "Resolved" && activeResolution && !activeVerification && (
        canVerify && !isResolver ? (
          <form className="incident-resolution-form" onSubmit={submitVerification}>
            <h3>Independent QA verification</h3>
            <label className="form-field">
              <span>Result</span>
              <select value={verificationValues.result} onChange={(event) =>
                setVerificationValues((current) => ({ ...current, result: event.target.value }))
              }>
                <option value="Pass">Pass</option>
                <option value="Fail">Fail</option>
              </select>
            </label>
            <label className="form-field">
              <span>QA comments</span>
              <textarea value={verificationValues.comments} onChange={(event) =>
                setVerificationValues((current) => ({ ...current, comments: event.target.value }))
              } rows={3} maxLength={5000} required />
            </label>
            <label className="form-field">
              <span>Verification evidence <small>Optional, one per line</small></span>
              <textarea value={verificationValues.evidenceReferences} onChange={(event) =>
                setVerificationValues((current) => ({ ...current, evidenceReferences: event.target.value }))
              } rows={2} maxLength={5000} />
            </label>
            <button className="button button-primary" type="submit" disabled={saving}>
              {saving ? "Recording…" : "Record QA result"}
            </button>
          </form>
        ) : (
          <p className="resolution-state-message">
            {isResolver
              ? "The resolver cannot verify their own resolution."
              : "Waiting for an independent tester or admin to verify this resolution."}
          </p>
        )
      )}

      {loading ? <p className="muted">Loading resolution history…</p> : (
        resolutions.length === 0
          ? <p className="muted quiet-empty">No resolution attempts recorded.</p>
          : (
            <ol className="resolution-history">
              {resolutions.map((resolution) => {
                const verification = verifications.find((entry) =>
                  String(idOf(entry.resolution)) === String(idOf(resolution._id))
                );
                return (
                  <li key={resolution._id}>
                    <div className="resolution-history-heading">
                      <strong>Resolved by {resolution.resolverName}</strong>
                      <time>{dateTime(resolution.createdAt)}</time>
                    </div>
                    <p><strong>Summary:</strong> {resolution.summary}</p>
                    <p><strong>Root cause:</strong> {resolution.rootCause}</p>
                    <p><strong>Corrective actions:</strong></p>
                    <ul>{resolution.correctiveActions.map((action, index) =>
                      <li key={`${index}-${action}`}>{action}</li>
                    )}</ul>
                    <p><strong>Resolution evidence:</strong></p>
                    <EvidenceReferences references={resolution.evidenceReferences} />
                    {verification && (
                      <div className="verification-history">
                        <div className="resolution-history-heading">
                          <strong>QA {verification.result} by {verification.verifierName}</strong>
                          <time>{dateTime(verification.createdAt)}</time>
                        </div>
                        <p>{verification.comments}</p>
                        <EvidenceReferences references={verification.evidenceReferences} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )
      )}
    </section>
  );
}
