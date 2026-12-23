import { isTauri } from "@tauri-apps/api/core";
import { Bot, Globe, LocateFixed, Monitor } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from "react";
import { Button } from "../components/instrument/button";
import { useMediaQuery } from "../use-media-query";
import type { CloudSync } from "./cloud-sync";
import type { Point } from "./model";
import { initials, nameLimit } from "./display-name";
import { displayName, setDisplayName, useDisplayName } from "./name-preference";
import { presenceNames, type ClientKind, type Company, type Peer, type PeerKind, type Seat } from "./presence";
import { cadence, nobody, presenceLoop } from "./presence-loop";
import "./presence.css";

const self: ClientKind = isTauri() ? "desktop" : "web";
const icons = { web: Globe, desktop: Monitor, agent: Bot };
// White text reads on every one of these.
export const colors = ["#7655e4", "#0b7a66", "#b4480f", "#1d6fb8", "#a83279", "#5b6b12", "#8a5a00", "#b3263a"];

type PresenceStore = { subscribe: (listener: () => void) => () => void; company: () => Company };

/** Joins the board's room while this editor is open. Peers live outside the editor's state, so a beat never redraws it. */
export function usePresence(cloud: CloudSync | undefined, here: () => { cursor: Point | null; trail: Point[]; editing: boolean }): PresenceStore {
  const latest = useRef(here);
  useLayoutEffect(() => { latest.current = here; });
  const [store] = useState(() => {
    let company = nobody;
    const listeners = new Set<() => void>();
    return {
      company: () => company,
      set(next: Company) { company = next; for (const listener of listeners) listener(); },
      subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
  });

  useEffect(() => {
    if (!cloud?.presence) return;
    const loop = presenceLoop({
      kind: self, name: displayName, ready: cloud.reachable, send: cloud.presence, onChange: store.set,
      here() {
        const visible = document.visibilityState === "visible";
        const { cursor, trail, editing } = latest.current();
        const unsaved = ["Pending", "Saving…"].includes(cloud.snapshot().status);
        return { visible, ...(visible ? { cursor, trail } : { cursor: null, trail: [] }), editing: editing || unsaved };
      },
    });
    loop.start();
    const events: [EventTarget, string, () => void][] = [
      [window, "pointermove", loop.wake], [window, "keydown", loop.wake], [window, "focus", loop.wake],
      [window, "online", loop.now], [document, "visibilitychange", loop.now],
      // A page kept for the Back button leaves the room, and joins again if it comes back.
      [window, "pagehide", loop.stop], [window, "pageshow", loop.start],
    ];
    for (const [target, name, run] of events) target.addEventListener(name, run, { passive: true });
    return () => {
      for (const [target, name, run] of events) target.removeEventListener(name, run);
      loop.stop();
    };
  }, [cloud, store]);
  return store;
}

/** Keeps another session's save away from a gesture, an open label or typed text, then lets it in. */
export function useRemoteHold(cloud: CloudSync | undefined, busy: () => boolean) {
  const latest = useRef(busy);
  useLayoutEffect(() => {
    latest.current = busy;
    cloud?.settle();
  });
  useEffect(() => {
    if (!cloud) return;
    const release = cloud.hold(() => latest.current() || typingHere());
    // Leaving a field saves it first.
    const left = () => { setTimeout(cloud.settle); };
    window.addEventListener("focusout", left);
    window.addEventListener("blur", left);
    return () => {
      release();
      window.removeEventListener("focusout", left);
      window.removeEventListener("blur", left);
    };
  }, [cloud]);
}

const controls = new Set(["button", "checkbox", "color", "radio", "range"]);
/** The caret is in a text field of the window in use. A field left behind in another window doesn't count. */
function typingHere() {
  const field = document.activeElement;
  if (!document.hasFocus() || !(field instanceof HTMLElement)) return false;
  // A comment isn't part of the drawing, so writing one holds nothing back.
  if (field.closest("[data-comments]")) return false;
  return field.isContentEditable || field instanceof HTMLTextAreaElement && !field.readOnly ||
    field instanceof HTMLInputElement && !field.readOnly && !controls.has(field.type);
}

const useCompany = (store: PresenceStore) => useSyncExternalStore(store.subscribe, store.company, store.company);
const colorOf = (seat?: Seat) => ({ "--peer": seat ? colors[seat.color % colors.length] : undefined }) as CSSProperties;

/** The badge is the kind of window, so two people with one name, or two windows of one person, still differ. */
function Avatar({ seat, kind, name, away }: { seat?: Seat; kind: PeerKind; name?: string; away?: boolean }) {
  const Icon = icons[kind];
  // An agent is not a person: no initials and no pointer color.
  if (kind === "agent") return <span className="presence-avatar" data-agent="" aria-hidden="true"><Icon /></span>;
  return <span className="presence-avatar" style={colorOf(seat)} data-away={away ? "" : undefined} aria-hidden="true">
    {name === undefined ? "Me" : initials(name)}<Icon />
  </span>;
}

/** Your own name, saved on Enter or on leaving the field. Escape puts the old one back. */
export function NameField() {
  const name = useDisplayName();
  const [draft, setDraft] = useState(name);
  useEffect(() => { setDraft(name); }, [name]);
  function save() {
    if (!setDisplayName(draft)) setDraft(name);
  }
  return <label className="presence-name">
    <span>Your name</span>
    <input value={draft} maxLength={nameLimit} autoComplete="off" spellCheck={false} onChange={event => setDraft(event.target.value)}
      onFocus={event => event.target.select()} onBlur={save}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") save();
        else if (event.key === "Escape" && draft !== name) { event.preventDefault(); setDraft(name); }
      }} />
    <small>Other people on shared boards see this name. Your account and email stay private.</small>
  </label>;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * Everyone with this board open, as a stack of avatars that opens a list. MCP agents share one labeled chip, which is
 * never folded into "+N". Nothing shows while this is the only window.
 */
