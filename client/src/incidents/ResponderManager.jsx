import { useEffect, useMemo, useState } from "react";
import { incidentApi } from "./api.js";

function idOf(value) {
  return value?._id ?? value?.id ?? value;
}

export default function ResponderManager({ incident, user, onIncidentChange }) {
  const [eligible, setEligible] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [ownerId, setOwnerId] = useState(incident.owner ?? "");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const canManage = user.role === "admin" ||
    (user.role === "responder" && incident.owner === user.id);
  const available = useMemo(() => {
    const assigned = new Set(incident.responders.map((entry) => String(idOf(entry.user))));
    return eligible.filter((person) => !assigned.has(String(idOf(person))));
  }, [eligible, incident.responders]);

  useEffect(() => {
    setOwnerId(incident.owner ?? "");
  }, [incident.owner]);

  useEffect(() => {
    if (!canManage) return undefined;
    const controller = new AbortController();
    setLoading(true);
    incidentApi.eligibleResponders(incident.incidentId, { signal: controller.signal })
      .then(({ responders }) => setEligible(responders))
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [canManage, incident.incidentId]);

  async function perform(action) {
    setSaving(true);
    setError("");
    try {
      const { incident: updated } = await action();
      onIncidentChange(updated);
      setSelectedId("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function addResponder(event) {
    event.preventDefault();
    if (selectedId) return perform(() => incidentApi.addResponder(incident.incidentId, selectedId));
  }

  function changeOwner(event) {
    event.preventDefault();
    if (ownerId) return perform(() => incidentApi.changeOwner(incident.incidentId, ownerId));
  }

  function removeResponder(responderId) {
    return perform(() => incidentApi.removeResponder(incident.incidentId, responderId));
  }

  return (
    <section className="panel detail-card incident-detail-card">
      <div className="panel-header">
        <div><p className="section-kicker">OWNERSHIP</p><h2>Responders</h2></div>
        <span className="count-pill">{incident.responders.length}</span>
      </div>
      {error && <div className="error-alert global-alert" role="alert">{error}</div>}
      {incident.responders.length === 0 ? (
        <p className="muted quiet-empty">No responders assigned yet.</p>
      ) : (
        <ul className="incident-responders">
          {incident.responders.map((responder) => {
            const responderId = String(idOf(responder.user));
            const isOwner = responderId === String(incident.owner);
            return (
              <li key={responderId}>
                <span className="user-avatar">{responder.name.slice(0, 1).toUpperCase()}</span>
                <span className="incident-responder-name">{responder.name}{isOwner && <small>Incident owner</small>}</span>
                {canManage && !isOwner && (
                  <button className="button button-quiet compact-action" disabled={saving} onClick={() => removeResponder(responderId)}>
                    Remove
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canManage && (
        <div className="incident-responder-controls">
          <form className="stacked-form" onSubmit={addResponder}>
            <label className="form-field">
              <span>Add responder</span>
              <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)} disabled={loading}>
                <option value="">{loading ? "Loading responders…" : "Choose a responder"}</option>
                {available.map((person) => (
                  <option key={idOf(person)} value={idOf(person)}>{person.name} · {person.email}</option>
                ))}
              </select>
            </label>
            <button className="button button-secondary" disabled={saving || !selectedId}>Add responder</button>
          </form>
          {incident.responders.length > 0 && (
            <form className="stacked-form" onSubmit={changeOwner}>
              <label className="form-field">
                <span>Incident owner</span>
                <select value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
                  <option value="">No owner</option>
                  {incident.responders.map((responder) => (
                    <option key={idOf(responder.user)} value={idOf(responder.user)}>{responder.name}</option>
                  ))}
                </select>
              </label>
              <button className="button button-quiet" disabled={saving || !ownerId || ownerId === incident.owner}>Update owner</button>
            </form>
          )}
        </div>
      )}
      {!canManage && (
        <p className="meta-row"><span>Incident owner</span><strong>{incident.ownerName ?? "Unassigned"}</strong></p>
      )}
    </section>
  );
}
