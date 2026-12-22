import { useEffect, useRef, useState } from "react";
import { readSnapshot } from "./bridge";
import type { Snapshot } from "./bridge";

export type BridgeEvent = { id: number; at: number; message: string; state: "connected" | "offline" };

export function useBridge(paused: boolean, refresh: number) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [receivedAt, setReceivedAt] = useState<number>();
  const [error, setError] = useState("");
  const [events, setEvents] = useState<BridgeEvent[]>([]);
  const lastRefresh = useRef(-1);

  useEffect(() => {
    if (paused && lastRefresh.current === refresh) return;
    lastRefresh.current = refresh;
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    function record(state: BridgeEvent["state"], message: string) {
      const at = Date.now();
      setEvents(previous => {
        if (previous[0]?.state === state) return previous;
        return [{ id: (previous[0]?.id ?? 0) + 1, at, state, message }, ...previous].slice(0, 30);
      });
    }

    async function update() {
      try {
        const data = await readSnapshot(request.signal);
        if (request.signal.aborted) return;
        setSnapshot(data);
        setReceivedAt(Date.now());
        setError("");
        record("connected", "Bridge connection established");
      } catch (cause) {
        if (request.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        record("offline", "Bridge connection interrupted");
      }

      if (!paused && !request.signal.aborted) timer = setTimeout(update, 1000);
    }

    void update();
    return () => {
      request.abort();
      clearTimeout(timer);
    };
  }, [paused, refresh]);

  return { snapshot, receivedAt, error, events };
}
