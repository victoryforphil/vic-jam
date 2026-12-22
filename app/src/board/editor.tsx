import { Button } from "../components/instrument/button";
import { Toolbar, ToolbarSeparator } from "../components/instrument/toolbar";
import { StatusBar, StatusBarSegment } from "../components/instrument/status-bar";
import { PlusIcon as Plus, XIcon as X } from "../components/instrument/icons";
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type PointerEvent as Pointer } from "react";
import {
  ArrowUpRight,
  Check,
  CircleHelp,
  Copy,
  Download,
  FolderOpen,
  FileJson,
  Link2,
  Maximize,
  Minus,
  NotebookPen,
  Workflow,
  Pencil,
  Pin as Pushpin,
  Shapes,
  Share2,
  Redo2,
  SquareSquare,
  Trash2,
  Undo2,
  Waypoints,
} from "lucide-react";
import {
  adjacentCenter,
  anchor,
  bounds,
  edgeEnds,
  edgePath,
  frameWidth,
  makeEdge,
  makeNode,
  makeShape,
  opposite,
  sides,
  vectors,
  type Point,
} from "./geometry";
import { type Board, type BoardEdge, type BoardNode, type Pin, type Side, type Label } from "./model";
import { formatter, labelRuns, packLabel, type Format } from "./runs";
import { RichLabel } from "./rich-label";
import { LinkTarget, SharePanel, ReviewBar } from "./share";
import { useDocument } from "./use-document";
import { attach, connectorPreview, snapTarget } from "./connectors";
import { YarnLayer, drawing, type Thread } from "./yarn-layer";
import { useYarnPhysics } from "./yarn-preference";
import { threadColor, yarnColors } from "./yarn";
import { moveEdits, placementEdits, resizeEdits, sectionBounds, sectionDepths, subtree } from "./sections";
import { useFillPosition } from "./use-fill-position";
import { spaceForLabel } from "./label-size";
import { LabelEditor } from "./label-editor";
import { LinkActions, LinkCard } from "./link-card";
import { website } from "./links";
import { ContextMenu } from "./context-menu";
import { downloadFile } from "./files";
import { exportGraph } from "./graph-export";
import { SectionExport, type ExportAction } from "./section-export";
import { LocalDrafts } from "./local-drafts";
import { CustomFill } from "./custom-fill";
import { NotesPanel, NoteTab, besideCanvas } from "./notes";
import { FormatToolbar, markShortcut } from "./format-toolbar";
import "./editor.css";
import { readableInk } from "./appearance";
import { BoardImage } from "./board-image";
import { corners, pasteImage, resized, type Corner } from "./images";
import type { ImageUpload } from "./sharing";
import { BoardSettings } from "./settings";
import { DrawingToolbar, colors, defaults, tools, type Tool } from "./drawing-toolbar";
import { FileActions, menuShortcut } from "./file-actions";
import { ShapeLibrary, SymbolArt, symbolCaption, symbolName, type LibraryMode } from "./shape-library";
import { isIcon, replacement, shapeAsset, shapeId, shapeSize } from "./shapes";
import { ShortcutHelp } from "./shortcut-help";

type Camera = Point & { zoom: number };
type Drag =
  | { kind: "pan"; start: Point; origin: Camera }
  | { kind: "move"; start: Point; node: BoardNode; ids: Set<string> }
  | { kind: "resize"; start: Point; node: BoardNode; corner: Corner }
  | { kind: "create"; start: Point; shape: string }
  | {
      kind: "connect";
      start: Point;
      node: BoardNode;
      side: Side;
      pin?: Pin;
      route: BoardEdge["route"];
      reconnect?: BoardEdge;
      /** From the pointer to the center of the pin it grabbed. */
      grip: Point;
    };
const routeActions = {
  bent: { name: "Bent", icon: Workflow },
  straight: { name: "Straight", icon: ArrowUpRight },
  yarn: { name: "Yarn", icon: Pushpin },
};
const zero = { x: 0, y: 0 };
const home = { ...zero, zoom: 1 };
const difference = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const local = (p: Point, cam: Camera) => ({ x: (p.x - cam.x) / cam.zoom, y: (p.y - cam.y) / cam.zoom });
const point = (e: { clientX: number; clientY: number }) => ({ x: e.clientX, y: e.clientY });
const openKey = menuShortcut("O");
const saveKey = menuShortcut("S");