export function PresenceStack({ store, find }: { store: PresenceStore; find: (at: Point) => void }) {
  const { self: seat, peers } = useCompany(store);
  const id = useId(), panel = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const phone = useMediaQuery("(max-width: 560px)");
  if (!peers.length) return null;
  const [me, ...names] = presenceNames(self, peers);
  const people = peers.filter(peer => peer.kind !== "agent"), agents = peers.length - people.length;
  // On a phone the agent chip takes the room of two faces, which "+N" then counts.
  const most = phone && agents ? 1 : 3;
  const doing = (peer: Peer) => peer.kind === "agent" ? `Active recently · ${peer.mine ? "your account" : "another account"}`
    : peer.editing ? "Editing" : !peer.visible ? "In the background" : peer.cursor ? "Looking around" : "Idle";
  return <>
    <button ref={trigger} type="button" className="presence" popoverTarget={id} aria-haspopup="dialog"
      aria-label={agents ? `${count(people.length + 1, "window")} open, ${count(agents, "MCP agent")} active recently`
        : `${peers.length + 1} windows have this board open`} title="Who is here"
      onClick={() => {
        const at = trigger.current!.getBoundingClientRect(), box = panel.current!;
        box.style.top = `${at.bottom + 12}px`;
        box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - 268))}px`;
      }}>
      <Avatar seat={seat} kind={self} />
      {people.slice(0, most).map(peer => <Avatar key={peer.id} seat={peer} kind={peer.kind} name={peer.mine ? undefined : peer.name} away={!peer.visible} />)}
      {people.length > most && <span className="presence-avatar more">+{people.length - most}</span>}
      {agents > 0 && <span className="presence-agents" aria-hidden="true"><Bot />MCP{agents > 1 && ` ×${agents}`}</span>}
    </button>
    <div id={id} ref={panel} className="presence-list" popover="auto" role="dialog" aria-label="Who is here" onKeyDown={event => event.stopPropagation()}>
      <ul>
        <li><Avatar seat={seat} kind={self} /><div><strong>You · {me.where}</strong><small>This window</small></div></li>
        {peers.map((peer, index) => <li key={peer.id}>
          <Avatar seat={peer} kind={peer.kind} name={peer.mine ? undefined : peer.name} away={!peer.visible} />
          <div>
            <strong title={peer.name}><bdi>{names[index].who}</bdi>{peer.kind === "agent"
              ? <> <span className="presence-chip">{names[index].where}</span></> : <> · {names[index].where}</>}</strong>
            <small>{doing(peer)}</small>
          </div>
          {peer.cursor && <Button variant="ghost" iconOnly icon={<LocateFixed />} title="Go to their pointer"
            aria-label={`Go to the pointer of ${names[index].who} · ${names[index].where}`}
            onClick={() => { panel.current?.hidePopover(); find(peer.cursor!); }} />}
        </li>)}
      </ul>
      <NameField />
    </div>
  </>;
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const place = ({ x, y }: Point) => `translate(${x}px, ${y}px)`;

function Cursor({ peer, who, where, zoom }: { peer: Peer & { cursor: Point }; who: string; where: string; zoom: number }) {
  const root = useRef<HTMLDivElement>(null);
  const [resting, rest] = useState(false);
  const { x, y } = peer.cursor, path = JSON.stringify(peer.trail);
  // Replay the way the pointer really took over the time until the next beat, starting from what is on screen now.
  useLayoutEffect(() => {
    const element = root.current!, from = element.style.transform && getComputedStyle(element).transform;
    element.getAnimations().forEach(animation => animation.cancel());
    element.style.transform = place({ x, y });
    if (from && !still()) {
      element.animate([from, ...(JSON.parse(path) as Point[]).map(place), place({ x, y })].map(transform => ({ transform })), { duration: cadence.together });
    }
  }, [x, y, path]);
  // The label steps back once the pointer rests, so it doesn't cover what is being read.
  useEffect(() => {
    rest(false);
    const timer = setTimeout(() => rest(true), 5000);
    return () => clearTimeout(timer);
  }, [x, y, peer.editing]);
  return <div ref={root} className="peer-cursor" style={colorOf(peer)} data-resting={resting ? "" : undefined}>
    <div style={{ transform: `scale(${1 / zoom})` }}>
      <svg viewBox="0 0 18 20"><path d="M2 1.5 16 9l-6.3 1.8L6.4 17Z" /></svg>
      <span><bdi>{who}</bdi> · {where}{peer.editing && <i />}</span>
    </div>
  </div>;
}

const pointing = (peer: Peer): peer is Peer & { cursor: Point } => peer.visible && !!peer.cursor;

/** Pointers of the other windows, in board coordinates, so this view can pan and zoom without moving them. */
export function PeerCursors({ store, zoom }: { store: PresenceStore; zoom: number }) {
  const { peers } = useCompany(store);
  const names = presenceNames(self, peers);
  return <div className="peer-cursors" aria-hidden="true">{peers.map((peer, index) => pointing(peer) &&
    <Cursor key={peer.id} peer={peer} zoom={zoom} who={names[index + 1].who} where={names[index + 1].where} />)}</div>;
}

/** A pointer outside this view shows as a small marker on the nearest edge, turned toward it. */
export function PeerEdges({ store, cam, canvas }: { store: PresenceStore; cam: Point & { zoom: number }; canvas: RefObject<HTMLElement | null> }) {
  const { peers } = useCompany(store);
  if (!canvas.current || !peers.length) return null;
  const { clientWidth: width, clientHeight: height } = canvas.current;
  return <div className="peer-edges" aria-hidden="true">{peers.map(peer => {
    if (!pointing(peer)) return null;
    const at = { x: cam.x + peer.cursor.x * cam.zoom, y: cam.y + peer.cursor.y * cam.zoom };
    if (at.x >= 0 && at.y >= 0 && at.x <= width && at.y <= height) return null;
    // Clear of the title bar above and the tools below.
    const x = Math.max(22, Math.min(width - 22, at.x)), y = Math.max(84, Math.min(height - 132, at.y));
    return <div key={peer.id} className="peer-edge" style={{ ...colorOf(peer), left: x, top: y, "--turn": `${Math.atan2(at.y - y, at.x - x)}rad` } as CSSProperties}>
      <Avatar seat={peer} kind={peer.kind} name={peer.mine ? undefined : peer.name} />
    </div>;
  })}</div>;
}

/** Says why the board changed by itself, or why it hasn't yet. */
export function RemoteNote({ remote, waiting }: { remote: number; waiting?: boolean }) {
  const [told, tell] = useState(remote);
  useEffect(() => {
    if (told === remote) return;
    const timer = setTimeout(() => tell(remote), 4000);
    return () => clearTimeout(timer);
  }, [told, remote]);
  const text = waiting ? "Another session saved. Its version shows when you finish this edit." : told !== remote ? "Updated from another session" : "";
  return <span role="status" className="remote-note" hidden={!text}>{text}</span>;
}
