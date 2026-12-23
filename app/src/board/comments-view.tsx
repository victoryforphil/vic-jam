import { ArrowUp, CircleCheck, MessageCircle, MessageCirclePlus, RotateCcw, Unlink, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Button } from "../components/instrument/button";
import { BoardServiceError } from "./cloud";
import { cloudAccess } from "./cloud-access";
import type { CloudSync } from "./cloud-sync";
import { authorNames, bodyLimit, cleanBody, placeOf, type Anchor, type Author, type Conversation } from "./comments";
import { commentStore, seenStorage, type CommentStore } from "./comment-store";
import { initials } from "./display-name";
import { fullTime, whenText } from "./library-time";
import type { BoardNode, Point } from "./model";
import { displayName, useDisplayName } from "./name-preference";
import { colors, NameField } from "./presence-view";
import "./comments.css";

type Camera = Point & { zoom: number };
type Nodes = ReadonlyMap<string, BoardNode>;
type Who = (author: Author) => string;

/**
 * The open board's conversations and which one is on screen. Comments live outside the editor's state, so one that
 * arrives redraws only what shows it. Undefined without a cloud board that takes comments.
 */
export function useComments(cloud: CloudSync | undefined, board: string) {
  const store = useMemo(() => cloud?.comments && commentStore({ send: cloud.comments, seen: seenStorage(board, cloudAccess().storage) }), [cloud, board]);
  /** A thread, or the place of one that isn't written yet. */
  const [active, setActive] = useState<{ thread: string; anchor?: undefined } | { thread?: undefined; anchor: Anchor }>();
  const [placing, place] = useState<{ over?: string }>();
  // Words not posted yet, by thread. Closing a card, or a failure, never loses them.
  const [words] = useState(() => new Map<string, string>());
  // Where each item was last seen here. The room learns the same once the removal is saved.
  const [places] = useState(() => new Map<string, Point>());
  useEffect(() => {
    if (!store || !cloud) return;
    const release = cloud.onComments(store.noticed);
    return () => { release(); store.stop(); };
  }, [store, cloud]);

  if (!store) return;
  return {
    store, active, placing, place, words,
    show(thread: string) { place(undefined); setActive({ thread }); },
    compose(anchor: Anchor) { place(undefined); setActive({ anchor }); },
    close() { setActive(undefined); },
    where(id: string, anchor: Anchor, nodes: Nodes) {
      const { point, lost } = placeOf(anchor, nodes);
      if (!lost) places.set(id, point);
      return { point: lost ? places.get(id) ?? point : point, lost };
    },
  };
}
export type Comments = NonNullable<ReturnType<typeof useComments>>;

const useSnapshot = (store: CommentStore) => useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);

function useNames(conversations: readonly Conversation[]): Who {
  return useMemo(() => authorNames(conversations.flatMap(({ comments, resolved }) => [...comments, ...resolved ? [resolved] : []])), [conversations]);
}

function useNow() {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return Math.max(now, Date.now());
}

const colorOf = ({ author }: Author) => ({ "--peer": colors[(author - 1) % colors.length] }) as CSSProperties;
const letters = ({ mine, name }: Author) => mine ? "Me" : initials(name);
const Avatar = ({ by }: { by: Author }) => <span className="comment-avatar" style={colorOf(by)} aria-hidden="true">{letters(by)}</span>;
const When = ({ time, now }: { time: number; now: number }) =>
  <time dateTime={new Date(time).toISOString()} title={fullTime(time)}>{whenText(time, now)}</time>;
