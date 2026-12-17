import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import IncidentSeverityBadge from "./IncidentSeverityBadge.jsx";
import IncidentStatusBadge from "./IncidentStatusBadge.jsx";
import { incidentApi } from "./api.js";

const pageSize = 10;
const statuses = ["Open", "Investigating", "Mitigated", "Resolved", "Closed"];
const severities = ["SEV-1", "SEV-2", "SEV-3", "SEV-4"];

function formatDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

export default function IncidentDashboard() {
  const [incidents, setIncidents] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: pageSize, total: 0, pages: 0 });
  const [filters, setFilters] = useState({ status: "", severity: "" });
  const [searchDraft, setSearchDraft] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [reloadCount, setReloadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    incidentApi.list(
      { ...filters, q: query, page, limit: pageSize },
      { signal: controller.signal }
    )
      .then((result) => {
        setIncidents(result.items);
        setPagination(result.pagination);
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filters, query, page, reloadCount]);

  function updateFilter(event) {
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
    setPage(1);
  }

  function submitSearch(event) {
    event.preventDefault();
    setQuery(searchDraft.trim());
    setPage(1);
  }

  const first = pagination.total ? (pagination.page - 1) * pagination.limit + 1 : 0;
  const last = Math.min(first + incidents.length - 1, pagination.total);
  const range = pagination.total ? `${first}-${last} of ${pagination.total}` : "No incidents";

  return (
    <main className="page-container">
      <section className="page-heading">
        <div>
          <p className="section-kicker">PRODUCTION OPERATIONS</p>
          <h1>Incidents</h1>
          <p className="page-subtitle">Coordinate response, preserve investigation context, and track recovery.</p>
        </div>
        <Link className="button button-primary" to="/incidents/new">＋ Create incident</Link>
      </section>

      <section className="summary-strip incident-summary" aria-label="Incident summary">
        <div className="summary-icon">!</div>
        <div><strong>{pagination.total}</strong><span>visible incidents</span></div>
        <div className="summary-divider" />
        <p>Access is scoped to your role and incident participation.</p>
      </section>

      <section className="panel bug-panel">
        <div className="panel-header">
          <div><h2>Incident queue</h2><p className="muted">{range}</p></div>
        </div>
        <form className="filter-toolbar" onSubmit={submitSearch}>
          <label className="search-field">
            <span className="sr-only">Search incidents</span>
            <span className="search-icon" aria-hidden="true">⌕</span>
            <input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search title, description, incident or bug ID"
            />
          </label>
          <label className="filter-field">
            <span className="sr-only">Filter by status</span>
            <select name="status" value={filters.status} onChange={updateFilter}>
              <option value="">All statuses</option>
              {statuses.map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span className="sr-only">Filter by severity</span>
            <select name="severity" value={filters.severity} onChange={updateFilter}>
              <option value="">All severities</option>
              {severities.map((severity) => <option key={severity}>{severity}</option>)}
            </select>
          </label>
          <button className="button button-quiet search-submit" type="submit">Search</button>
        </form>

        {error && (
          <div className="state-card error-alert" role="alert">
            <strong>Couldn’t load incidents</strong><span>{error}</span>
            <button className="button button-quiet" onClick={() => setReloadCount((count) => count + 1)}>
              Try again
            </button>
          </div>
        )}
        {!error && loading && <div className="state-card" role="status"><span className="loading-spinner" /> Loading incidents…</div>}
        {!error && !loading && incidents.length === 0 && (
          <div className="state-card empty-state">
            <div className="empty-icon">✓</div>
            <strong>No incidents found</strong>
            <span>Try changing your filters or create an incident.</span>
            <Link className="button button-primary" to="/incidents/new">Create incident</Link>
          </div>
        )}
        {!error && !loading && incidents.length > 0 && (
          <>
            <div className="table-scroll">
              <table className="bug-table incident-table">
                <thead>
                  <tr><th>Incident</th><th>Severity</th><th>Status</th><th>Owner</th><th>Reporter</th><th>Updated</th></tr>
                </thead>
                <tbody>
                  {incidents.map((incident) => (
                    <tr key={incident.incidentId}>
                      <td className="bug-title-cell">
                        <Link to={`/incidents/${encodeURIComponent(incident.incidentId)}`}>
                          <span className="bug-id">{incident.incidentId}</span>
                          <strong>{incident.title}</strong>
                          {incident.sourceBugId && <small>Escalated from {incident.sourceBugId}</small>}
                        </Link>
                      </td>
                      <td><IncidentSeverityBadge severity={incident.severity} /></td>
                      <td><IncidentStatusBadge status={incident.status} /></td>
                      <td>{incident.ownerName ?? <span className="unassigned">Unassigned</span>}</td>
                      <td>{incident.reporterName}</td>
                      <td>{formatDate(incident.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination-bar">
              <span className="muted">{range}</span>
              <div className="pagination-actions">
                <button className="button button-quiet" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button>
                <span>Page {pagination.page} of {Math.max(pagination.pages, 1)}</span>
                <button className="button button-quiet" disabled={page >= pagination.pages || loading} onClick={() => setPage((value) => value + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
