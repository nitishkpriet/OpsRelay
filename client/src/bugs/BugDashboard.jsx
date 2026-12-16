import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { bugApi } from "./api.js";

const pageSize = 10;

function formatDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(value));
}

function StatusBadge({ status }) {
  return <span className={`status-badge status-${status.toLowerCase().replaceAll(" ", "-")}`}>{status}</span>;
}

function SeverityBadge({ severity }) {
  return <span className={`severity-label severity-${severity.toLowerCase()}`}>{severity}</span>;
}

export default function BugDashboard() {
  const { user } = useAuth();
  const [bugs, setBugs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: pageSize, total: 0, pages: 0 });
  const [developers, setDevelopers] = useState([]);
  const [filters, setFilters] = useState({ status: "", severity: "", priority: "", assigneeId: "" });
  const [searchDraft, setSearchDraft] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [reloadCount, setReloadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [developerError, setDeveloperError] = useState("");
  const canFilterAssignee = ["admin", "tester"].includes(user.role);

  useEffect(() => {
    if (!canFilterAssignee) return undefined;
    let active = true;
    bugApi.developers()
      .then(({ developers: eligible }) => {
        if (active) setDevelopers(eligible);
      })
      .catch((requestError) => {
        if (active) setDeveloperError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [canFilterAssignee]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const timer = setTimeout(() => {
      bugApi.list({ ...filters, q: query, page, limit: pageSize }, { signal: controller.signal })
        .then((result) => {
          setBugs(result.items);
          setPagination(result.pagination);
        })
        .catch((requestError) => {
          if (requestError.name !== "AbortError") setError(requestError.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [filters, query, page, reloadCount]);

  const range = useMemo(() => {
    if (!pagination.total) return "No issues";
    const first = (pagination.page - 1) * pagination.limit + 1;
    const last = Math.min(first + bugs.length - 1, pagination.total);
    return `${first}-${last} of ${pagination.total}`;
  }, [pagination, bugs.length]);

  function updateFilter(event) {
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
    setPage(1);
  }

  function submitSearch(event) {
    event.preventDefault();
    setQuery(searchDraft.trim());
    setPage(1);
  }

  return (
    <main className="page-container">
      <section className="page-heading">
        <div>
          <p className="section-kicker">DEVELOPMENT QUALITY</p>
          <h1>Bug reports</h1>
          <p className="page-subtitle">Track, investigate, and verify issues across your team.</p>
        </div>
        <Link className="button button-primary" to="/bugs/new"><span aria-hidden="true">＋</span> Report a bug</Link>
      </section>

      <section className="summary-strip" aria-label="Issue summary">
        <div className="summary-icon">⌁</div>
        <div><strong>{pagination.total}</strong><span>matching issues</span></div>
        <div className="summary-divider" />
        <p>Keep investigation details connected from first report through QA.</p>
      </section>

      <section className="panel bug-panel">
        <div className="panel-header">
          <div>
            <h2>All issues</h2>
            <p className="muted">{range}</p>
          </div>
        </div>
        <form className="filter-toolbar" onSubmit={submitSearch}>
          <label className="search-field">
            <span className="sr-only">Search bugs</span>
            <span className="search-icon" aria-hidden="true">⌕</span>
            <input name="q" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search title, description or bug ID" />
          </label>
          <label className="filter-field">
            <span className="sr-only">Filter by status</span>
            <select name="status" value={filters.status} onChange={updateFilter}>
              <option value="">All statuses</option>
              {["Open", "Assigned", "In Progress", "Fixed", "Ready for QA", "Closed", "Reopened"].map((status) =>
                <option key={status}>{status}</option>
              )}
            </select>
          </label>
          <label className="filter-field">
            <span className="sr-only">Filter by severity</span>
            <select name="severity" value={filters.severity} onChange={updateFilter}>
              <option value="">All severities</option>
              {["Critical", "High", "Medium", "Low"].map((severity) => <option key={severity}>{severity}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span className="sr-only">Filter by priority</span>
            <select name="priority" value={filters.priority} onChange={updateFilter}>
              <option value="">All priorities</option>
              {["P1", "P2", "P3", "P4"].map((priority) => <option key={priority}>{priority}</option>)}
            </select>
          </label>
          {canFilterAssignee && (
            <label className="filter-field">
              <span className="sr-only">Filter by assignee</span>
              <select name="assigneeId" value={filters.assigneeId} onChange={updateFilter}>
                <option value="">All developers</option>
                {developers.map((developer) =>
                  <option key={developer._id ?? developer.id} value={developer._id ?? developer.id}>{developer.name}</option>
                )}
              </select>
            </label>
          )}
          <button className="button button-quiet search-submit" type="submit">Search</button>
        </form>

        {developerError && <p className="inline-warning" role="status">Assignee filtering unavailable: {developerError}</p>}
        {error && <div className="state-card error-alert" role="alert"><strong>Couldn’t load issues</strong><span>{error}</span><button className="button button-quiet" onClick={() => setReloadCount((current) => current + 1)}>Try again</button></div>}
        {!error && loading && <div className="state-card" role="status"><span className="loading-spinner" /> Loading bug reports…</div>}
        {!error && !loading && bugs.length === 0 && (
          <div className="state-card empty-state">
            <div className="empty-icon">✓</div>
            <strong>No bug reports found</strong>
            <span>Try changing your filters, or report the first issue.</span>
            <Link className="button button-primary" to="/bugs/new">Create bug report</Link>
          </div>
        )}
        {!error && !loading && bugs.length > 0 && (
          <>
            <div className="table-scroll">
              <table className="bug-table">
                <thead>
                  <tr><th>Bug</th><th>Severity</th><th>Priority</th><th>Status</th><th>Reporter</th><th>Assignee</th><th>Updated</th></tr>
                </thead>
                <tbody>
                  {bugs.map((bug) => (
                    <tr key={bug.bugId}>
                      <td className="bug-title-cell">
                        <Link to={`/bugs/${encodeURIComponent(bug.bugId)}`}>
                          <span className="bug-id">{bug.bugId}</span>
                          <strong>{bug.title}</strong>
                        </Link>
                      </td>
                      <td><SeverityBadge severity={bug.severity} /></td>
                      <td><span className="priority-label">{bug.priority}</span></td>
                      <td><StatusBadge status={bug.status} /></td>
                      <td>{bug.reporterName}</td>
                      <td>{bug.assigneeName ?? <span className="unassigned">Unassigned</span>}</td>
                      <td>{formatDate(bug.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination-bar">
              <span className="muted">{range}</span>
              <div className="pagination-actions">
                <button className="button button-quiet" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Previous</button>
                <span>Page {pagination.page} of {Math.max(pagination.pages, 1)}</span>
                <button className="button button-quiet" disabled={page >= pagination.pages || loading} onClick={() => setPage((current) => current + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