const count = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/** Open threads as bubbles whose lower left corner is the exact place. They keep their size at any zoom. */
export function CommentPins({ comments, nodes, cam, idle, itemName, show }: {
  comments: Comments; nodes: Nodes; cam: Camera;
  /** Nothing is being drawn, moved or placed, so a pin may take a press. */
  idle: boolean;
  itemName: (id: string) => string;
  show: (id: string, keyboard: boolean) => void;
}) {
  const { conversations, unread } = useSnapshot(comments.store);
  const who = useNames(conversations);
  const at = (point: Point) => ({ left: cam.x + point.x * cam.zoom, top: cam.y + point.y * cam.zoom });
  const { active } = comments;
  return <div className="comment-pins" data-idle={idle ? "" : undefined}>
    {conversations.map(thread => {
      const { id, comments: [first], comments: { length }, target, resolved } = thread;
      const { point, lost } = comments.where(id, thread, nodes);
      const open = active?.thread === id;
      if (resolved && !open) return;
      return <button key={id} type="button" className="comment-pin" data-thread={id} data-lost={lost ? "" : undefined} data-resolved={resolved ? "" : undefined}
        style={{ ...at(point), ...colorOf(first) }} aria-expanded={open} aria-haspopup="dialog"
        aria-label={`Comment by ${who(first)}${target ? lost ? ", its item was removed" : `, on ${itemName(target)}` : ""}. ${count(length, "comment")}${unread.has(id) ? ", unread" : ""}`}
        onPointerDown={event => { if (event.button === 0) event.stopPropagation(); }}
        onDoubleClick={event => event.stopPropagation()}
        onClick={event => open ? comments.close() : show(id, !event.detail)}>
        <span>{resolved ? <CircleCheck /> : letters(first)}</span>
        {length > 1 && <small>{length}</small>}
        {unread.has(id) && <i />}
      </button>;
    })}
    {active?.anchor && <span className="comment-pin" data-draft="" style={at(comments.where("", active.anchor, nodes).point)} aria-hidden="true"><span><MessageCirclePlus /></span></span>}
  </div>;
}

function problem(error: unknown) {
  if (error instanceof BoardServiceError) {
    if (error.status === 409) return error.message;
    if (error.status === 410) return "This drawing was deleted, so it takes no more comments.";
    if (error.status === 401 || error.status === 403) return "You are signed out or can’t comment here. Sign in and try again.";
  }
  return "Couldn’t send. Check your connection and try again.";
}

/** Enter posts and Shift+Enter starts a line. The words stay until the Worker has them. */
function Composer({ label, verb, words, slot, post }: {
  label: string; verb: string; words: Map<string, string>; slot: string;
  /** `id` stays the same while the words do, so a repeat after a lost answer can't post twice. */
  post: (body: string, id: string, thread: string) => Promise<void>;
}) {
  const name = useDisplayName();
  const [text, setText] = useState(() => words.get(slot) ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef({ body: "", id: "", thread: "" });
  const field = useRef<HTMLTextAreaElement>(null);
  const body = cleanBody(text), left = bodyLimit - [...text].length;
  useEffect(() => { field.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    const element = field.current!;
    element.style.height = "0";
    element.style.height = `${element.scrollHeight + 2}px`;
  }, [text]);

  async function send() {
    if (!body || busy) return;
    if (attempt.current.body !== body) attempt.current = { body, id: crypto.randomUUID(), thread: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      await post(body, attempt.current.id, attempt.current.thread);
      words.delete(slot);
      setText("");
      attempt.current = { body: "", id: "", thread: "" };
    } catch (reason) {
      setError(problem(reason));
    }
    setBusy(false);
    field.current?.focus({ preventScroll: true });
  }

  return <form className="comment-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
    <div>
      <textarea ref={field} rows={1} value={text} readOnly={busy} aria-label={label} placeholder={`${verb} as ${name}`}
        onChange={event => { setText(event.target.value); words.set(slot, event.target.value); }}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          event.preventDefault();
          void send();
        }} />
      <Button type="submit" variant="primary" iconOnly icon={<ArrowUp />} aria-label="Post" title="Post (Enter)" disabled={!body} loading={busy} />
    </div>
    {left < 200 && <small data-over={left < 0 ? "" : undefined}>{left < 0 ? `${-left} characters over the limit` : `${left} characters left`}</small>}
    {error && <p role="alert">{error}</p>}
  </form>;
}

