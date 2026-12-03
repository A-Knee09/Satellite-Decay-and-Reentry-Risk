type StateProps = { message?: string; onRetry?: () => void };

export function LoadingState({ message = "Loading records…" }: StateProps) {
  return <div className="state-panel" role="status"><span className="loader" />{message}</div>;
}

export function ErrorState({ message = "Could not reach the API.", onRetry }: StateProps) {
  return <div className="state-panel error-state" role="alert"><strong>Data unavailable</strong><span>{message}</span>{onRetry && <button className="button button-light" onClick={onRetry}>Try again</button>}</div>;
}

export function EmptyState({ title = "No records found", message = "This view will fill with Space-Track records after the first successful data sync." }: { title?: string; message?: string }) {
  return <div className="empty-state"><span className="empty-orbit">◎</span><strong>{title}</strong><p>{message}</p></div>;
}
