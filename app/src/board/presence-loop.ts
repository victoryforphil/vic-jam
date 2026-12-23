import type { Beat, ClientKind, Company, Here } from "./presence.ts";

/** Milliseconds between beats. The room forgets a window after `presenceTtl`, which is longer than any of the first four. */
export const cadence = { together: 1000, alone: 4000, idle: 10_000, hidden: 20_000, retry: 30_000 };
const idleAfter = 120_000;
export const nobody: Company = { peers: [] };

/**
 * Beats while this window is open: about every second while someone else is looking too, slowly when alone, idle or in
 * the background, and not at all when `ready` says no. A failure only slows it down. It never touches saving.
 */
export function presenceLoop({ kind, name, ready, here, send, onChange }: {
  kind: ClientKind;
  name: () => string;
  ready: () => boolean;
  here: () => Here;
  send: (beat: Beat, signal?: AbortSignal) => Promise<Company>;
  onChange: (company: Company) => void;
}) {
  let client = "", company = nobody, shown = JSON.stringify(nobody);
  let on = false, joined = false, failures = 0, last = 0, due = 0, activeAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;

  function show(next: Company) {
    const text = JSON.stringify(next);
    if (text === shown) return;
    company = next;
    shown = text;
    activeAt = Date.now(); // Someone else moving counts as activity here, so watching stays smooth.
    onChange(next);
  }

  function delay() {
    if (failures) return Math.min(cadence.retry, 2000 * 2 ** (failures - 1));
    if (!here().visible) return cadence.hidden;
    const quiet = Date.now() - activeAt > idleAfter;
    if (company.peers.some(peer => peer.visible)) return quiet ? cadence.alone : cadence.together;
    return quiet ? cadence.idle : cadence.alone;
  }

  function schedule(wait: number) {
    clearTimeout(timer);
    due = Date.now() + wait;
    timer = setTimeout(() => void beat(), wait);
  }

  async function beat() {
    clearTimeout(timer);
    if (!on || request) return;
    if (!ready()) {
      show(nobody);
      return schedule(cadence.alone);
    }
    const current = request = new AbortController();
    last = Date.now();
    joined = true;
    try {
      const next = await send({ client, kind, name: name(), ...here() }, current.signal);
      if (request !== current) return;
      failures = 0;
      show(next);
    } catch {
      if (request !== current) return;
      // One lost beat is noise. After two, stop claiming to know who is here.
      if (++failures > 1) show(nobody);
    }
    request = undefined;
    schedule(delay());
  }

  return {
    start() {
      if (on) return;
      on = true;
      // Each start is a new window to the room, so a late goodbye from before can't remove it.
      client = crypto.randomUUID();
      failures = 0;
      activeAt = Date.now();
      void beat();
    },
    stop() {
      if (!on) return;
      on = false;
      clearTimeout(timer);
      request?.abort();
      request = undefined;
      if (joined) void send({ client, kind, name: name(), visible: false, editing: false, cursor: null, trail: [], leave: true }).catch(() => {});
      joined = false;
      show(nobody);
    },
    /** The person did something. Beat sooner if the current wait is longer than an active window's. */
    wake() {
      activeAt = Date.now();
      if (!on || request) return;
      const next = Math.max(0, last + delay() - Date.now());
      if (Date.now() + next < due) schedule(next);
    },
    /** Shown, hidden or back online: say so now. */
    now() {
      failures = 0;
      activeAt = Date.now();
      if (on) void beat();
    },
  };
}