/** The open thread, beside its pin. It follows the pin while the board pans, and moves to the bottom on a narrow window. */
export function CommentCard({ comments, nodes, cam, width, itemName, leave }: {
  comments: Comments; nodes: Nodes; cam: Camera;
  /** The canvas, without an open notes panel. */
  width: number;
  itemName: (id: string) => string;
  /** Closes the card and hands the keyboard back. */
  leave: () => void;
}) {
  const { store, active, words } = comments;
  const { conversations, unread } = useSnapshot(store);
  const who = useNames(conversations), now = useNow();
  const card = useRef<HTMLElement>(null), list = useRef<HTMLOListElement>(null), atEnd = useRef(true);
  const [error, setError] = useState("");
  const thread = active?.thread ? conversations.find(item => item.id === active.thread) : undefined;
  const anchor = thread ?? active?.anchor;
  const { point, lost } = anchor ? comments.where(thread?.id ?? "", anchor, nodes) : { point: undefined, lost: false };

  useLayoutEffect(() => {
    const element = card.current;
    if (!element || !point) return;
    if (width < 560) return element.removeAttribute("style");
    const x = cam.x + point.x * cam.zoom, y = cam.y + point.y * cam.zoom;
    const { offsetWidth: wide, offsetHeight: high } = element;
    const beside = x + 42 + wide <= width - 8 ? x + 42 : x - wide - 10;
    element.style.left = `${Math.max(8, Math.min(beside, width - wide - 8))}px`;
    element.style.top = `${Math.max(64, Math.min(y - 40, innerHeight - high - 78))}px`;
  });
  const length = thread?.comments.length, resolved = thread?.resolved;
  useLayoutEffect(() => { if (atEnd.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [thread?.id, length]);
  const isUnread = !!thread && unread.has(thread.id);
  useEffect(() => {
    if (!isUnread) return;
    const see = () => { if (document.visibilityState === "visible") store.see(thread.id); };
    see();
    document.addEventListener("visibilitychange", see);
    return () => document.removeEventListener("visibilitychange", see);
  }, [isUnread, length]);
  // Resolving takes the text field away. Keep the keyboard in the card.
  useEffect(() => { if (resolved) card.current?.focus({ preventScroll: true }); }, [thread?.id, !!resolved]);

  if (!anchor) return null;
  const settle = async (op: "resolve" | "reopen") => {
    setError("");
    try { await store.change({ op, thread: thread!.id, name: displayName() }); } catch (reason) { setError(problem(reason)); }
  };
  const on = anchor.target === undefined ? "On the board" : lost ? "Its item was removed" : `On ${itemName(anchor.target)}`;
  return <section ref={card} className="surface comment-card" role="dialog" aria-label={thread ? "Conversation" : "New comment"} tabIndex={-1} data-comments=""
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      leave();
    }}>
    <header>
      <span className="comment-place" data-lost={lost ? "" : undefined} title={lost ? "The pin stays where the item last was." : undefined}>{lost && <Unlink />}{on}</span>
      {thread && !resolved && <Button variant="ghost" iconOnly icon={<CircleCheck />} aria-label="Resolve" title="Resolve" onClick={() => void settle("resolve")} />}
      <Button variant="ghost" iconOnly icon={<X />} aria-label="Close" title="Close (Esc)" onClick={leave} />
    </header>
    {thread && <ol ref={list} role="log" tabIndex={0} aria-label="Comments" onScroll={event => {
      const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
      atEnd.current = scrollTop + clientHeight > scrollHeight - 24;
    }}>
      {thread.comments.map(comment => <li key={comment.id}>
        <Avatar by={comment} />
        <div><strong><bdi>{who(comment)}</bdi></strong> <When time={comment.time} now={now} /><p>{comment.body}</p></div>
      </li>)}
    </ol>}
    {resolved ? <footer>
      <CircleCheck /><span>Resolved by <bdi>{who(resolved)}</bdi> <When time={resolved.time} now={now} /></span>
      <Button variant="ghost" icon={<RotateCcw />} onClick={() => void settle("reopen")}>Reopen</Button>
    </footer> : thread
      ? <Composer key={thread.id} label="Reply" verb="Reply" words={words} slot={thread.id}
        post={(body, id) => { atEnd.current = true; return store.change({ op: "reply", thread: thread.id, id, name: displayName(), body }); }} />
      : <Composer key="new" label="Comment" verb="Comment" words={words} slot=""
        post={async (body, id, fresh) => {
          await store.change({ op: "start", thread: fresh, id, name: displayName(), body, at: anchor.at, target: anchor.target, spot: anchor.spot });
          comments.show(fresh);
        }} />}
    {error && <p role="alert">{error}</p>}
  </section>;
}

