export default function IncidentStatusBadge({ status }) {
  return (
    <span className={`incident-status-badge incident-status-${status.toLowerCase()}`}>
      {status}
    </span>
  );
}
