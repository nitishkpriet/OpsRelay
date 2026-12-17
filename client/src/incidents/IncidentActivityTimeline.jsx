import { useEffect, useState } from "react";
import { incidentApi } from "./api.js";

function dateTime(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

export default function IncidentActivityTimeline({ incidentId, refreshToken }) {
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, pages: 0 });
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    incidentApi.timeline(incidentId, { page, limit: 10 }, { signal: controller.signal })
      .then((result) => {
        setItems(result.items);
        setPagination(result.pagination);
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      });
    return () => controller.abort();
  }, [incidentId, page, refreshToken]);

  return (
    <section className="panel detail-card incident-detail-card activity-card">
      <div className="panel-header">
        <div><p className="section-kicker">AUDIT TRAIL</p><h2>Activity</h2></div>
        <span className="count-pill">{pagination.total}</span>
      </div>
      {error && <p className="inline-warning" role="alert">{error}</p>}
      {!error && items.length === 0 && <p className="muted quiet-empty">No activity recorded yet.</p>}
      {items.length > 0 && (
        <ol className="activity-timeline">
          {items.map((entry, index) => (
            <li className="activity-entry" key={entry._id ?? `${entry.type}-${index}`}>
              <span className={`activity-dot activity-${entry.type}`} />
              <div>
                <strong>{entry.actorName}</strong>
                <p>{entry.message}</p>
                <time>{dateTime(entry.createdAt)}</time>
              </div>
            </li>
          ))}
        </ol>
      )}
      {pagination.pages > 1 && (
        <div className="pagination-actions incident-timeline-pagination">
          <button className="button button-quiet" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Newer</button>
          <span>Page {page} of {pagination.pages}</span>
          <button className="button button-quiet" disabled={page >= pagination.pages} onClick={() => setPage((value) => value + 1)}>Older</button>
        </div>
      )}
    </section>
  );
}
