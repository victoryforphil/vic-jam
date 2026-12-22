import { formatAge } from "../../shell-state";
import { Button } from "../instrument/button";
import { Notice } from "../instrument/notice";

export function OfflineBanner({ error, ageMs, paused, onRetry }: {
  error: string;
  ageMs?: number;
  paused: boolean;
  onRetry: () => void;
}) {
  const message = `${error} ${ageMs === undefined ? "No snapshot received yet." : "Displays hold the last snapshot."}`;
  return <Notice className="deck-fault" variant="banner" tone="warning" title="Bridge offline"
    meta={[
      { key: "age", label: "Data age", value: formatAge(ageMs) },
      { key: "retry", label: "Retry", value: paused ? "Paused" : "1 s", priority: "low" },
    ]}
    actions={<Button size="sm" variant="ghost" onClick={onRetry}>Retry now</Button>}>{message}</Notice>;
}
