export default function IncidentSeverityBadge({ severity }) {
  return (
    <span className={`incident-severity-badge incident-severity-${severity.toLowerCase()}`}>
      {severity}
    </span>
  );
}