/** A quiet button beside the people. Its list jumps to a pin. */
export function CommentInbox({ comments, nodes, itemName, add, show }: {
  comments: Comments; nodes: Nodes; itemName: (id: string) => string;
  add: () => void; show: (id: string, keyboard: boolean) => void;
}) {
  const { store } = comments;
  const { conversations, unread, failed, ready } = useSnapshot(store);
  const who = useNames(conversations), name = useDisplayName(), now = useNow();
  const id = useId(), panel = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const [past, setPast] = useState(false);
  const open = conversations.filter(thread => !thread.resolved).length, done = conversations.length - open;
  const shown = conversations.filter(thread => !!thread.resolved === past).reverse()
    .sort((a, b) => b.comments[b.comments.length - 1].time - a.comments[a.comments.length - 1].time);
  const label = ["Comments", open && `${open} open`, unread.size && `${unread.size} unread`].filter(Boolean).join(", ");
  const hide = (run: () => void) => { panel.current?.hidePopover(); run(); };
  const tab = (value: boolean, text: ReactNode) =>
    <button type="button" aria-pressed={past === value} onClick={() => setPast(value)}>{text}</button>;
  return <>
    <button ref={trigger} type="button" className="comments-button" popoverTarget={id} aria-haspopup="dialog" aria-label={label} title={`${label} (C to add)`}
      onClick={() => {
        const at = trigger.current!.getBoundingClientRect(), box = panel.current!;
        box.style.top = `${at.bottom + 12}px`;
        box.style.left = `${Math.max(8, Math.min(at.left - 8, innerWidth - 328))}px`;
        if (failed || !ready) void store.refresh();
      }}>
      <MessageCircle />{open > 0 && <span>{open}</span>}{unread.size > 0 && <i />}
    </button>
    <div id={id} ref={panel} className="comments-list" popover="auto" role="dialog" aria-label="Comments" data-comments=""
      onKeyDown={event => event.stopPropagation()}>
      <header>
        {done > 0 ? <div role="group" aria-label="Show">{tab(false, `Open ${open}`)}{tab(true, `Resolved ${done}`)}</div> : <strong>Comments</strong>}
        <Button variant="ghost" icon={<MessageCirclePlus />} title="Add a comment (C)" onClick={() => hide(add)}>Add</Button>
      </header>
      {failed && <p role="status">Couldn’t load the newest comments. <button type="button" onClick={() => void store.refresh()}>Try again</button></p>}
      {shown.length ? <ul>{shown.map(thread => {
        const { comments: [first], comments: { length }, target } = thread, lost = !!target && !nodes.has(target);
        return <li key={thread.id}><button type="button" onClick={event => { const keyboard = !event.detail; hide(() => show(thread.id, keyboard)); }}>
          <Avatar by={first} />
          <span>
            <span><strong><bdi>{who(first)}</bdi></strong> <When time={thread.comments[length - 1].time} now={now} />{unread.has(thread.id) && <i role="img" aria-label="Unread" />}</span>
            <span className="comment-snippet">{first.body}</span>
            <small>{[target === undefined ? "" : lost ? "Item removed" : itemName(target), length > 1 && count(length - 1, "reply", "replies")].filter(Boolean).join(" · ")}</small>
          </span>
        </button></li>;
      })}</ul> : !failed && <p>{!ready ? "Loading…" : past ? "Nothing resolved." : <>No open comments. Press <kbd>C</kbd>, then click the board or an item.</>}</p>}
      <details><summary>Posting as <bdi>{name}</bdi></summary><NameField /></details>
    </div>
  </>;
}

/** Takes the focus to a pin again after its card closes, for someone who opened it from the keyboard. */
export const pinButton = (id: string) => document.querySelector<HTMLElement>(`.comment-pin[data-thread="${CSS.escape(id)}"]`);