export function Editor({ review, section, compact = false }: { review?: Board; section?: string; compact?: boolean }) {
  const doc = useDocument(review);
  const { board, commit } = doc;
  const [cam, setCam] = useState<Camera>(home);
  const fileTrigger = useRef<HTMLButtonElement>(null);
  const actionRole = compact ? "menuitem" : undefined;
  const [shape, setShape] = useState(defaults);
  const [library, setLibrary] = useState<LibraryMode>();
  // The library shape waiting to be placed.
  const [armed, arm] = useState<string>();
  const [tool, setTool] = useState<Tool>("select");
  const [selected, select] = useState("");
  const [editing, edit] = useState("");
  const [drag, setDrag] = useState<Drag>();
  const [pos, setPos] = useState(zero);
  const [picker, setPicker] = useState<{
    source: BoardNode;
    side: Side;
    pin?: Pin;
    end: Point;
    route: BoardEdge["route"];
  }>();
  const [space, setSpace] = useState(false);
  const [fillPreview, setFillPreview] = useState<string>();
  const [upload, setUpload] = useState<ImageUpload>();
  const [share, setShare] = useState<false | "open" | "copy">(false);
  const shareButton = useRef<HTMLButtonElement>(null);
  const [help, setHelp] = useState<HTMLElement | SVGElement>();
  const [exportAction, setExportAction] = useState<ExportAction>();
  const canvas = useRef<HTMLDivElement>(null);
  const pointer = useRef<Point | null>(null);
  const [notes, setNotes] = useState("");
  const focusNotes = useRef(false);
  const [, requestFocus] = useReducer((count: number) => count + 1, 0);
  // The notes panel narrows the canvas, so measure it rather than the window.
  const canvasWidth = () => canvas.current?.clientWidth ?? innerWidth;
  const center = () => ({ x: canvasWidth() / 2, y: innerHeight / 2 });
  const [context, setContext] = useState<{ at: Point; origin: HTMLElement | SVGElement }>();
  const delta = drag ? difference(pos, drag.start) : zero;
  const depths = useMemo(() => sectionDepths(board.nodes), [board.nodes]);
  const nodes = board.nodes.map((n) => {
    if (fillPreview && selected === n.id) return { ...n, fill: fillPreview };
    if (drag?.kind === "move" && drag.ids.has(n.id)) return { ...n, x: n.x + delta.x, y: n.y + delta.y };
    if (drag?.kind === "resize" && drag.node.id === n.id) return { ...n, ...resized(n, delta, drag.corner) };
    return n;
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const active = byId.get(selected);
  const originalFill = board.nodes.find(node => node.id === selected)?.fill;
  const edge = board.edges.find((e) => e.id === selected);
  const noted = byId.get(notes)?.type === "section" ? byId.get(notes) : undefined;
  const linked = review && section ? board.nodes.find(node => node.id === section && node.type === "section") : undefined;
  const formatTarget = active?.assetId || active?.type === "link" ? undefined : active ?? edge;
  function applyLabel(item: BoardNode | BoardEdge, label: Label | undefined, cancel = false) {
    if ("width" in item) {
      const patch = label && { ...label, ...spaceForLabel({ ...item, ...label }) };
      const restored = doc.finishNodeLabel(item.id, patch, cancel);
      if (restored) {
        select(restored);
        reveal(byId.get(restored)!);
      }
      return patch ? { ...item, ...patch } : item;
    }
    if (label) commit({ type: "updateEdge", id: item.id, patch: label });
  }

  function formatLabel(change: Format) {
    if (!formatTarget) return;
    const runs = labelRuns(formatTarget);
    applyLabel(formatTarget, packLabel(runs.map(formatter(runs, change))));
  }

  const connecting = tool === "straight" || tool === "bent" || tool === "yarn";
  const connection = drag?.kind === "connect" ? drag : undefined;
  const tip = connection ? { x: pos.x + connection.grip.x, y: pos.y + connection.grip.y } : pos;
  const target = connection && snapTarget(nodes, connection.node.id, tip, cam.zoom, connection.route === "yarn");
  const { moves } = useYarnPhysics();

  function choose(next: Tool = "select", focus: "canvas" | "options" = "canvas") {
    if (focus === "canvas") canvas.current?.focus({ preventScroll: true });
    setTool(next);
    setLibrary(next === "symbol" ? "place" : undefined);
    arm(undefined);
    setPicker(undefined);
    setDrag(undefined);
    setHelp(undefined);
    setShare(false);
    edit("");
    select("");
  }

  function zoom(factor: number, at = center()) {
    setCam((prev) => {
      const p = local(at, prev);
      const zoom = Math.min(4, Math.max(0.15, prev.zoom * factor));
      return { zoom, x: at.x - p.x * zoom, y: at.y - p.y * zoom };
    });
  }

  function fitSection(id = selected) {
    const { x, y, width, height } = sectionBounds(board, id);
    const top = review ? 120 : 196, bottom = innerWidth <= 980 ? 175 : 122;
    const across = canvasWidth();
    const zoom = Math.min(2, (across - 72) / width, Math.max(80, innerHeight - top - bottom) / height);
    setCam({ zoom, x: (across - width * zoom) / 2 - x * zoom,
      y: (innerHeight + top - bottom - height * zoom) / 2 - y * zoom });
  }

  function fit(b: Board = board) {
    if (!b.nodes.length) return setCam(home);
    const boxes = b.nodes.map(bounds);
    const x = Math.min(...boxes.map((n) => n.x)),
      y = Math.min(...boxes.map((n) => n.y));
    const w = Math.max(...boxes.map((n) => n.x + n.width)) - x;
    const h = Math.max(...boxes.map((n) => n.y + n.height)) - y;
    const zoom = Math.max(0.05, Math.min(1.4, (canvasWidth() - 96) / w, (innerHeight - 210) / h));
    setCam({ zoom, x: canvasWidth() / 2 - (x + w / 2) * zoom, y: innerHeight / 2 - (y + h / 2) * zoom });
  }

  useEffect(() => {
    if (linked) fitSection(linked.id);
    else if (board.nodes.length) fit(board);
    const el = canvas.current!;
    if (!review && document.activeElement === document.body) el.focus({ preventScroll: true });
    function wheel(e: WheelEvent) {
      e.preventDefault();
      setContext(undefined);
      if (e.ctrlKey || e.metaKey || e.deltaMode || Math.abs(e.deltaY) >= 80)
        zoom(Math.exp(-e.deltaY * 0.003), { x: e.clientX, y: e.clientY });
      else setCam((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // Compact presets apply to shapes; sections keep their own size and translucent fill.
  function placeShape(type: string, at: Point, size?: Pick<BoardNode, "width" | "height">) {
    const presets = compact && type !== "section";
    // Library shapes have natural sizes of their own.
    if (presets && ["box", "ellipse", "diamond"].includes(type)) size ??= shape.size;
    const node = type === "section" ? makeNode(type, at, size?.width, size?.height) : makeShape(type, at, size);
    if (presets) node.fill = shape.fill;
    add(node);
  }

  function add(node: BoardNode, connection?: BoardEdge) {
    const edits = placementEdits(doc.current, node);
    if (connection) doc.createConnected(edits, connection);
    else commit(...edits);
    choose();
    select(node.id);
    if (node.type !== "link") edit(node.id);
    reveal(node);
  }

  function reveal(node: BoardNode) {
    const right = cam.x + (node.x + node.width) * cam.zoom;
    const bottom = cam.y + (node.y + node.height) * cam.zoom;
    const left = cam.x + node.x * cam.zoom,
      top = cam.y + node.y * cam.zoom;
    const dx = Math.max(0, right - canvasWidth() + 55) + Math.min(0, left - 55);
    const dy = Math.max(0, bottom - innerHeight + 118) + Math.min(0, top - 110);
    if (dx || dy) setCam((c) => ({ ...c, x: c.x - dx, y: c.y - dy }));
  }

  function extend(
    source: BoardNode,
    side: Side,
    end?: Point,
    type = "box",
    route: BoardEdge["route"] = "bent",
    fromPin?: Pin,
  ) {
    const { width, height } = shapeSize(type, source);
    const v = vectors[side];
    const destination = end
      ? { x: end.x + v.x * width / 2, y: end.y + v.y * height / 2 }
      : adjacentCenter(nodes, source, side, { width, height });
    const node = { ...makeShape(type, destination, { width, height }), fill: source.fill };
    add(node, { ...makeEdge(source.id, side, node.id, opposite[side], route), fromPin });
  }

  function label(item: BoardNode | BoardEdge) {
    if (editing !== item.id) return item.runs ? <RichLabel runs={item.runs} /> : item.label;
    return (
      <LabelEditor
        key={item.id}
        value={item}
        defaultSize={"width" in item ? 16 : 14}
        onFinish={(patch, reason) => {
          const source = applyLabel(item, patch, reason === "cancel");
          edit("");
          if (reason === "extend" && source && source.type !== "section") extend(source, "right");
          else if (reason !== "blur") canvas.current?.focus({ preventScroll: true });
        }}
      />
    );
  }

  async function open(blank = false) {
    const next = await doc.open(blank);
    if (next) {
      choose();
      fit(next);
    }
  }

  function remove() {
    if (selected) commit({ type: "delete", id: selected });
    choose();
  }

  function deleteSectionWithContent() {
    if (active?.type !== "section") return;
    commit({ type: "delete", id: active.id, withContents: true });
    choose();
  }

  function pickShape(id: string) {
    if (library === "connect" && picker) {
      extend(picker.source, picker.side, picker.end, id, picker.route, picker.pin);
      return;
    }
    canvas.current?.focus({ preventScroll: true });
    if (library === "place") {
      arm(id);
      return;
    }
    setLibrary(undefined);
    const node = board.nodes.find(item => item.id === selected);
    if (!node || shapeId(node) === id) return;
    const { kind, box } = replacement(node, id);
    commit(...resizeEdits(board, node, { ...box, ...spaceForLabel({ ...node, ...box, ...kind }) }),
      { type: "updateNode", id: node.id, patch: kind });
  }

  // Open on the far side of the shape or arrow end it applies to.
  const anchored = library === "replace" ? active : library === "connect" ? picker?.end : undefined;

  function closeLibrary() {
    if (library === "place") return choose();
    setLibrary(undefined);
    canvas.current?.focus({ preventScroll: true });
  }

  function toggleFrame() {
    if (active?.assetId) commit({ type: "updateNode", id: active.id, patch: { framed: active.framed ? undefined : true } });
  }

  // Each free pin keeps its nearest side, so ordinary routes dock there once the pin goes.
  function setRoute(route: BoardEdge["route"]) {
    if (edge) commit({
      type: "updateEdge",
      id: edge.id,
      patch: route === "yarn" ? { route } : { route, color: undefined, fromPin: undefined, toPin: undefined },
    });
  }
  const otherRoutes = (["straight", "bent", "yarn"] as const).filter(route => route !== edge?.route);

  function showContext(id: string, at: Point, origin: HTMLElement | SVGElement) {
    setDrag(undefined);
    setPicker(undefined);
    setHelp(undefined);
    setShare(false);
    select(id);
    setContext({ at, origin });
  }

  function openNotes(id: string, focus = false) {
    doc.flush();
    focusNotes.current = focus;
    if (focus) requestFocus();
    setNotes(id);
    if (!review) select(id);
  }

  function leaveNotes(close = false) {
    doc.flush();
    if (close) setNotes("");
    canvas.current?.focus({ preventScroll: true });
  }

  // An open panel follows the selected section once a drag ends. Anything else keeps the
  // current notes in place, so the author can still work on the diagram beside them.
  useEffect(() => {
    if (!noted || drag || notes === selected || active?.type !== "section") return;
    doc.flush();
    setNotes(selected);
  }, [selected, drag, noted, active]);

  // Bring the section out from under the panel when it opens.
  useLayoutEffect(() => {
    if (!noted) return;
    const x = cam.x + noted.x * cam.zoom, y = cam.y + noted.y * cam.zoom;
    let dx = 0, dy = 0;
    if (besideCanvas()) {
      if (x < innerWidth) dx = Math.max(0, x - canvasWidth() + 180);
    } else if (y < innerHeight) dy = Math.max(0, Math.min(y - 64, y + noted.height * cam.zoom + 16 - innerHeight * 0.38));
    if (dx || dy) setCam(c => ({ ...c, x: c.x - dx, y: c.y - dy }));
  }, [noted?.id]);

  function closeContext() {
    setContext(undefined);
    if (context) (context.origin.isConnected ? context.origin : canvas.current)?.focus({ preventScroll: true });
  }

  async function downloadGraph(sectionId: string) {
    try {
      await downloadFile("section.graph.json", exportGraph(board, sectionId));
    } catch {
      doc.setError("Could not export section graph.");
    }
  }

  function contextMenu(at: Point) {
    const editLabel = { label: "Edit label", icon: Pencil, shortcut: "Enter", run: () => edit(selected) };
    const deleteItem = {
      label: "Delete", icon: Trash2, shortcut: "Delete", separate: true,
      run: remove,
    };
    if (active?.assetId) return <ContextMenu at={at} label="Image actions" close={closeContext} actions={[
      { label: active.framed ? "Remove frame" : "Add frame", icon: SquareSquare, shortcut: "F", run: toggleFrame },
      deleteItem,
    ]} />;
    if (active?.type === "section") {
      const count = subtree(board, active.id).size - 1;
      return <ContextMenu at={at} label="Section actions" close={closeContext} actions={[
        { ...editLabel, label: "Rename section" },
        { label: active.notes ? "Edit notes" : "Add notes", icon: NotebookPen, shortcut: "N", run: () => openNotes(active.id, true) },
        { label: "Fit section", icon: Maximize, shortcut: "Shift 2", run: () => fitSection() },
        { label: "Copy link to section", icon: Link2, run: () => setShare("copy") },
        { label: "Copy as PNG", icon: Copy, separate: true, run: () => setExportAction("copy") },
        { label: "Save as PNG", icon: Download, run: () => setExportAction("png") },
        { label: "Save as SVG", icon: Download, run: () => setExportAction("svg") },
        { label: "Export graph JSON", icon: FileJson, run: () => downloadGraph(active.id) },
        { ...deleteItem, label: "Delete Section Only" },
        { label: "Delete Section + Content", icon: Trash2, shortcut: `${count} ${count === 1 ? "item" : "items"}`,
          run: deleteSectionWithContent },
      ]} />;
    }
    if (active) return <ContextMenu at={at} label={active.type === "link" ? "Link actions" : "Shape actions"} close={closeContext} actions={[
      ...(active.type === "link" ? [] : [editLabel]),
      { label: "Connect right", icon: Waypoints, shortcut: /Mac/.test(navigator.platform) ? "⌘ Enter" : "Ctrl Enter",
        run: () => extend(active, "right") },
      ...(active.type === "link" ? [] : [{ label: "Change shape…", icon: Shapes, run: () => setLibrary("replace") }]),
      deleteItem,
    ]} />;
    if (edge) return <ContextMenu at={at} label="Connector actions" close={closeContext} actions={[
      editLabel,
      ...otherRoutes.map(route => ({
        label: "Make " + route, icon: routeActions[route].icon, run: () => setRoute(route),
      })),
      deleteItem,
    ]} />;
    return <ContextMenu at={at} label="Canvas actions" close={closeContext} actions={[
      ...tools.slice(2, 5).map(([kind, icon, name]) => ({
        label: `Add ${name.toLowerCase()}`, icon, run: () => placeShape(kind, local(at, cam)),
      })),
      ...(nodes.length ? [{ label: "Fit board", icon: Maximize, shortcut: "Shift 1", separate: true, run: () => fit() }] : []),
    ]} />;
  }

  useEffect(() => {
    if (review) return;
    const el = canvas.current!;
    function paste(event: ClipboardEvent) {
      if (event.defaultPrevented || editing || drag || help || (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest("input, textarea, select, [role=textbox]")))) return;
      const data = event.clipboardData;
      if (!data) return;
      // A copied image may include its source as text. Files take precedence.
      if (!data.files.length) {
        if (context || share || (event.target !== el && !(event.target instanceof Element && event.target.matches(".shape, .hit")))) return;
        const url = website(data.getData("text/plain"));
        if (!url) return;
        event.preventDefault();
        const node = makeNode("link", local(pointer.current ?? center(), cam), 280, 68);
        add({ ...node, label: url.href });
        return;
      }
      const file = Array.from(data.files).find(item => item.type.startsWith("image/"));
      if (!file) return;
      event.preventDefault();
      void pasteImage(file, local(center(), cam), cam.zoom).then(node => {
        if (!canvas.current || doc.current.id !== board.id) return;
        el.focus({ preventScroll: true });
        setContext(undefined);
        choose();
        commit(...placementEdits(doc.current, node));
        select(node.id);
      }).catch(reason => {
        if (doc.current.id === board.id) doc.setError("Could not paste image. " + reason.message);
      });
    }
    function down(e: KeyboardEvent) {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || e.altKey) return;
      const origin = e.target;
      if (!(origin instanceof HTMLElement || origin instanceof SVGElement) || !el.contains(origin)) return;
      const onBoard = origin === el || origin.matches(".shape, .hit");
      if (!onBoard) return;
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        const rect = canvas.current?.querySelector(".shape.selected, .chosen .hit")?.getBoundingClientRect();
        const at = rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : center();
        showContext(selected, at, origin);
        return;
      }
      const mark = markShortcut(e);
      if (mark && mark !== "Code" && formatTarget) {
        e.preventDefault();
        if (!e.repeat) formatLabel(mark);
        return;
      }
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (k === "?" && (!mod || e.shiftKey)) {
        e.preventDefault();
        if (!e.repeat) setHelp(origin);
        return;
      }
      if (k === "enter" && !e.shiftKey) {
        e.preventDefault();
        if (e.repeat || drag || active?.assetId) return;
        if (mod && active && active.type !== "section") extend(active, "right");
        else if (!mod && active?.type === "link") el.querySelector<HTMLButtonElement>(".selected .link-source button")?.focus();
        else if (!mod && selected) edit(selected);
        else if (!mod && (tool === "box" || tool === "ellipse" || tool === "diamond" || tool === "section"))
          placeShape(tool, local(center(), cam));
        else if (!mod && armed) placeShape(armed, local(center(), cam));
        return;
      }
      if (mod) {
        if (e.shiftKey ? k !== "z" : !["s", "o", "z", "y"].includes(k)) return;
        e.preventDefault();
        if (k === "s") void doc.save();
        else if (k === "o") void open();
        else {
          choose();
          doc.history(k === "y" || e.shiftKey);
        }
        return;
      }
      if (e.shiftKey) {
        if (e.code === "Digit1" || k === "!") fit();
        if ((e.code === "Digit2" || k === "@") && active) {
          if (active.type === "section") fitSection();
          else fit({ ...board, nodes: [active] });
        }
        if (k === "s") {
          e.preventDefault();
          if (!e.repeat) choose("section");
        }
        return;
      }
      if (k === " ") {
        e.preventDefault();
        setSpace(true);
        return;
      }
      if (k === "n" && (noted || active?.type === "section")) {
        e.preventDefault();
        if (!e.repeat) openNotes(active?.type === "section" ? active.id : notes, true);
        return;
      }
      if (k === "f" && active?.assetId) {
        e.preventDefault();
        if (!e.repeat && !drag) toggleFrame();
        return;
      }
      const match = tools.find((t) => t[3].toLowerCase() === k);
      if (!match && !["escape", "delete", "backspace"].includes(k)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (k === "escape" && connection?.reconnect) setDrag(undefined);
      else if (k === "delete" || k === "backspace") remove();
      else choose(match?.[0]);
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === " ") setSpace(false);
    };
    const blur = () => {
      setSpace(false);
      setContext(undefined);
      setDrag(undefined);
    };
    window.addEventListener("paste", paste);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("paste", paste);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  });

  function begin(e: Pointer, node?: BoardNode, side?: Side, corner?: Corner, reconnect?: BoardEdge) {
    if (e.button !== 0 && e.button !== 1) return;
    e.stopPropagation();
    canvas.current?.focus({ preventScroll: true });
    // Endpoint rings disappear during a reconnect. Capture on the stable canvas instead.
    (reconnect ? canvas.current! : e.currentTarget).setPointerCapture(e.pointerId);
    setPicker(undefined);
    setHelp(undefined);
    setShare(false);
    if (tool === "symbol" ? !armed : library) choose();
    const start = local(point(e), cam);
    setPos(start);
    // Only a section's title takes the pointer. Its open surface can still hold a pin.
    if (tool === "yarn" && !node) node = snapTarget(nodes, "", start, cam.zoom, true);
    if (review || space || tool === "hand" || e.button === 1) setDrag({ kind: "pan", start: point(e), origin: cam });
    else if (armed) {
      select("");
      setDrag({ kind: "create", start, shape: armed });
    }
    else if (tool === "section" || tool === "box" || tool === "diamond" || tool === "ellipse") {
      select("");
      setDrag({ kind: "create", start, shape: tool });
    }
    else if (node) {
      select(reconnect?.id ?? node.id);
      if (side || connecting) {
        const route = reconnect?.route ?? (connecting ? tool : "bent");
        const movingStart = reconnect?.to === node.id;
        const held = reconnect && edgeEnds(reconnect, byId.get(reconnect.from)!, byId.get(reconnect.to)!)[movingStart ? 0 : 1];
        setDrag({
          kind: "connect",
          node,
          start,
          ...(side ? { side, pin: movingStart ? reconnect?.toPin : reconnect?.fromPin } : attach(node, start, cam.zoom, route)),
          route,
          reconnect,
          grip: held && route === "yarn" ? difference(held, start) : zero,
        });
      }
      else if (corner) setDrag({ kind: "resize", start, node, corner });
      else setDrag({ kind: "move", start, node, ids: node.type === "section" ? subtree(board, node.id) : new Set([node.id]) });
    } else select("");
  }

  function move(e: Pointer) {
    pointer.current = point(e);
    if (!drag) return;
    if (drag.kind === "pan") {
      const d = difference(point(e), drag.start);
      setCam({ ...drag.origin, x: drag.origin.x + d.x, y: drag.origin.y + d.y });
    } else setPos(local(point(e), cam));
  }

  function finish(e: Pointer) {
    if (!drag) return;
    setDrag(undefined);
    const end = local(point(e), cam);
    const { x, y } = difference(end, drag.start);
    const moved = Math.hypot(x, y) * cam.zoom > 4;
    if (drag.kind === "create") {
      if (moved) {
        placeShape(drag.shape, { x: end.x - x / 2, y: end.y - y / 2 }, {
          width: Math.max(64, Math.abs(x)),
          height: Math.max(44, Math.abs(y)),
        });
      } else placeShape(drag.shape, end);
    }
    if (drag.kind === "connect") {
      const { node, side, pin, route, reconnect, grip } = drag;
      if (!moved) {
        if (!reconnect) extend(node, side, undefined, "box", route, pin);
        return;
      }
      const drop = { x: end.x + grip.x, y: end.y + grip.y };
      const hit = snapTarget(nodes, node.id, drop, cam.zoom, route === "yarn");
      if (hit) {
        const { side: toSide, pin: toPin } = attach(hit, drop, cam.zoom, route);
        if (reconnect) {
          const movingStart = node.id === reconnect.to;
          const patch = movingStart
            ? { from: hit.id, fromSide: toSide, fromPin: toPin } : { to: hit.id, toSide, toPin };
          if (hit.id === (movingStart ? reconnect.from : reconnect.to) &&
              toSide === (movingStart ? reconnect.fromSide : reconnect.toSide) &&
              !toPin && !(movingStart ? reconnect.fromPin : reconnect.toPin)) return;
          commit({ type: "updateEdge", id: reconnect.id, patch });
        } else {
          const existing = !pin && !toPin && board.edges.find(link => link.from === node.id && link.fromSide === side &&
            link.to === hit.id && link.toSide === toSide && link.route === route && !link.fromPin && !link.toPin);
          const edge = existing || { ...makeEdge(node.id, side, hit.id, toSide, route), fromPin: pin, toPin };
          if (!existing) commit({ type: "connect", edge });
          select(edge.id);
        }
        setTool("select");
      } else if (!reconnect && !snapTarget([node], undefined, end, cam.zoom, route === "yarn")) {
        setPicker({ source: node, side, pin, end, route });
      }
    }
    if (drag.kind === "move" && !moved && drag.node.type === "section") openNotes(drag.node.id);
    if (drag.kind === "move" && moved) commit(...moveEdits(board, drag.node, drag.ids, { x, y }));
    if (drag.kind === "resize" && moved) commit(...resizeEdits(board, drag.node, resized(drag.node, { x, y }, drag.corner)));
  }

  const preview = connection
    ? connectorPreview(connection.node, connection, connection.route, tip, cam.zoom, target, connection.reconnect)
    : picker && connectorPreview(picker.source, picker, picker.route, picker.end, cam.zoom);
  const paths = board.edges.map(link => {
    const ends = edgeEnds(link, byId.get(link.from)!, byId.get(link.to)!);
    const original = edgePath(link, ...ends);
    const moving = preview && connection?.reconnect === link ? preview : undefined;
    return { link, path: moving?.path ?? original, original, ends: moving?.ends ?? ends };
  });
  const threads: Thread[] = paths.filter(({ link }) => link.route === "yarn").map(({ link, ends }) => ({
    id: link.id, ends, selected: link.id === selected,
    color: fillPreview && link.id === selected ? fillPreview : link.color,
    held: connection?.reconnect !== link ? undefined : connection.node.id === link.to ? 0 : 1,
  }));
  if (preview && !connection?.reconnect && (connection ?? picker)?.route === "yarn") {
    threads.push({ id: drawing, ends: preview.ends, held: connection && 1 });
  }
  const screen = (p: Point) => ({ left: cam.x + p.x * cam.zoom, top: cam.y + p.y * cam.zoom });
  // Skip alternate grid lines as the view pulls back. Keep dots aligned to board coordinates.
  const grid = 20 * cam.zoom * Math.pow(2, Math.max(0, Math.ceil(Math.log2(0.6 / cam.zoom))));
  const fillPosition = useFillPosition(canvas);
  return (
    <main className="jam" data-layout={compact && !review ? "compact" : "full"} data-notes={noted ? "" : undefined} onPointerDownCapture={event => {
      if (!context || (event.target as Element).closest(".context-menu")) return;
      if (canvas.current?.contains(event.target as Node)) {
        event.preventDefault();
        event.stopPropagation();
      }
      closeContext();
    }}>
      <div
        ref={canvas}
        className="canvas"
        tabIndex={0}
        aria-label="Drawing canvas"
        data-mode={review || space ? "hand" : tool}
        style={{
          backgroundPosition: (cam.x - grid / 2) + "px " + (cam.y - grid / 2) + "px",
          backgroundSize: grid + "px " + grid + "px",
        }}
        onContextMenu={review ? undefined : event => {
          const target = event.target as Element;
          if (target.closest("textarea, input, [contenteditable]")) return;
          event.preventDefault();
          const id = target.closest("[data-item]")?.getAttribute("data-item") ?? "";
          showContext(id, point(event), event.currentTarget);
        }}
        onPointerDownCapture={event => {
          if (review || (event.target as Element).closest("textarea, input, [contenteditable]")) return;
          // macOS sends a primary pointer press before a Control-click context menu.
          if (event.button === 2 || (event.button === 0 && event.ctrlKey && /Mac/.test(navigator.platform))) {
            event.stopPropagation();
          }
        }}
        onPointerDown={(e) => begin(e)}
        onPointerMove={move}
        onPointerLeave={() => { pointer.current = null; }}
        onPointerUp={finish}
        onPointerCancel={() => setDrag(undefined)}
        onDoubleClick={(e) => {
          if (!review && e.target === canvas.current && tool === "select") placeShape("box", local(point(e), cam));
        }}
      >
        <div
          className="world"
          data-review={review ? "" : undefined}
          style={{ transform: "translate(" + cam.x + "px," + cam.y + "px) scale(" + cam.zoom + ")" }}
        >
          <svg className="wires" width="1" height="1">
            <defs>
              <marker
                id="arrow"
                refX="8"
                refY="5"
                markerWidth="10"
                markerHeight="10"
                orient="auto"
                markerUnits="userSpaceOnUse"
              >
                <path
                  id="arrow-tip"
                  d="M1 1 L8 5 L1 9"
                  stroke="var(--wire, #474557)"
                  fill="none"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </marker>
              <marker id="ring-arrow" refX={8 + 7 / cam.zoom} refY="5" orient="auto"
                markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10">
                <use href="#arrow-tip" />
              </marker>
            </defs>
            {paths.map(({ link, path, original }) => {
              const chosen = link.id === selected;
              // The yarn layer draws the thread above the shapes. This is its highlight and hit area.
              const yarn = link.route === "yarn" ? link.id : undefined;
              return (
                <g key={link.id} data-item={link.id} className={chosen ? "chosen" : ""}>
                  {path !== original && <path d={original.d} className="previous-route" />}
                  <path d={path.d} className={yarn === undefined ? "line" : "line thread"} data-yarn={yarn}
                    markerEnd={yarn !== undefined ? undefined : chosen && !editing && (!connection || target && connection.node.id === link.from)
                      ? "url(#ring-arrow)" : "url(#arrow)"} />
                  {!review && <path
                    aria-label={"Connector " + link.label}
                    tabIndex={0}
                    onFocus={() => select(link.id)}
                    className="hit"
                    data-yarn={yarn}
                    d={path.d}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      canvas.current?.focus();
                      select(link.id);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      edit(link.id);
                    }}
                  />}
                </g>
              );
            })}
            {preview && !connection?.reconnect && (connection ?? picker)?.route !== "yarn" && (
              <path className="line preview" markerEnd={target ? "url(#ring-arrow)" : "url(#arrow)"} d={preview.path.d} />
            )}
          </svg>
          {nodes.map((node) => {
            const section = node.type === "section";
            const fill = /^#[0-9a-f]{6}$/i.test(node.fill ?? "") ? node.fill : undefined;
            return <div
              key={node.id}
              data-item={node.id}
              role={node.type === "link" || (review && node.notes) ? "group" : review ? "img" : "button"}
              tabIndex={review ? undefined : 0}
              aria-label={section ? `Section: ${node.label}` : node.type === "link" ? new URL(node.label).host : node.symbol ? symbolName(node) : node.label || "Empty " + node.type}
              className={
                "shape " +
                node.type +
                (node.framed ? " framed" : "") +
                (isIcon(shapeAsset(node)) ? " icon" : "") +
                (node.id === selected ? " selected" : "") +
                (target?.id === node.id ? " target" : "") +
                (linked?.id === node.id ? " linked" : "")
              }
              style={{
                transform: `translate(${node.x}px, ${node.y}px)`,
                width: node.width, height: node.height,
                zIndex: node.type === "section" ? depths.get(node.id)! - depths.size : undefined,
                ...node.assetId && { "--image-unit": `${1 / cam.zoom}px`, "--mat": `${frameWidth(node)}px` },
              }}
              onFocus={review ? undefined : (e) => {
                if (e.target === e.currentTarget) select(node.id);
              }}
              onPointerDown={review ? undefined : (e) => begin(e, node)}
              onDoubleClick={review ? undefined : (e) => {
                e.stopPropagation();
                if (!node.assetId && node.type !== "link") edit(node.id);
              }}
            >
              {node.assetId ? <>
                <div className="image-frame" />
                <BoardImage asset={node.assetId} reviewId={review?.id} upload={share ? upload : undefined} />
                {selected === node.id && corners.map(corner => <span key={corner}
                  className={"image-corner " + corner} onPointerDown={event => begin(event, node, undefined, corner)} />)}
              </> : <>
              {node.type === "link" ? <LinkCard node={node} onError={doc.setError} /> : <>
              {node.symbol ? <SymbolArt node={node} fill={fill} /> : <svg
                width="100%"
                height="100%"
                className="outline"
                viewBox={"0 0 " + node.width + " " + node.height}
                fill={fill ?? (section ? "var(--ink)" : "#fff")}
                fillOpacity={section ? 0.05 / (1 + depths.get(node.id)! * 0.5) : undefined}
              >
                {node.type === "ellipse" ? (
                  <ellipse cx="50%" cy="50%" rx="50%" ry="50%" />
                ) : node.type === "diamond" ? (
                  <polygon
                    points={[
                      node.width / 2,
                      0,
                      node.width,
                      node.height / 2,
                      node.width / 2,
                      node.height,
                      0,
                      node.height / 2,
                    ].join(" ")}
                  />
                ) : (
                  <rect width="100%" height="100%" rx="8" />
                )}
              </svg>}
              <div
                className="caption"
                style={{ color: section && !fill ? undefined : readableInk(fill), ...node.symbol && symbolCaption(node, fill),
                  fontSize: editing === node.id ? undefined : node.fontSize, background: section ? fill : undefined }}
                data-typeface={editing === node.id ? undefined : node.typeface}
                data-format={editing === node.id ? undefined : node.marks?.join(" ")}
              >
                {label(node) || (section ? "Section" : node.symbol && !shapeAsset(node) && node.symbol)}
              </div>
              </>}
              {section && editing !== node.id && (node.notes || (!review && (selected === node.id || notes === node.id))) && (
                <NoteTab filled={!!node.notes} open={noted?.id === node.id} label={node.label} onOpen={() => openNotes(node.id, true)} />
              )}
              {selected === node.id && !picker && (
                <>
                  {node.type !== "section" && sides.map((side) => (
                    <button
                      key={side}
                      className={"port " + side}
                      title={"Connect " + side}
                      aria-label={"Connect " + side}
                      onPointerDown={(e) => {
                        // Keep Escape and undo on the canvas when this handle disappears.
                        if (e.button === 0) e.preventDefault();
                        begin(e, node, side);
                      }}
                      onClick={(e) => {
                        if (!e.detail) extend(node, side);
                      }}
                    >
                      <Plus width={13} height={13} />
                    </button>
                  ))}
                  {node.type !== "link" && <span className="resize" onPointerDown={(e) => begin(e, node, undefined, "se")} />}
                </>
              )}
              </>}
            </div>;
          })}
          {!!threads.length && <YarnLayer threads={threads} moves={moves} zoom={cam.zoom}
            onGrab={review || editing ? undefined : (event, id, end) => {
              const link = board.edges.find(item => item.id === id);
              if (link) begin(event, byId.get(end ? link.from : link.to), end ? link.fromSide : link.toSide, undefined, link);
            }} />}
          {paths
            .filter(({ link }) => link.label || link.id === editing)
            .map(({ link: e, path: p }) => {
              return (
                <div
                  key={e.id}
                  className="edge-label"
                  data-item={e.id}
                  data-yarn={e.route === "yarn" ? e.id : undefined}
                  data-format={editing === e.id ? undefined : e.marks?.join(" ")}
                  style={{ left: p.x, top: p.y, fontSize: editing === e.id ? undefined : e.fontSize }}
                  data-typeface={editing === e.id ? undefined : e.typeface}
                  onPointerDown={review ? undefined : (ev) => {
                    ev.stopPropagation();
                    select(e.id);
                  }}
                  onDoubleClick={review ? undefined : () => edit(e.id)}
                >
                  {label(e)}
                </div>
              );
            })}
          {edge && edge.route !== "yarn" && !editing && !connection && (
            <svg className="wires" data-item={edge.id} width="1" height="1">
              {[edge.from, edge.to].map(id => {
                const start = id === edge.from;
                const p = anchor(byId.get(id)!, start ? edge.fromSide : edge.toSide);
                return (
                  <g key={id} onPointerDown={e => begin(e, byId.get(start ? edge.to : edge.from),
                    start ? edge.toSide : edge.fromSide, undefined, edge)}>
                    <circle cx={p.x} cy={p.y} r={14 / cam.zoom} className="end-hit" />
                    <circle cx={p.x} cy={p.y} r={6 / cam.zoom} className="end" />
                  </g>
                );
              })}
            </svg>
          )}
          {target && preview && (
            <svg className="wires" width="1" height="1">
              {sides.map(side => {
                const p = anchor(target, side);
                return <circle key={side} className="end" cx={p.x} cy={p.y} r={4 / cam.zoom} />;
              })}
              <circle className="snap-halo" cx={preview.moving.x} cy={preview.moving.y} r={12 / cam.zoom} />
              {connection?.route !== "yarn" && <circle className="snap" cx={preview.moving.x} cy={preview.moving.y} r={6 / cam.zoom} />}
            </svg>
          )}
          {drag?.kind === "create" && (
            <div
              className="ghost"
              style={{
                left: Math.min(drag.start.x, pos.x),
                top: Math.min(drag.start.y, pos.y),
                width: Math.abs(delta.x),
                height: Math.abs(delta.y),
              }}
            />
          )}
        </div>
      </div>
      {context && contextMenu(context.at)}
      {exportAction && active?.type === "section" && <SectionExport board={board} section={active}
        action={exportAction} close={() => setExportAction(undefined)} />}
      {review && section && <LinkTarget target={linked} revision={board.revision}
        fitTarget={() => linked && fitSection(linked.id)} fitBoard={() => fit()} />}
      {review ? <ReviewBar board={board} /> : (
      <header className="surface filebar" data-tauri-drag-region="">
        <span className="brand">
          <Waypoints size={21} />
          <span>Vic Jam</span>
        </span>
        <input
          key={board.id + board.title}
          aria-label="Board title"
          defaultValue={board.title}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            if (e.key === "Escape") e.currentTarget.value = board.title;
            if (e.key === "Enter" || e.key === "Escape") canvas.current?.focus({ preventScroll: true });
          }}
          onBlur={(e) => {
            const title = e.target.value.trim() || "Untitled";
            if (title !== board.title) commit({ type: "title", title });
          }}
        />
        <FileActions compact={compact} trigger={fileTrigger}>
          <Button role={actionRole} variant="ghost" title="New board" aria-label="New board" onClick={() => open(true)}>
            <Plus /> <span>{compact ? "New board" : "New"}</span>
          </Button>
          <Button role={actionRole} variant="ghost" title="Open JSON" aria-label="Open JSON" onClick={() => open()}
            aria-keyshortcuts={compact ? openKey.keys : undefined}>
            <FolderOpen /> <span>{compact ? "Open JSON…" : "Open"}</span>{compact && openKey.hint}
          </Button>
          <LocalDrafts compact={compact} current={board.id} list={doc.drafts} open={async id => {
            const next = await doc.openDraft(id);
            if (next) {
              choose();
              fit(next);
            }
          }} />
          {compact && <div role="separator" />}
          <Button role={actionRole} variant={compact ? "ghost" : "primary"} title={nodes.some(node => node.assetId) ? "Save JSON (images stay in this profile)" : "Save a portable JSON copy"} aria-label="Save JSON" onClick={doc.save}
            aria-keyshortcuts={compact ? saveKey.keys : undefined}>
            <Download /> <span>{compact ? "Save JSON" : "Save"}</span>{compact && saveKey.hint}
          </Button>
          <Button ref={shareButton} role={actionRole} variant="ghost" aria-label="Share" title="Share for review"
            aria-expanded={!!share} onClick={() => setShare(share ? false : "open")}>
            <Share2 /> <span>Share</span>
          </Button>
          {compact && <div role="separator" />}
          <BoardSettings compact={compact} board={board} onRename={(title) => commit({ type: "title", title })} />
        </FileActions>
      </header>
      )}
      {!review && share && <SharePanel key={board.id} board={board} progress={setUpload}
        section={active?.type === "section" ? active : undefined} copyNow={share === "copy"} close={() => {
        setShare(false);
        if (share === "copy") canvas.current?.focus({ preventScroll: true });
        else (fileTrigger.current ?? shareButton.current)?.focus();
      }} save={doc.save} />}

      {noted && (
        <NotesPanel key={board.id} board={board} section={noted} readOnly={!!review} takeFocus={focusNotes} doc={doc}
          onSelect={id => openNotes(id)} onLeave={leaveNotes} />
      )}
      {compact && !review ? (
        <span role="status" className="compact-status">{doc.status}</span>
      ) : (
        <StatusBar end={<StatusBarSegment live>{review ? "Revision " + board.revision : doc.status}</StatusBarSegment>}>
          <StatusBarSegment label="Tool">{review ? "Pan" : tools.find((t) => t[0] === tool)?.[2]}</StatusBarSegment>
          <StatusBarSegment label="Shapes" numeric>
            {nodes.length}
          </StatusBarSegment>
          <StatusBarSegment label="Links" numeric hideBelow={720}>
            {board.edges.length}
          </StatusBarSegment>
        </StatusBar>
      )}
      {!review && !nodes.length && !drag && tool === "select" && (
        <div className="welcome">
          <div className="sample">
            <span />
            <ArrowUpRight />
            <span />
          </div>
          <h1>Start a diagram</h1>
          <p>
            Double-click anywhere to add a box, or press <kbd>R</kbd>.
          </p>
          <Button variant="primary" onClick={() => placeShape("box", local(center(), cam))}>
            <Plus />
            Add a box
          </Button>
        </div>
      )}
      {formatTarget && !editing && !drag && !picker && (
        <FormatToolbar
          key={formatTarget.id}
          styles={labelRuns(formatTarget)}
          defaultSize={active ? 16 : 14}
          onFormat={formatLabel}
        />
      )}
      {active && !active.assetId && !editing && (!drag || active.type === "link") && !picker && (
        <div className={active.type === "link" ? "surface link-actions" : "surface colors"}
          ref={fillPosition} style={{ display: drag ? "none" : undefined }}>
          {active.type === "link" ? (
            <LinkActions key={JSON.stringify([board.id, active.id, active.label])} node={active} remove={remove}
              apply={patch => {
                const current = doc.current;
                const node = current.nodes.find(item => item.id === active.id);
                if (current.id !== board.id || node?.type !== "link" || node.label !== active.label) return;
                commit(...resizeEdits(current, node, { width: node.width, ...patch }));
              }} />
          ) : <>
          {colors.map((fill) => (
            <Button
              variant="ghost"
              aria-label={"Fill " + fill}
              key={fill}
              style={{ background: fill }}
              onClick={() => commit({ type: "updateNode", id: active.id,
                patch: { fill: active.type === "section" && fill === "#ffffff" ? undefined : fill } })}
            >
              {fill === (active.fill ?? "#ffffff").toLowerCase() && <Check size={12} />}
            </Button>
          ))}
          <CustomFill
            key={active.id}
            fill={originalFill}
            preview={setFillPreview}
            custom={!!active.fill && !colors.includes(active.fill.toLowerCase())}
            apply={fill => commit({ type: "updateNode", id: active.id, patch: { fill } })}
          />
          <span className="change-shape">{active.type !== "section" && <Button variant="ghost" title="Change shape" aria-label="Change shape"
            aria-haspopup="dialog" onClick={() => setLibrary(library === "replace" ? undefined : "replace")}><Shapes /></Button>}</span>
          <Button variant="ghost" title="Delete" aria-label="Delete" onClick={remove}>
            <Trash2 />
          </Button>
          </>}
        </div>
      )}
      {active?.assetId && !drag && !picker && (
        <div className="surface image-actions" ref={fillPosition} onClick={event => {
          // Keep F, undo and Delete working after a pointer click. Keyboard users stay on the button.
          if (event.detail) canvas.current?.focus({ preventScroll: true });
        }}>
          <Toolbar label="Image actions">
            <Button variant="ghost" icon={<SquareSquare />} pressed={!!active.framed}
              title={(active.framed ? "Remove frame" : "Add frame") + " (F)"} aria-keyshortcuts="F" onClick={toggleFrame}>
              Frame
            </Button>
            <Button variant="ghost" iconOnly icon={<Trash2 />} title="Delete" aria-label="Delete" onClick={remove} />
          </Toolbar>
        </div>
      )}
      {edge && !editing && !drag && (
        <div className="surface edge-menu">
          <Button variant="ghost" onClick={() => edit(edge.id)}>
            Edit label
          </Button>
          {otherRoutes.map(route => (
            <Button key={route} variant="ghost" onClick={() => setRoute(route)}>{routeActions[route].name}</Button>
          ))}
          {edge.route === "yarn" && (
            <div className="thread-colors" role="group" aria-label="Yarn color">
              {yarnColors.map(color => (
                <Button variant="ghost" key={color} aria-label={"Yarn color " + color}
                  style={{ background: color, color: readableInk(color) }}
                  onClick={() => commit({ type: "updateEdge", id: edge.id, patch: { color } })}>
                  {color === threadColor(edge.color) && <Check size={12} />}
                </Button>
              ))}
              <CustomFill key={edge.id} label="Yarn color" fill={threadColor(edge.color)} preview={setFillPreview}
                custom={!yarnColors.includes(threadColor(edge.color))}
                apply={color => commit({ type: "updateEdge", id: edge.id, patch: { color } })} />
            </div>
          )}
          <Button variant="ghost" onClick={remove} aria-label="Delete">
            <Trash2 />
          </Button>
        </div>
      )}
      {!review && library && !editing && (library !== "replace" || active) && (library !== "connect" || picker) && (
        <ShapeLibrary mode={library} right={innerWidth - canvasWidth() + 14} side={anchored && cam.x + anchored.x * cam.zoom < 340 ? "right" : "left"} current={library === "replace" ? shapeId(active!) : armed} pick={pickShape} close={closeLibrary} />
      )}
      {picker && (
        <div
          className="surface picker"
          style={{
            left: Math.min(canvasWidth() - 190, Math.max(5, screen(picker.end).left - 70)),
            top: Math.min(innerHeight - 65, Math.max(5, screen(picker.end).top + 8)),
          }}
        >
          {tools.slice(2, 5).map(([kind, Icon, name]) => (
            <Button
              variant="ghost"
              key={kind}
              title={name}
              aria-label={"Add " + name}
              onClick={() => extend(picker.source, picker.side, picker.end, kind, picker.route, picker.pin)}
            >
              <Icon />
            </Button>
          ))}
          <Button variant="ghost" title="More shapes" aria-label="More shapes" aria-pressed={library === "connect"}
            onClick={() => setLibrary("connect")}>
            <Shapes />
          </Button>
        </div>
      )}
      {doc.error && !(noted && doc.conflict) && (
        <div role="alert" className="surface error">
          {doc.error}
          <Button variant="ghost" aria-label="Dismiss" onClick={() => doc.setError("")}>
            <X />
          </Button>
        </div>
      )}
      {!review && <>
      <Toolbar label="Undo" className="surface undo">
        <Button
          variant="ghost"
          aria-label="Undo"
          title="Undo"
          aria-keyshortcuts="Control+Z Meta+Z"
          disabled={!doc.canUndo}
          onClick={() => {
            choose();
            doc.history();
          }}
        >
          <Undo2 />
        </Button>
        <Button
          variant="ghost"
          aria-label="Redo"
          title="Redo"
          aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z"
          disabled={!doc.canRedo}
          onClick={() => {
            choose();
            doc.history(true);
          }}
        >
          <Redo2 />
        </Button>
      </Toolbar>
      <DrawingToolbar compact={compact} tool={tool} choose={choose}
        shape={shape} setShape={setShape} fit={() => fit()} resetZoom={() => zoom(1 / cam.zoom)} />
      </>}
      <Toolbar label="Zoom" className="surface zoom" onClick={event => {
        if (event.detail && (event.target as Element).closest("button:not([aria-haspopup])"))
          canvas.current?.focus({ preventScroll: true });
      }}>
        <Button variant="ghost" aria-label="Zoom out" onClick={() => zoom(0.8)}>
          <Minus />
        </Button>
        <Button variant="ghost" title="Reset zoom" onClick={() => zoom(1 / cam.zoom)}>
          {Math.round(cam.zoom * 100)}%
        </Button>
        <Button variant="ghost" aria-label="Zoom in" onClick={() => zoom(1.25)}>
          <Plus />
        </Button>
        <ToolbarSeparator />
        <Button variant="ghost" aria-label="Fit board" title="Fit board (Shift+1)" aria-keyshortcuts="Shift+1" onClick={() => fit()}>
          <Maximize />
        </Button>
        {!review && <Button variant="ghost" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"
          aria-expanded={!!help} aria-haspopup="dialog" aria-keyshortcuts="?" aria-controls={help ? "shortcuts" : undefined}
          onPointerDown={event => { if (help) event.preventDefault(); }}
          onClick={event => {
            if (help) event.currentTarget.focus();
            setHelp(help ? undefined : event.currentTarget);
          }}>
          <CircleHelp />
        </Button>}
      </Toolbar>
      {help && (
        <ShortcutHelp tools={tools.map(([, , name, key]) => [name, key])} close={(restore) => {
          setHelp(undefined);
          if (restore) (help.isConnected ? help : canvas.current)?.focus({ preventScroll: true });
        }} />
      )}
    </main>
  );
}
