import { invoke as tauriInvoke, isTauri } from "@tauri-apps/api/core";
import { accountPattern } from "./account.ts";

/**
 * checking: before the app has answered. opening and waiting: a browser sign-in is under way. verifying: paired, asking
 * the site who this is. ended: the pairing failed or was lost; `account` then says whose session it was.
 */
export type SessionPhase = "checking" | "signed-out" | "opening" | "waiting" | "verifying" | "connected" | "ended";
export type SessionState = {
  phase: SessionPhase;
  origin?: string;
  code?: string;
  /** Opaque. With the origin, kept after a lost connection, so the same person's work stays on screen. Cleared by signing out. */
  account?: string;
  error?: string;
};

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
type Deps = {
  invoke: Invoke;
  /** Drops everything held for an account that signed out, or that someone else replaced. */
  forget: (account: string) => void;
  pollMs?: number;
};

const nullBody = new Set([204, 205, 304]);

function toResponse(raw: string) {
  const { status, body, type } = JSON.parse(raw) as { status: number; body: string; type?: string };
  if (!status) throw new Error("The board service is unreachable.");
  let data: BodyInit | null = body;
  if (nullBody.has(status)) data = null;
  else if (type === "image/png") {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    data = bytes;
  }
  return new Response(data, { status, headers: type ? { "Content-Type": type } : undefined });
}

/** One paired connection for the whole app: Share, My documents and the open cloud drawing. */
export function createDesktopSession({ invoke, forget, pollMs = 1000 }: Deps) {
  const listeners = new Set<() => void>();
  const guards = new Set<() => boolean>();
  let state: SessionState = { phase: "checking" };
  // Answers from before the latest sign-in, cancel or sign-out are ignored.
  let generation = 0;
  let starting = false, verifying = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function set(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
  }

  const who = () => ({ account: state.account, origin: state.origin });
  const connected = (account?: string) => state.phase === "connected" && (!account || state.account === account);

  async function send(message: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const answer = invoke<string>("sharing_request", { body: message });
    if (!signal) return toResponse(await answer);
    return toResponse(await new Promise<string>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      answer.then(resolve, reject);
    }));
  }

  async function verify(origin: string) {
    if (verifying) return;
    verifying = true;
    const before = generation;
    try {
      const { account } = await (await send(JSON.stringify({ method: "GET", path: "/api/desktop-session" }))).json();
      if (before !== generation) return;
      if (typeof account !== "string" || !accountPattern.test(account)) throw new Error("No account.");
      if (state.account && state.account !== account) forget(state.account);
      set({ phase: "connected", origin, account });
    } catch {
      // A lost pairing shows up in the next status. Anything else is asked again.
    } finally {
      verifying = false;
    }
  }

  async function check() {
    clearTimeout(timer);
    const before = generation;
    if (!starting) {
      const value = await invoke<string>("sharing_status").catch(() => "expired");
      if (before === generation && !starting) {
        if (value.startsWith("http")) {
          if (state.phase !== "connected") {
            if (state.phase !== "verifying") set({ ...who(), phase: "verifying", origin: value });
            void verify(value);
          }
        } else if (value === "waiting") {
          if (state.phase !== "waiting") set({ ...who(), phase: "waiting" });
        } else if (value === "expired") {
          if (state.phase !== "ended") set({ ...who(), phase: "ended" });
        } else if (state.phase === "checking") set({ phase: "signed-out" });
      }
    }
    clearTimeout(timer);
    if (starting || ["waiting", "verifying", "connected"].includes(state.phase)) timer = setTimeout(() => void check(), pollMs);
  }

  async function signIn() {
    const attempt = ++generation;
    const { account } = state;
    starting = true;
    set({ ...who(), phase: "opening" });
    try {
      const code = await invoke<string>("start_sharing");
      if (generation !== attempt) {
        // Canceled while the browser was opening. A newer sign-in has already replaced this one.
        if (!starting) await invoke("stop_sharing");
        return;
      }
      set({ ...who(), phase: "waiting", code });
    } catch {
      if (generation === attempt) {
        set({ ...who(), phase: account ? "ended" : "signed-out", error: "Could not open the browser. Check your default browser and try again." });
      }
    } finally {
      if (generation === attempt) starting = false;
    }
    void check();
  }

  /** Stops a sign-in that hasn't finished. Work from a lost session stays as it was. */
  async function cancel() {
    if (!["opening", "waiting"].includes(state.phase)) return;
    generation++;
    starting = false;
    set({ ...who(), phase: state.account ? "ended" : "signed-out" });
    await invoke("stop_sharing").catch(() => {});
  }

  async function signOut() {
    generation++;
    starting = false;
    const { account } = state;
    // Listeners close the open cloud drawing before its data goes.
    set({ phase: "signed-out" });
    if (account) forget(account);
    await invoke("stop_sharing").catch(() => {});
  }

  /** Sends one allowed request through the paired browser. With an account, only while that account is connected. */
  async function relay(message: string, signal?: AbortSignal, account?: string) {
    if (!connected(account)) throw new Error("Not connected.");
    try {
      return await send(message, signal);
    } catch (error) {
      // Learn about a lost pairing now, so callers can tell it from a slow network.
      if (!signal?.aborted) await check();
      throw error;
    }
  }

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    check, signIn, cancel, signOut, relay, connected,
    /** An open drawing registers whether it holds edits that couldn't be stored anywhere. */
    guard(unsafe: () => boolean) {
      guards.add(unsafe);
      return () => { guards.delete(unsafe); };
    },
    unsafe: () => [...guards].some(unsafe => unsafe()),
  };
}

export type DesktopSession = ReturnType<typeof createDesktopSession>;

const forgetters = new Set<(account: string) => void>();
/** Modules that hold account data register here once, so signing out clears all of it. */
export function onForget(forget: (account: string) => void) {
  forgetters.add(forget);
}

let shared: DesktopSession | undefined;
export function desktopSession() {
  if (!shared) {
    shared = createDesktopSession({ invoke: tauriInvoke, forget: account => { for (const forget of forgetters) forget(account); } });
    if (isTauri()) void shared.check();
  }
  return shared;
}
