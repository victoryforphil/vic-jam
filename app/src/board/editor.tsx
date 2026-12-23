import { isTauri } from "@tauri-apps/api/core";
import { Button } from "../components/instrument/button";
import { Toolbar, ToolbarPopover, ToolbarSeparator } from "../components/instrument/toolbar";
import { StatusBar, StatusBarSegment } from "../components/instrument/status-bar";
import { PlusIcon as Plus, XIcon as X } from "../components/instrument/icons";
import { Fragment, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKey, type PointerEvent as Pointer } from "react";
import { flushSync } from "react-dom";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Anchor,
  ArrowUpRight,
  BookmarkPlus,
  Bot,
  BringToFront,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleHelp,
  ClipboardPaste,
  CodeXml,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FolderOpen,
  FileJson,
  History,
  Info,
  Link2,
  LocateFixed,
  Magnet,
  Maximize,
  MessageCircle,
  MessageCirclePlus,
  Minus,
  Move,
  NotebookPen,
  NotebookText,
  PanelTopClose,
  Pencil,
  Pin as PinIcon,
  PinOff,
  Group,
  Spline,
  Ungroup,
  Shapes,
  Share2,
  Redo2,
  Scan,
  Search,
  PaintBucket,
  SendToBack,
  SquareSquare,
  TextSelect,
  Trash2,
  Sheet,
  StickyNote,
  Table2,
  Type,
  Undo2,
  Waypoints,
} from "lucide-react";
import { AppMark } from "../components/app-mark";
import {
  adjacentCenter,
  adjustRoute,
  bounds,
  edgeEnd,
  edgeEnds,
  edgePath,
  endpointPoint,
  frameWidth,
  makeEdge,
  makeNode,
  opposite,
  routeHandle,
  pinnedSpots,
  sides,
  vectors,
  type EdgeEnd,
  type Endpoint,
  type Point,
} from "./geometry";
import { type Board, type BoardEdge, type BoardNode, type Pin, type Side, type Label, labelMarks } from "./model";
import { formatter, labelRuns, packLabel, type Format } from "./runs";
import { BlockLabel, RichLabel } from "./rich-label";
import { toggleTask, toMarkdown } from "./text-blocks";
import { LinkTarget, SharePanel, ReviewBar } from "./share";
import { CloudShare } from "./cloud-share";
import type { CloudSync } from "./cloud-sync";
import { cloudAccess } from "./cloud-access";
import { DesktopReconnect, useDesktopSession } from "./desktop-account";
import { pointerTrail } from "./pointer-trail";
import { CommentCard, CommentInbox, CommentPins, pinButton, useComments } from "./comments-view";
import { anchorTo } from "./comments";
import { PeerCursors, PeerEdges, PresenceStack, RemoteNote, usePresence, useRemoteHold } from "./presence-view";
import type { WebNavigation } from "./web-board";
import { useDocument } from "./use-document";
import { attach, connectorPreview, endpointAt, keptRoute, onStop, snapTarget } from "./connectors";
import { SideStops, SpotMark } from "./side-stops";
import { ConnectorInspector, routeActions, type LinePatch } from "./connector-inspector";
import { useConnectorBar } from "./use-connector-bar";
import { arrowMarker, dashArray, isStyled, normalizeLine, resolveLine, type ArrowMarker } from "./line-style";
import { YarnLayer, drawing, type Thread } from "./yarn-layer";
import { setYarnPhysics, useYarnPhysics } from "./yarn-preference";
import { threadColor, yarnColors } from "./yarn";
import { carriedLines, carriedNodes, holdsLine, movedEnds, moveEdits, movingNodes, placementEdits, resizeEdits, sectionAt, sectionBounds, sectionDepths, subtree } from "./sections";
import { crossedThreshold, dragRect, marqueeItems, selectionBounds } from "./selection";
import { activeDrill, groupCandidates, groupEdits, groupScope, selectedGroup, toggleGroup, ungroupEdits, withGroups, type Drill } from "./groups";
import { groupBox, linkedScale, scaleEdits, scaleGroup, scaleMembers, type Rect } from "./group-resize";
import { PenLayer } from "./pen-layer";
import { pinchCamera, trackPinch, wheelZooms, zoomCamera, type Camera } from "./canvas-gestures";
import { pathPoints, pathShape, type PathPoint } from "./paths";
import { alignCommands, alignEdits, alignUnits, type Align } from "./align";
import { leftBehind, snapMove, snapResize, snapScene, type ResizeScene, type Snap, type SnapMatches, type SnapScene } from "./move-snap";
import { setSnap, useSnapOptions } from "./snap-preference";
import { SnapGuides } from "./snap-guides";
import { ReviewAgents } from "./agents";
import { BoardSettings, SnapSwitches, type SettingsControls } from "./settings";
import { layerCommands, layerOrder, layerShortcut } from "./layers";
import { useSelectionTools } from "./use-fill-position";
import { setToolPlacement, useToolPlacement } from "./tool-placement";
import { labelRoom, resizeWithLabel, spaceForLabel, textHeight } from "./label-size";
import { draftText, textEdits } from "./text-box";
import { appearanceTargets, canHostLabel, companionOf, draftLabel, fixBlocker, fixEdits, followEdits, hostOf, isPairHost,
  labelAppearanceEdits, labelInk, labelIsOff, labelPair, labelTextEdits, movableEdits, recenterEdits, relayout, resizeWithLabelEdits,
  grownY, textFits, visibleLabel } from "./label-companion";
import { useLabelMode } from "./label-preference";
import { LabelEditor } from "./label-editor";
import { LinkActions, LinkCard } from "./link-card";
import { linkCardHeight, website } from "./links";
import { isNotionHost, notionPageId, notionSource } from "./notion";
import { NotionCard, NotionCardActions } from "./notion-card";
import { linkNotion } from "./notion-client";
import { ContextMenu } from "./context-menu";
import type { CreateCategory, CreateEntry } from "./create-menu";
import { SpaceTap } from "./create-shortcuts";
import { rememberCreated } from "./create-preference";
import { boardFiles, downloadFile } from "./files";
import { exportGraph } from "./graph-export";
import { SectionExport, type ExportAction } from "./section-export";
import { MyDocuments } from "./documents";
import { copyBuild } from "./build-section";
import { HostedFailure, hostedHint, useHostedDocuments } from "./hosted-documents";
import { build, shortSha } from "../build-info";
import { LocalDrafts, boardChoiceKey, type BoardChoice, type DraftControls, type RecentBoard } from "./local-drafts";
import { CustomFill } from "./custom-fill";
import { NotesPanel, NoteTab, besideCanvas } from "./notes";
import { fitNote, noteName, noteSize, noteViewPatch, noteViews, pinHost } from "./board-note";
import { NoteCard, NoteTools } from "./note-card";
import { FormatToolbar, markShortcut } from "./format-toolbar";
import "./editor.css";
import { appearanceOptions, chooseAppearance, useAppearance } from "./appearance";
import { readableInk } from "./theme";
import { AppearanceTools } from "./appearance-tools";
import { ShapeVisual } from "./shape-visual";
import { appearanceFor, appearanceInk, canStyle, previewAppearance, shadeChanges, type AppearanceKey, type ShapeAppearance } from "./shape-appearance";
import { creationYarn, styledShape } from "./creation-style";
import { ColorSwatches, fillColors, useRecentColors } from "./color-swatches";
import { BoardImage } from "./board-image";
import { pasteImage } from "./images";
import { canvasPasteEdits, captureCanvasCopy, readCanvasCopy, rememberCanvasCopy, type CanvasCopy } from "./canvas-clipboard";
import { corners, keepsProportions, type Corner } from "./resize";
import { isLinkTarget, parseReview, type ImageUpload } from "./sharing";
import { DrawingToolbar, defaults, tools, type Tool } from "./drawing-toolbar";
import { FileActions, menuShortcut } from "./file-actions";
import { DrawingArt, ShapeArt, ShapeLibrary, pickerEntries, symbolCaption, symbolName, type LibraryMode } from "./shape-library";
import { captureDrawing, drawingKey, drawingSources } from "./custom-drawings";
import { DrawingName } from "./drawing-name";
import { isIcon, libraryAsset, replacement, shapeAsset, shapeId, searchShapes, shapeSize } from "./shapes";
import { ShortcutHelp } from "./shortcut-help";
import { CommandMenu } from "./command-menu";
import { paletteShortcut, type Entry } from "./command-search";
import { codeAllowance, codeLimitMessage, languageNames } from "./code";
import { preferLanguage, preferredLanguage } from "./code-preference";
import { CodePanel } from "./code-panel";
import { TablePanel } from "./table-panel";
import { runTableAction } from "./table-actions";
import { tableCommands } from "./table-commands";
import { canCollapse, cleanPatch, collapsePatch, isTableView, stylePatch, tableName, viewPatch } from "./item-view";
import { ItemTools, lookNames } from "./item-tools";
import { fitTable } from "./table-layout";
import { blankCells, formatTsv, tableLooks, tableSize, type TableAction } from "./table";

type Connection = {
  kind: "connect";
  start: Point;
  fixed: Endpoint;
  route: BoardEdge["route"];
  quick?: true;
  reconnect?: { edge: BoardEdge; end: EdgeEnd };
  /** From the pointer to the center of the end it grabbed. */
  grip: Point;
  /** Runs once a new connector is saved. */
  done?: () => void;
};
type Drag =
  | { kind: "pan"; start: Point; origin: Camera }
  | { kind: "marquee"; start: Point; add: boolean }
  | { kind: "move"; start: Point; ids: Set<string>; scene?: SnapScene; toggle?: string; noteId?: string }
  | { kind: "resize"; start: Point; node: BoardNode; corner: Corner; scene: ResizeScene }
  | { kind: "scale"; start: Point; ids: Set<string>; box: Rect; corner: Corner; scene: ResizeScene }
  | { kind: "create"; start: Point; shape: string }
  | { kind: "bend"; start: Point; edge: BoardEdge }
  | Connection;
const zero = { x: 0, y: 0 };
const home = { ...zero, zoom: 1 };
const difference = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const local = (p: Point, cam: Camera) => ({ x: (p.x - cam.x) / cam.zoom, y: (p.y - cam.y) / cam.zoom });
const point = (e: { clientX: number; clientY: number }) => ({ x: e.clientX, y: e.clientY });
const labelSize = (item: BoardNode | BoardEdge) => "type" in item ? item.type === "section" ? 20 : 16 : 14;
const openKey = menuShortcut("O");
const saveKey = menuShortcut("S");
const mac = /Mac/.test(navigator.platform);
const clipboardShortcut = (key: string) => ({ shortcut: (mac ? "⌘ " : "Ctrl ") + key, keys: menuShortcut(key).keys });
const editableTarget = (target: EventTarget | null) => target instanceof Element &&
  (target.closest("input, textarea, select, [role=textbox], [contenteditable]:not([contenteditable=false])") ||
    (target instanceof HTMLElement && target.isContentEditable));
/** The bars that act on the selection. */
const selectionTools = ".formatting, .colors, .link-actions, .align-actions, .image-actions, .connector-inspector";
const fillNames = ["White", "Yellow", "Peach", "Pink", "Purple", "Blue", "Green"];
const lineNames = ["Red", "Ochre", "Green", "Blue", "Purple", "Charcoal", "Sand"];
const toolAliases: Partial<Record<Tool, string>> = {
  select: "pointer cursor move", hand: "drag navigate", box: "rectangle square", ellipse: "circle oval",
  diamond: "rhombus", symbol: "shape library picker icons", bent: "elbow line link", straight: "arrow line link",
  yarn: "pin string thread link", section: "frame area", pen: "draw path freehand", text: "writing textbox label typography",
  table: "grid spreadsheet table rows columns cells data", "floating-note": "sticky markdown document comment page",
};
// Words people search for that a context menu label leaves out.
const actionAliases: Record<string, string> = {
  "Copy as PNG": "export image clipboard", "Save as PNG": "export image download",
  "Save as SVG": "export vector download", "Export graph JSON": "download data",
  "Copy section review link": "share url", "Copy note review link": "share url", "Edit note": "open markdown write",
  "Show as icon": "note view button small", "Show as title": "note view first line", "Show as document": "note view embed scroll",
  "Pin to…": "attach follow move with item", "Unpin": "detach release", "Change shape…": "replace swap symbol",
  "Connect right": "quick connect", "Hide controls": "clean content presentation", "Show controls": "clean editing toolbar",
  "Show as Table": "switch view document simple", "Show as Sheet": "switch view spreadsheet grid", "Edit label": "rename text", "Delete": "remove",
  "Make label movable": "drag detach text box", "Fix label": "attach lock merge text back into shape",
  "Re-center label": "reset position text", "Move label": "select drag text on its own",
};
// Category of each context menu action. The rest are edits.
const actionCategories: Record<string, string> = {
  "Copy as PNG": "Export", "Save as PNG": "Export", "Save as SVG": "Export", "Export graph JSON": "Export",
  "Copy section review link": "File", "Copy note review link": "File", "Fit section": "View", "Edit notes": "Notes", "Add notes": "Notes",
  "Edit note": "Notes", "Copy Markdown": "Notes", "Pin to…": "Notes", "Unpin": "Notes",
  ...Object.fromEntries(noteViews.map(view => [`Show as ${view}`, "Notes"])),
  "Connect right": "Connect", "Start arrow here": "Connect", "Start yarn here": "Connect",
  ...Object.fromEntries(layerCommands.map(({ label }) => [label, "Arrange"])),
};
const layerIcons = { forward: ChevronUp, backward: ChevronDown, front: BringToFront, back: SendToBack };
const alignIcons = {
  left: AlignStartVertical, center: AlignCenterVertical, right: AlignEndVertical,
  top: AlignStartHorizontal, middle: AlignCenterHorizontal, bottom: AlignEndHorizontal,
};
const noteViewIcons = { icon: NotebookText, title: Type, document: StickyNote };
const nudge: Record<string, Point> = { ArrowUp: vectors.top, ArrowDown: vectors.bottom, ArrowLeft: vectors.left, ArrowRight: vectors.right };

export function Editor({ review, section, compact = false, cloud, web }: {
  review?: Board; section?: string; compact?: boolean; cloud?: CloudSync; web?: WebNavigation;
}) {
  const doc = useDocument(review, cloud);
  const { board, commit } = doc;
  const appearance = useAppearance();
  const { recent: recentColors, remember: rememberColor } = useRecentColors();
  const yarnDefault = creationYarn(appearance.resolved);
  const [cam, setCam] = useState<Camera>(home);
  const fileTrigger = useRef<HTMLButtonElement>(null);
  const [palette, setPalette] = useState(false);
  const [recent, setRecent] = useState<BoardChoice[]>([]);
  const commandsRef = useRef<() => Entry[]>(() => []);
  const settings = useRef<SettingsControls>(null);
  const hostedDocuments = useHostedDocuments();
  const desktop = isTauri() && !review;
  const hosted = desktop ? hostedDocuments : undefined;
  const session = useDesktopSession();
  const disconnected = desktop && !!cloud && session.phase !== "connected";
  const draftList = useRef<DraftControls>(null);
  const documentList = useRef<DraftControls>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const exportNotes = useRef(false);
  const yarn = useYarnPhysics();
  const snapping = useSnapOptions();
  const toolPlacement = useToolPlacement();
  const labelMode = useLabelMode();
  const snapSwitch = useRef<HTMLInputElement>(null);
  const actionRole = compact ? "menuitem" : undefined;
  const [shape, setShape] = useState(defaults);
  const [library, setLibrary] = useState<LibraryMode>();
  const [libraryOrigin, setLibraryOrigin] = useState<Point>();
  const [namingDrawing, nameDrawing] = useState<BoardNode[]>();
  // The library shape waiting to be placed.
  const [armed, arm] = useState<string>();
  const [tool, setTool] = useState<Tool>("select");
  const [penDraft, setPenDraft] = useState<PathPoint[]>([]);
  const [selection, selectOnly] = useState<Set<string>>(() => new Set());
  // One member of a group, selected alone. The group stays its context and its membership never changes.
  const [drill, setDrill] = useState<Drill>();
  // The member a press just switched to, so the double click that follows drills in rather than edits.
  const switched = useRef<string>(undefined);
  const setSelection = (ids: ReadonlySet<string>) => {
    setDrill(undefined);
    selectOnly(withGroups(doc.current.nodes, ids));
  };
  function drillTo(node: BoardNode) {
    if (!node.groupId) return;
    setDrill({ group: node.groupId, member: node.id });
    selectOnly(new Set([node.id]));
  }
  const [reshaping, reshape] = useState("");
  // Closed paths have two colors. The swatches change one at a time.
  const [painting, paint] = useState<"fill" | "stroke">("stroke");
  // A shape and its movable label, selected together, act as that one shape.
  const pair = review ? undefined : labelPair(board.nodes, selection);
  const multiple = selection.size > 1 && !pair;
  const selected = pair ? pair.host.id : selection.size === 1 ? selection.values().next().value : undefined;
  const select = (id?: string) => setSelection(id ? new Set([id]) : new Set());
  const [editing, edit] = useState("");
  const [textDraft, setTextDraft] = useState<BoardNode>();
  // The box of the text being typed. It only shapes what is on screen. The board changes when the edit finishes.
  const [typed, setTyped] = useState<{ id: string; height: number } & Partial<Rect>>();
  // Where a double click opened a code panel, to put the caret there.
  const codeEntry = useRef<Point>(undefined);
  const [drag, setDrag] = useState<Drag>();
  const captured = useRef<number | undefined>(undefined);
  const middlePan = useRef(false);
  // A comment or pin placed by touch waits for the finger to lift, because a second finger makes it a pinch.
  const touchTap = useRef<{ id: number; act: (at: Point) => void }>(undefined);
  const pinchStart = useRef(() => {});
  // What was selected before the press that is still down.
  const selectedBefore = useRef<{ ids: Set<string>; drill?: Drill }>(undefined);
  const didDrag = useRef(false);
  const [pos, setPos] = useState(zero);
  // Control or Command held while a connector end moves, so it slides without the stops.
  const [sliding, setSliding] = useState(false);
  // What a connector tool would start from under the pointer, before any press.
  const [aim, setAim] = useState<Extract<Endpoint, { node: BoardNode }>>();
  // Where a move or resize would land and what it lines up with. The matches also outlive renders, so a drop repeats its preview.
  const [snap, setSnapped] = useState<Snap>();
  const snapMatches = useRef<SnapMatches>(undefined);
  const [picker, setPicker] = useState<{
    source: BoardNode;
    side: Side;
    at?: number;
    pin?: Pin;
    end: Point;
    route: BoardEdge["route"];
  }>();
  const [space, setSpace] = useState(false);
  const spaceTap = useRef(new SpaceTap());
  const [fillPreview, setFillPreview] = useState<string>();
  const [appearancePreview, setAppearancePreview] = useState<ShapeAppearance>();
  const [fontPreview, setFontPreview] = useState<{ id: string; size: number }>();
  const [upload, setUpload] = useState<ImageUpload>();
  const [share, setShare] = useState<{ sectionId?: string; copyNow?: boolean }>();
  const [reviewAgents, setReviewAgents] = useState(false);
  const shareButton = useRef<HTMLButtonElement>(null);
  const [help, setHelp] = useState<HTMLElement | SVGElement>();
  const [exportAction, setExportAction] = useState<ExportAction>();
  const canvas = useRef<HTMLDivElement>(null);
  // Set while the keyboard comes back to an item, whose focus handler would otherwise select it alone.
  const returning = useRef(false);
  const toolsOrigin = useRef<Element>(null);
  const pointer = useRef<Point | null>(null);
  const [trail] = useState(() => pointerTrail());
  const createPointer = useRef<Point>(undefined);
  const clipboardCopy = useRef<CanvasCopy>(undefined);
  const lastCanvasPaste = useRef<{ text: string; boardId: string; at: Point; count: number }>(undefined);
  // A link to a note that shows only its icon or title opens the text with it.
  const [notes, setNotes] = useState(() => review?.nodes.some(node => node.id === section && node.type === "note" && node.view !== "document") ? section! : "");
  // The note waiting for an item to be pinned to, and the item under the pointer.
  const [pinning, setPinning] = useState<{ note: string; over?: string }>();
  const pendingNotes = useRef<number | undefined>(undefined);
  const focusNotes = useRef(false);
  const [, requestFocus] = useReducer((count: number) => count + 1, 0);
  // The notes panel narrows the canvas, so measure it rather than the window.
  const canvasWidth = () => canvas.current?.clientWidth ?? innerWidth;
  const center = () => ({ x: canvasWidth() / 2, y: innerHeight / 2 });
  const [context, setContext] = useState<{
    at: Point; world: Point; origin: HTMLElement | SVGElement; keyboard: boolean; createOnly: boolean;
  }>();
  const [ghost, setGhost] = useState<CreateEntry>();
  const drawings = useMemo(() => new Map(board.customDrawings?.map(drawing => [drawing.id, drawing])), [board.customDrawings]);
  const connection = drag?.kind === "connect" ? drag : undefined;
  const cursor = connection?.quick ? local(pos, cam) : pos;
  const delta = drag ? difference(cursor, drag.start) : zero;
  const moved = crossedThreshold(delta, cam.zoom);
  // The pointer travel after snapping, for a move, a resize or a group scale.
  const by = snap?.delta ?? delta;
  const layout = useMemo(() => board.nodes.map(node => node.id).join(), [board.nodes]);
  const hasLayers = board.nodes.some(node => selection.has(node.id));
  // Handles would crowd the guides, and none of them apply mid-move.
  const carrying = drag?.kind === "move" && moved;
  const drilled = activeDrill(board.nodes, selection, drill);
  // A group's members scale together, so the preview and the commit share one placement.
  const scaling = drag?.kind === "scale" && moved
    ? scaleGroup(board, drag.ids, drag.box, by, drag.corner, textHeight, labelRoom) : undefined;
  const freeEnds = scaling?.ends ?? (drag?.kind === "move" && moved
    ? movedEnds(board, drag.ids, end => ({ x: end.x + by.x, y: end.y + by.y })) : undefined);
  const depths = useMemo(() => sectionDepths(board.nodes), [board.nodes]);
  const committedNode = board.nodes.find(node => node.id === selected);
  const pathPaint = committedNode?.path?.closed ? painting : "stroke";
  const paintKey = committedNode?.path ? pathPaint : "fill";
  const fillStyled = committedNode && (committedNode.appearance?.background !== undefined || committedNode.appearance?.backgroundColor !== undefined);
  const frameStyled = committedNode && committedNode.appearance?.frameColor !== undefined;
  const appearanceNodes = !review && !editing && !drag && !picker && !library
    ? appearanceTargets(board.nodes, selection) : [];
  const paper = appearance.resolved === "dark" ? "#151515" : "#f6f8fa";
  function quickPaint(key: "fill" | "stroke", color?: string): ShapeAppearance | undefined {
    if (key === "stroke" && frameStyled) return { frameColor: color };
    if (key !== "fill" || !fillStyled || !committedNode) return;
    if (!color) return { background: "none" };
    return { backgroundColor: color, ...(appearanceFor(committedNode).background === "none" && { background: "solid" }) };
  }
  const grown = (n: BoardNode) => {
    if (typed?.id !== n.id || editing !== n.id) return n;
    const host = n.labelFor ? board.nodes.find(node => node.id === n.labelFor) : undefined;
    return { ...n, ...typed, ...(host && { y: grownY(host, n, typed.height) }) };
  };
  const nodes = board.nodes.map((n) => {
    if (drag?.kind === "move" && moved && drag.ids.has(n.id)) return { ...n, x: n.x + by.x, y: n.y + by.y };
    if (fillPreview && selected === n.id) {
      const paint = quickPaint(paintKey, fillPreview);
      return paint ? previewAppearance(n, paint) : { ...n, [paintKey]: fillPreview };
    }
    if (drag?.kind === "resize" && moved) {
      if (drag.node.id === n.id) return { ...n, ...resizeWithLabel(drag.node, by, drag.corner) };
      if (n.labelFor === drag.node.id) {
        return { ...n, ...relayout(n, drag.node, resizeWithLabel(drag.node, by, drag.corner), textHeight) };
      }
    }
    if (scaling?.placed.has(n.id)) return { ...n, ...scaling.placed.get(n.id) };
    if (typed?.id === n.id && editing === n.id) return grown(n);
    if (!appearancePreview || !selection.has(n.id)) return n;
    if (!n.labelFor || !selection.has(n.labelFor)) return previewAppearance(n, appearancePreview, true);
    const { opacity } = appearancePreview;
    return opacity === undefined ? n : previewAppearance(n, { opacity });
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const active = selected ? byId.get(selected) : undefined;
  const pathBeingEdited = tool === "select" ? byId.get(reshaping) : undefined;
  const edge = board.edges.find((e) => e.id === selected);
  // Another session's save waits for these. A code panel or table being edited is busy only while its text has the caret.
  const edited = byId.get(editing)?.type;
  const labeling = !!editing && edited !== "code" && edited !== "table";
  // Text in an open edit reaches the board when the edit finishes, so nothing is fully saved before that.
  // "Saved to cloud" is about this tab only, so it doesn't stand alone while other edits wait on this device.
  const status = labeling && doc.status.startsWith("Saved") ? "Editing…"
    : web?.elsewhere && doc.status === "Saved to cloud" ? web.elsewhere.key ? "Unsynced edits on this device" : "Unsynced edits in another tab"
    : doc.status;
  // However an edit ends, its unfinished text no longer belongs in storage.
  useEffect(() => { doc.holdLabel(); }, [editing]);
  const gesturing = () => captured.current !== undefined || doc.holdsText() || labeling ||
    !!(drag || picker || textDraft || context || fillPreview || appearancePreview || fontPreview || pathBeingEdited);
  useRemoteHold(cloud, gesturing);
  const presence = usePresence(cloud, () => ({ editing: gesturing(), ...trail.take() }));
  const comments = useComments(cloud, board.id);
  const commenting = comments?.placing;
  // Someone who opened a card from the keyboard goes back to its pin. Everyone else goes back to the canvas.
  const fromPin = useRef<string>(undefined);
  const remote = doc.sync?.remote;
  // Another session may have removed what is selected or open here.
  useEffect(() => {
    if (!remote) return;
    const ids = new Set([...board.nodes, ...board.edges].map(item => item.id));
    if ([...selection].some(id => !ids.has(id))) setSelection(new Set([...selection].filter(id => ids.has(id))));
    if (editing && !ids.has(editing)) edit("");
    if (reshaping && !ids.has(reshaping)) reshape("");
    if (pinning && !ids.has(pinning.note)) setPinning(undefined);
  }, [remote]);
  const paintValue = committedNode && (paintKey === "fill" && fillStyled
    ? appearanceFor(committedNode).background === "none" ? undefined : appearanceFor(committedNode).backgroundColor
    : paintKey === "stroke" && frameStyled ? committedNode.appearance?.frameColor : committedNode[paintKey]);
  const paintLabel = paintKey === "stroke" ? "Line" : "Fill";
  const paintColors = paintKey === "stroke" ? yarnColors : fillColors;

  function applyAppearance(changes: ShapeAppearance, reveal = false) {
    const edits = labelAppearanceEdits(doc.current.nodes, selection, changes, reveal);
    if (!edits.length || !commit(...edits)) return false;
    if (changes.backgroundColor) rememberColor(changes.backgroundColor);
    if (changes.frameColor) rememberColor(changes.frameColor);
    return true;
  }

  function applyNodeColor(color: string | undefined, key = paintKey) {
    if (!committedNode) return;
    const paint = quickPaint(key, color);
    if (paint) { applyAppearance(paint); return; }
    if (committedNode[key]?.toLowerCase() === color) return;
    if (commit({ type: "updateNode", id: committedNode.id, patch: { [key]: color } }) && color) rememberColor(color);
  }

  function applyNodeSwatch(color: string) {
    const reset = committedNode?.path && !(paintKey === "stroke" && frameStyled) && paintValue?.toLowerCase() === color ||
      committedNode?.type === "section" && color === "#ffffff";
    applyNodeColor(reset ? undefined : color);
  }

  function applyYarnColor(color: string) {
    if (edge && threadColor(edge.color) !== color && commit({ type: "updateEdge", id: edge.id, patch: { color } })) {
      rememberColor(color);
    }
  }

  // Style choices apply as they are made. One choice is one history step, and a repeat is not a step.
  function applyLine(choice: LinePatch) {
    if (!edge || edge.route === "yarn") return;
    const patch = normalizeLine(choice);
    if (Object.entries(patch).every(([key, value]) => edge[key as keyof BoardEdge] === value)) return;
    if (commit({ type: "updateEdge", id: edge.id, patch }) && patch.color) rememberColor(patch.color);
  }

  /** The adjustment that puts a connector's handle under a point on the board. */
  function routeTo(link: BoardEdge, at: Point) {
    const [a, b] = edgeEnds(link, byId);
    return adjustRoute(link, a, b, at, cam.zoom, !!link.label);
  }

  // A finished bend or slide is one history step. Landing where it started adds none.
  function adjustEdge(id: string, at: Point) {
    const link = doc.current.edges.find(item => item.id === id);
    const patch = link && routeTo(link, at);
    if (link && patch && (patch.bend !== link.bend || patch.bendAt !== link.bendAt)) commit({ type: "updateEdge", id, patch });
  }

  function resetRoute() {
    if (edge && (edge.bend !== undefined || edge.bendAt !== undefined)) {
      commit({ type: "updateEdge", id: edge.id, patch: { bend: undefined, bendAt: undefined } });
    }
  }

  /** Arrow keys on a focused handle move it a few screen pixels, or ten times that with Shift. */
  function nudgeRoute(event: ReactKey, link: BoardEdge, handle: NonNullable<ReturnType<typeof routeHandle>>) {
    const key = nudge[event.key];
    if (!key) return;
    event.preventDefault();
    event.stopPropagation();
    const step = (event.shiftKey ? 60 : 6) / cam.zoom;
    adjustEdge(link.id, { x: handle.x + key.x * step, y: handle.y + key.y * step });
  }
  const hasDocument = (node?: BoardNode) => node?.type === "section" || node?.type === "note";
  const noted = hasDocument(byId.get(notes)) ? byId.get(notes) : undefined;
  const reviewToken = review ? parseReview(location.hash)?.token : undefined;
  const notionScope = (node: BoardNode) => cloud || reviewToken ? { board: board.id, node: node.id, viewer: reviewToken } : undefined;
  const notionWaiting = (node: BoardNode) => !!(node.notion?.ref && cloud && !cloud.hasNotionRef(node.id, node.notion.ref));
  const linked = review && section ? board.nodes.find(node => node.id === section && isLinkTarget(node)) : undefined;
  // The focused shape and the movable label that goes with it, whichever of the two is focused.
  const companion = active && companionOf(nodes, active.id);
  const labelNode = active?.labelFor ? active : companion;
  const labelHost = active?.labelFor ? hostOf(nodes, active) : companion && active;
  const formatTarget = active?.assetId || active?.type === "code" || active?.type === "table" || active?.type === "note" || active?.type === "link" || active?.type === "path" || active?.type === "drawing" ? undefined : companion ?? active ?? edge;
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
    const next = packLabel(runs.map(formatter(runs, change)));
    // Whole-box formatting changes styles, never the structure of the lines.
    if ("type" in formatTarget && formatTarget.type === "text") finishText(formatTarget, { ...next, blocks: formatTarget.blocks });
    else applyLabel(formatTarget, next);
  }

  const connecting = tool === "straight" || tool === "bent" || tool === "yarn";
  const tip = connection ? { x: cursor.x + connection.grip.x, y: cursor.y + connection.grip.y } : cursor;
  const fixedId = connection && "node" in connection.fixed ? connection.fixed.node.id : undefined;
  const target = connection && snapTarget(nodes, fixedId, tip, cam.zoom, connection.route === "yarn");

  function choose(next: Tool = "select", focus: "canvas" | "options" = "canvas") {
    cancelNotesClick();
    if (focus === "canvas") canvas.current?.focus({ preventScroll: true });
    setTool(next);
    setPenDraft([]);
    reshape("");
    setLibrary(next === "symbol" ? "place" : undefined);
    setLibraryOrigin(undefined);
    nameDrawing(undefined);
    arm(undefined);
    setPicker(undefined);
    endDrag();
    setHelp(undefined);
    setShare(undefined);
    setPinning(undefined);
    comments?.place(undefined);
    setFillPreview(undefined);
    edit("");
    setTextDraft(undefined);
    select();
  }

  function zoom(factor: number, at = center()) {
    setCam(prev => zoomCamera(prev, factor, at));
  }

  function fitSection(id = selected) {
    const { x, y, width, height } = sectionBounds(board, id);
    const top = review ? 120 : 196, bottom = innerWidth <= 980 ? 175 : 122;
    const across = canvasWidth();
    const zoom = Math.min(2, (across - 72) / width, Math.max(80, innerHeight - top - bottom) / height);
    setCam({ zoom, x: (across - width * zoom) / 2 - x * zoom,
      y: (innerHeight + top - bottom - height * zoom) / 2 - y * zoom });
  }

  function fitBounds({ x, y, width, height }: ReturnType<typeof bounds>) {
    const across = canvasWidth();
    const zoom = Math.max(0.05, Math.min(1.4, (across - 96) / width, (innerHeight - 210) / height));
    setCam({ zoom, x: across / 2 - (x + width / 2) * zoom, y: innerHeight / 2 - (y + height / 2) * zoom });
  }

  function fit(b: Board = board) {
    if (b.nodes.length || b.edges.length) fitBounds(sectionBounds(b));
    else setCam(home);
  }

  function fitLinked() {
    if (linked?.type === "note") fitBounds(bounds(linked));
    else if (linked) fitSection(linked.id);
  }

  useEffect(() => {
    if (linked) fitLinked();
    else fit(board);
    const el = canvas.current!;
    if (!review && document.activeElement === document.body) el.focus({ preventScroll: true });
    const zooms = wheelZooms();
    function wheel(e: WheelEvent) {
      const zooming = zooms(e);
      if (e.target instanceof Element && e.target.closest("[data-notion-scroll]")) return;
      // A code panel or table being edited keeps its wheel. A selected one does while it has somewhere to scroll.
      // Pinch and Control-wheel still zoom the board.
      const code = !e.ctrlKey && !e.metaKey && e.target instanceof Element && e.target.closest<HTMLElement>("[data-code-scroll], [data-table-scroll], [data-note-scroll]");
      if (code) {
        const scroller = code.matches("[data-table-scroll], [data-note-scroll]") ? code : code.querySelector(".cm-scroller, .code-fallback");
        if ((code.dataset.codeScroll ?? code.dataset.tableScroll) === "editing" || (scroller &&
          (scroller.scrollHeight > scroller.clientHeight || scroller.scrollWidth > scroller.clientWidth))) return;
      }
      e.preventDefault();
      setContext(undefined);
      if (captured.current !== undefined) endDrag();
      if (zooming) zoom(Math.exp(-e.deltaY * 0.003), { x: e.clientX, y: e.clientY });
      else setCam((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    const stopPinch = trackPinch(el, {
      start: () => pinchStart.current(),
      move: (before, after) => setCam(prev => pinchCamera(prev, before, after)),
    });
    return () => {
      el.removeEventListener("wheel", wheel);
      stopPinch();
    };
  }, []);

  const centered = (at: Point, { width, height }: Pick<BoardNode, "width" | "height">) =>
    ({ x: at.x - width / 2, y: at.y - height / 2, width, height });

  // Compact presets apply to shapes; sections keep their own size and translucent fill.
  function draftShape(type: string, at: Point, size?: Pick<BoardNode, "width" | "height">, source?: BoardNode) {
    const drawing = board.customDrawings?.find(item => drawingKey(item.id) === type);
    if (drawing) {
      const factor = size ? Math.min(size.width / drawing.width, size.height / drawing.height) : 1;
      const node = makeNode("drawing", at, drawing.width * factor, drawing.height * factor);
      return { ...node, fill: undefined, drawingId: drawing.id };
    }
    const presets = compact && type !== "section";
    if (type === "table") {
      // Ready to type: three columns of three rows, with a header. The theme colors it.
      const width = Math.max(tableSize.minWidth, size?.width ?? tableSize.width), height = Math.max(tableSize.minHeight, size?.height ?? tableSize.height);
      return { ...makeNode("table", at, width, height), fill: undefined, cells: blankCells(), header: true as const };
    }
    if (type === "document-table") {
      // The same three by three cells, drawn as a table that fits its text.
      const cells = blankCells();
      const { width, height } = fitTable({ cells, header: true, width: tableSize.width });
      return { ...makeNode("table", at, width, height), fill: undefined, cells, header: true as const, view: "table" as const };
    }
    if (type === "floating-note") {
      return { ...makeNode("note", at), ...centered(at, fitNote("document", size ?? noteSize)), fill: undefined, view: "document" as const };
    }
    if (type === "code") {
      // The theme colors a code panel.
      return { ...makeNode("code", at, 440, 280), fill: undefined, source: "", language: preferredLanguage() };
    }
    // Library shapes have natural sizes of their own.
    if (presets && ["box", "ellipse", "diamond"].includes(type)) size ??= shape.size;
    const fill = source ? source.fill : presets ? shape.fill : undefined;
    return styledShape(type, at, size, appearance.resolved, fill);
  }

  function placeText(at: Point, width?: number) {
    if (review) return;
    const node = draftText(at, width);
    choose();
    setTextDraft(node);
    edit(node.id);
    reveal(node);
  }

  function finishText(node: BoardNode, label: (Label & { blocks?: BoardNode["blocks"] }) | undefined, cancel = false) {
    if (node.labelFor) return finishCompanion(node, label, cancel);
    const draft = textDraft?.id === node.id;
    const current = doc.current;
    const item = draft ? node : current.nodes.find(item => item.id === node.id && item.type === "text");
    if (item && label) {
      const edits = textEdits(current, item, label, textHeight({ ...item, ...label }));
      if (edits.length && !commit(...edits)) return false;
      if (draft && edits.length) select(item.id);
      if (!draft && !label.label.trim()) select();
    }
    setTextDraft(undefined);
    return true;
  }

  /** A movable label saves like a text box, but never leaves its shape's group or section. */
  function finishCompanion(node: BoardNode, label: (Label & { blocks?: BoardNode["blocks"] }) | undefined, cancel: boolean) {
    const draft = textDraft?.id === node.id;
    const current = doc.current;
    const item = draft ? node : current.nodes.find(item => item.id === node.id);
    const edits = item && label ? labelTextEdits(current, item, label, textHeight({ ...item, ...label })) : [];
    const blank = !!label && !label.label.trim();
    if (draft) {
      const restored = doc.finishFirstLabel(node.labelFor!, edits, cancel);
      if (restored) {
        select(restored);
        reveal(byId.get(restored)!);
      } else if (edits.length && !drilled) select(node.labelFor);
    } else if (edits.length) {
      if (!commit(...edits)) return false;
      if (blank) select(node.labelFor);
    }
    setTextDraft(undefined);
    return true;
  }

  /** Keeps unfinished text in storage and sizes its box, without touching the board or its history. */
  function typeLabel(item: BoardNode | BoardEdge, text: (Label & { blocks?: BoardNode["blocks"] }) | undefined) {
    if (!text) {
      setTyped(undefined);
      doc.holdLabel();
      return;
    }
    if (!("width" in item)) return doc.holdLabel([{ type: "updateEdge", id: item.id, patch: text }]);
    // `item` carries the typed size. Growth starts from what the board holds.
    const node = committed(item), next = { ...node, ...text };
    if (node.type === "text") {
      const height = textHeight(next);
      setTyped({ id: node.id, height });
      doc.holdLabel((node.labelFor ? labelTextEdits : textEdits)(doc.current, node, text, height));
      return;
    }
    const room = labelRoom(next);
    setTyped(room && { id: node.id, ...room });
    doc.holdLabel([{ type: "updateNode", id: node.id, patch: { ...text, ...room } }]);
  }

  const committed = (item: BoardNode) => doc.current.nodes.find(node => node.id === item.id) ?? textDraft ?? item;

  function placeShape(type: string, at: Point, size?: Pick<BoardNode, "width" | "height">, instant = false) {
    add(draftShape(type, at, size), undefined, instant);
  }

  function add(node: BoardNode, connection?: BoardEdge, instant = false) {
    const edits = placementEdits(doc.current, node);
    if (connection) doc.createConnected(edits, connection);
    else commit(...edits);
    choose();
    select(node.id);
    if (!instant && node.type !== "link" && node.type !== "drawing") openItem(node.id);
    if (!instant) reveal(node);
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
    from?: Pick<BoardEdge, "fromAt" | "fromPin">,
  ) {
    const { width, height } = shapeSize(type, source);
    const v = vectors[side];
    const destination = end
      ? { x: end.x + v.x * width / 2, y: end.y + v.y * height / 2 }
      : adjacentCenter(nodes, source, side, { width, height });
    const authored = doc.current.nodes.find(node => node.id === source.id) ?? source;
    const node = draftShape(type, destination, { width, height }, authored);
    add(node, { ...newEdge(source.id, side, node.id, opposite[side], route), ...from });
  }

  function newEdge(...args: Parameters<typeof makeEdge>) {
    const edge = makeEdge(...args);
    return edge.route === "yarn" && yarnDefault ? { ...edge, color: yarnDefault } : edge;
  }

  /** One checkbox press is one history step. */
  function checkTask(id: string, line: number, pointer: boolean) {
    const node = doc.current.nodes.find(node => node.id === id);
    if (node?.blocks) commit({ type: "updateNode", id, patch: { blocks: toggleTask(node.blocks, line) } });
    // A pointer press hands the keyboard back to the board. A keyboard press stays on the box.
    if (pointer) canvas.current?.focus({ preventScroll: true });
  }

  function label(item: BoardNode | BoardEdge) {
    if (editing !== item.id) {
      const runs = fontPreview?.id === item.id && (formatTarget?.id === item.id)
        ? labelRuns(item).map(run => ({ ...run, fontSize: fontPreview.size }))
        : item.runs;
      if ("blocks" in item && item.blocks) return <BlockLabel label={item.label} runs={runs} blocks={item.blocks}
        onToggle={review ? undefined : (line, pointer) => checkTask(item.id, line, pointer)} />;
      return runs ? <RichLabel runs={runs} /> : item.label;
    }
    return (
      <LabelEditor
        key={item.id}
        value={item}
        defaultSize={labelSize(item)}
        multiline={"type" in item && item.type === "text"}
        grows={"type" in item && item.type !== "section" && !isIcon(shapeAsset(item))}
        onType={text => typeLabel(item, text)}
        onSave={() => void doc.save()}
        boxHeight={typed?.id === item.id ? typed.height : undefined}
        onBelow={distance => setCam(camera => ({ ...camera, y: camera.y - distance }))}
        dock={"type" in item ? undefined : connectorBar.dock}
        onRefuse={() => doc.setError("That edit would make this text box too long. It wasn’t applied.")}
        onFinish={(patch, reason) => {
          if ("type" in item && item.type === "text") {
            // `item` carries the typed height. The edit compares against what the board holds.
            if (!finishText(committed(item), patch, reason === "cancel")) return false;
            setTyped(undefined);
            edit("");
            if (reason !== "blur") canvas.current?.focus({ preventScroll: true });
            return;
          }
          const source = applyLabel("type" in item ? committed(item) : item, patch, reason === "cancel");
          setTyped(undefined);
          edit("");
          if (reason === "extend" && source && source.type !== "section") extend(source, "right");
          else if (reason !== "blur") canvas.current?.focus({ preventScroll: true });
        }}
      />
    );
  }

  function canLeave() {
    doc.flush();
    return (doc.mayLeaveDeleted() && !cloud?.snapshot().unsafe && doc.status !== "Unsaved") ||
      window.confirm("Recovery couldn't be saved in this profile. Leave without saving a JSON copy?");
  }

  async function open(blank = false) {
    // On the desktop a new board stays on this computer, as it always has. The gallery starts new cloud documents.
    if (web && (cloud || (blank && !desktop))) {
      if (!canLeave()) return;
      if (blank && desktop) {
        try { await web.newDraft(); } catch { doc.setError("Couldn’t store a new local draft in this profile."); }
      } else if (blank) {
        try { web.newBoard(); } catch { doc.setError("Couldn’t store recovery data for a new cloud board in this profile."); }
      } else if (await doc.open()) web.local();
      return;
    }
    const next = await doc.open(blank);
    if (next) {
      choose();
      fit(next);
    }
  }

  // Recent boards, as the drafts dialog and the command palette list and open them.
  const listBoards = web?.list ??
    (async (): Promise<BoardChoice[]> => (await doc.drafts()).map(draft => ({ ...draft, kind: "local" })));

  const listDrafts = async () => (await listBoards()).filter(choice => choice.kind === "local");

  function newCloudBoard() {
    if (!canLeave()) return;
    try { web?.newBoard(); } catch { doc.setError("Couldn’t store recovery data for a new cloud board in this profile."); }
  }

  const openDrawing = { board: () => doc.snapshotForExport(), imagesInUse: doc.imagesInUse, markDeleted: doc.markDeleted };

  function setBoardRemoved(choice: RecentBoard, removed: boolean) {
    const store = choice.kind === "cloud" ? cloudAccess().store : boardFiles;
    store.setRecentRemoved(choice.id, removed);
  }

  async function openBoard(choice: BoardChoice) {
    if (choice.kind !== "local" || cloud) {
      if (canLeave()) await web?.open(choice);
    } else if (doc.mayLeaveDeleted()) {
      const next = await doc.openDraft(choice.id);
      if (next) {
        choose();
        fit(next);
      }
    }
  }

  function openElsewhere() {
    const key = web?.elsewhere?.key;
    if (key) openBoard({ kind: "recovery", id: board.id, key, title: board.title })
      .catch(reason => doc.setError(reason instanceof Error ? reason.message : "Couldn’t open this draft."));
  }

  async function keepLocal() {
    try {
      await doc.keepLocal();
      if (cloud) web?.local();
    } catch {
      doc.setError("Couldn’t keep a local draft. Save JSON before leaving.");
    }
  }

  function closeShare() {
    setShare(undefined);
    const target = share?.copyNow ? canvas.current : fileTrigger.current ?? shareButton.current;
    target?.focus({ preventScroll: true });
  }

  function addPath(points: PathPoint[], closed: boolean) {
    const { box, path } = pathShape(points, closed);
    const node = { ...makeNode("path", box), ...box, path, fill: undefined };
    commit(...placementEdits(doc.current, node));
    return node.id;
  }

  function switchTool(next: Tool, focus?: "canvas" | "options") {
    if (tool === "pen" && next === "pen") {
      canvas.current?.focus({ preventScroll: true });
      return;
    }
    const finished = tool === "pen" && penDraft.length > 1 ? addPath(penDraft, false) : undefined;
    choose(next, focus);
    // A lone anchor is not yet a shape. Keep it ready for the next time Pen is chosen.
    if (penDraft.length === 1) setPenDraft(penDraft);
    if (finished && next === "select") select(finished);
  }

  function finishPath(points: PathPoint[], closed: boolean) {
    if (!pathBeingEdited) {
      const id = addPath(points, closed);
      choose();
      select(id);
      return;
    }
    const { box, path } = pathShape(points, closed);
    commit(...resizeEdits(doc.current, pathBeingEdited, box), { type: "updateNode", id: pathBeingEdited.id, patch: { path } });
  }

  function group() {
    const edits = groupEdits(nodes, selection);
    if (!edits.length) return;
    commit(...edits);
    setSelection(new Set(selection));
  }

  function ungroup() {
    // Ungroup acts on the whole group, even while one member is selected alone.
    const scope = groupScope(nodes, selection, drill);
    const edits = ungroupEdits(nodes, scope);
    if (!edits.length) return;
    commit(...edits);
    if (scope !== selection) setSelection(scope);
  }

  function tableAction(id: string, action: TableAction) {
    return runTableAction(doc, board.id, id, action, !!cloud);
  }

  /** Change how a code panel, Sheet or Table shows, in one undo step. Text still being typed is saved first. */
  function present(id: string, change: (node: BoardNode) => Partial<Omit<BoardNode, "id">> | undefined) {
    doc.flush();
    const node = doc.current.nodes.find(item => item.id === id);
    const patch = node && change(node);
    if (patch) commit({ type: "updateNode", id, patch });
  }

  const pinnable = (id: string) => pinHost(doc.current.nodes, id);

  /** The item a press would pin to: the topmost one under the pointer, or the section around it. */
  function pinTarget(at: Point) {
    // Another note covers what is behind it, and takes no pin.
    const id = itemAt(at);
    return id === undefined ? undefined : pinnable(id)?.id;
  }

  function itemAt(at: Point) {
    const inside = ({ x, y, width, height }: Rect) => at.x >= x && at.y >= y && at.x <= x + width && at.y <= y + height;
    const item = [...nodes].reverse().find(node => node.type !== "section" && inside(bounds(node)));
    return item ? item.id : sectionAt(nodes, depths, at, cam.zoom);
  }

  /** What a comment at this place belongs to. A movable label stands for its shape. */
  function commentTarget(at: Point) {
    const node = byId.get(itemAt(at) ?? "");
    return node?.labelFor ? byId.get(node.labelFor) ?? node : node;
  }

  /** The next press on the board chooses where a comment goes. The selection stays, so Enter can use it. */
  function startComment() {
    if (!comments || doc.deleted) return;
    cancelNotesClick();
    endDrag();
    setPicker(undefined);
    setPinning(undefined);
    comments.close();
    if (tool !== "select" && tool !== "hand") choose();
    comments.place({});
    canvas.current?.focus({ preventScroll: true });
  }

  function commentAt(at: Point, target = commentTarget(at)) {
    if (!comments || doc.deleted) return;
    fromPin.current = undefined;
    comments.compose(anchorTo(at, target));
    showPoint(at);
  }

  function showComment(id: string, keyboard: boolean) {
    const thread = comments?.store.snapshot().conversations.find(item => item.id === id);
    if (!comments || !thread) return;
    fromPin.current = keyboard ? id : undefined;
    comments.show(id);
    showPoint(comments.where(id, thread, byId).point);
  }

  function leaveComment() {
    // Closes first, because a resolved thread's pin goes away with its card. The next key must already reach the board.
    flushSync(() => comments?.close());
    (fromPin.current && pinButton(fromPin.current) || canvas.current)?.focus({ preventScroll: true });
  }

  /** Pans only if the place, or the card that opens beside it, would be out of view. */
  function showPoint({ x, y }: Point) {
    const across = canvasWidth(), narrow = across < 560;
    const bottom = narrow ? innerHeight * 0.4 : innerHeight - 130;
    setCam(current => {
      const left = current.x + x * current.zoom, top = current.y + y * current.zoom;
      if (left >= 12 && left <= across - 48 && top >= 100 && top <= bottom) return current;
      return { ...current, x: across / 2 - (narrow ? 0 : 150) - x * current.zoom, y: innerHeight * (narrow ? 0.3 : 0.45) - y * current.zoom };
    });
  }

  /** The note keeps its place, group and section. Only what it moves with changes. */
  function pinNote(id: string, to: string | undefined) {
    setPinning(undefined);
    present(id, node => node.type === "note" && node.pinnedTo !== to ? { pinnedTo: to } : undefined);
  }

  function togglePin(note: BoardNode) {
    if (note.pinnedTo) pinNote(note.id, undefined);
    else setPinning(pinning ? undefined : { note: note.id });
  }

  function itemName(id: string) {
    const node = byId.get(id);
    if (!node) return "item";
    const kind = node.type === "table" ? tableName(node) : node.type === "code" ? "Code panel" : node.type === "section" ? "Section"
      : node.type === "link" ? node.notion ? "Notion card" : new URL(node.label).host : node.type === "image" ? "Image" : node.type === "path" ? "Drawn path"
      : node.type === "drawing" ? drawings.get(node.drawingId!)?.name ?? "Drawing" : node.symbol ? symbolName(node) : node.type;
    const words = node.type === "link" ? "" : visibleLabel(nodes, node).replace(/\s+/g, " ").trim();
    return words.length > 40 ? words.slice(0, 39) + "…" : words || kind;
  }

  /** Both ends tell apart connectors that have no label of their own. */
  function connectorName({ label, from, to }: BoardEdge) {
    const [start, end] = [from, to].map(at => typeof at === "string" ? itemName(at) : "open end");
    const words = label.replace(/\s+/g, " ").trim();
    return `Connector ${words && words + ", "}from ${start} to ${end}`;
  }

  /** Focuses the first control of the selection's tools. The selection stays as it is. */
  function focusTools() {
    for (const control of document.querySelectorAll<HTMLElement>(`:is(${selectionTools}) :is(button, select, input):enabled`)) {
      if (control.tabIndex < 0 || control.matches("[type=radio]:not(:checked)") || !control.checkVisibility()) continue;
      toolsOrigin.current = document.activeElement;
      control.focus({ preventScroll: true });
      return true;
    }
    return false;
  }

  /** Brings the keyboard back to the selected item, or to where it was among several. */
  function returnToItem() {
    const id = selected && CSS.escape(selected), origin = toolsOrigin.current;
    const item = id ? canvas.current?.querySelector<HTMLElement | SVGElement>(`.shape[data-item="${id}"], [data-item="${id}"] > .hit`)
      : origin && selection.has(origin.closest("[data-item]")?.getAttribute("data-item") ?? "") ? origin as HTMLElement | SVGElement : undefined;
    returning.current = true;
    (item ?? canvas.current)?.focus({ preventScroll: true });
    returning.current = false;
  }

  /** Pans to an item the keyboard reached outside the view. The browser cannot scroll the canvas to it. */
  function showFocused(el: Element) {
    const covered = notesTop();
    const room = { left: 12, top: 64, right: canvasWidth() - 12, bottom: covered === undefined ? innerHeight - 104 : covered - 12 };
    const across = room.right - room.left, down = room.bottom - room.top;
    let { left, top, right, bottom } = el.getBoundingClientRect();
    if (el instanceof SVGPathElement && (right - left > across || bottom - top > down)) {
      // The box around a long connector can be in view while its line is not.
      const middle = el.getPointAtLength(el.getTotalLength() / 2);
      left = right = cam.x + middle.x * cam.zoom;
      top = bottom = cam.y + middle.y * cam.zoom;
    }
    const pad = 28;
    const shift = (start: number, end: number, min: number, max: number) => {
      const half = (max - min) / 2;
      // An item larger than the view fills at least half of it.
      if (end - start > max - min - pad * 2) return Math.max(0, start - max + half) + Math.min(0, end - min - half);
      return start < min ? start - min - pad : end > max ? end - max + pad : 0;
    };
    const dx = shift(left, right, room.left, room.right), dy = shift(top, bottom, room.top, room.bottom);
    if (dx || dy) setCam(c => ({ ...c, x: c.x - dx, y: c.y - dy }));
  }

  /** Text on most shapes, points on a path. A shape with a movable label edits that text box. */
  function openItem(id: string) {
    const current = doc.current.nodes;
    const node = current.find(node => node.id === id);
    // There is nothing to type in until a collapsed panel is open again.
    if (node?.collapsed !== undefined) present(id, collapsePatch);
    if (node?.type === "note") return openNotes(id, true);
    if (node?.type === "path") return reshape(id);
    if (node?.type === "drawing") return;
    const companion = companionOf(current, id);
    if (companion) edit(companion.id);
    else if (node && labelMode === "movable" && !node.label && canHostLabel(node)) {
      // The text box stays off the board and out of history until it has words.
      const draft = draftLabel(node, textHeight);
      setTextDraft(draft);
      edit(draft.id);
    } else edit(id);
  }

  function makeLabelMovable(host: BoardNode) {
    const edits = movableEdits(doc.current, host, textHeight);
    if (edits.length && commit(...edits) && !drilled) select(host.id);
  }

  function fixLabel(label: BoardNode) {
    const edits = fixEdits(doc.current, label);
    const host = hostOf(doc.current.nodes, label);
    if (!host || !edits.length) return;
    // A fixed label grows its shape when the text no longer fits, as typing it there would.
    const space = spaceForLabel({ ...host, label: label.label, marks: label.marks, typeface: label.typeface,
      fontSize: label.fontSize, runs: label.runs });
    if (!commit(...edits, ...("width" in space ? resizeEdits(doc.current, host, space as Rect) : []))) return;
    // Stay on the shape, still inside a larger group if that is where this happened.
    const kept = doc.current.nodes.find(node => node.id === host.id)!;
    if (drilled && kept.groupId) drillTo(kept);
    else select(host.id);
  }

  function recenterLabel(host: BoardNode, label: BoardNode) {
    const edits = recenterEdits(host, label, textHeight);
    if (edits.length) commit(...edits);
  }

  /** Selects the label alone, to drag, nudge or resize it apart from its shape. */
  function moveLabel(label: BoardNode) {
    drillTo(label);
    canvas.current?.focus({ preventScroll: true });
  }

  /** What can be done with the focused shape's label, for the context menu, the toolbar and the palette. */
  function labelActions() {
    if (labelNode && labelHost) {
      const blocker = fixBlocker(labelNode);
      const off = labelIsOff(labelHost, labelNode, textHeight);
      return [
        ...(active?.labelFor ? [] : [{ label: "Move label", icon: TextSelect, run: () => moveLabel(labelNode) }]),
        { label: "Re-center label", icon: LocateFixed, disabled: !off,
          title: off ? undefined : "The label is already centered", run: () => recenterLabel(labelHost, labelNode) },
        { label: "Fix label", icon: Anchor, disabled: !!blocker, title: blocker, run: () => fixLabel(labelNode) },
      ];
    }
    if (!active || !canHostLabel(active) || !textFits(active.label)) return [];
    return [{ label: "Make label movable", icon: Move, run: () => makeLabelMovable(active) }];
  }

  function remove() {
    // Remove selected connectors before deleting nodes and their incident connectors.
    // A shape takes its label with it, so a label selected with its shape needs no delete of its own.
    const lines = carriedLines(board, selection);
    const items = [...board.edges, ...board.nodes].filter(item => (selection.has(item.id) || lines.has(item.id)) &&
      !("labelFor" in item && item.labelFor && selection.has(item.labelFor)));
    if (items.length) commit(...items.map(({ id }) => ({ type: "delete" as const, id })));
    choose();
  }

  function deleteSectionWithContent() {
    if (active?.type !== "section") return;
    commit({ type: "delete", id: active.id, withContents: true });
    choose();
  }

  function pickShape(id: string) {
    if (library === "connect" && picker) {
      extend(picker.source, picker.side, picker.end, id, picker.route, { fromAt: picker.at, fromPin: picker.pin });
      return;
    }
    canvas.current?.focus({ preventScroll: true });
    if (library === "place") {
      if (libraryOrigin) placeShape(id, libraryOrigin, undefined, true);
      else arm(id);
      return;
    }
    setLibrary(undefined);
    const node = board.nodes.find(item => item.id === selected);
    if (!node || shapeId(node) === id) return;
    const { kind, box } = replacement(node, id);
    const appearance = node.appearance && Object.fromEntries(Object.entries(node.appearance)
      .filter(([key]) => canStyle(kind, key as AppearanceKey)));
    const size = { ...box, ...spaceForLabel({ ...node, ...box, ...kind }) };
    const resize = resizeEdits(board, node, size);
    const parentId = resize[0].type === "updateNode" ? resize[0].patch.parentId : node.parentId;
    commit(...resize, { type: "updateNode", id: node.id, patch: { ...kind, appearance } },
      ...followEdits(board.nodes, node, { ...node, ...kind, ...size, parentId }, textHeight));
  }

  // Open on the far side of the shape or arrow end it applies to.
  const anchored = library === "replace" ? active : library === "connect" ? picker?.end : undefined;

  function closeLibrary() {
    if (library === "place") return choose();
    setLibrary(undefined);
    canvas.current?.focus({ preventScroll: true });
  }

  function align(to: Align) {
    const edits = alignEdits(doc.current, selection, to);
    if (edits.length) commit(...edits);
  }

  function reorder(order: typeof layerCommands[number]["order"]) {
    const ids = layerOrder(doc.current.nodes, selection, order);
    if (ids) commit({ type: "reorderNodes", ids });
  }

  function history(redo = false) {
    const held = drilled;
    choose();
    doc.history(redo);
    const current = doc.current;
    const kept = new Set([...current.nodes, ...current.edges].filter(item => selection.has(item.id)).map(item => item.id));
    // Undoing a member's move or resize keeps it selected alone, still inside its group.
    if (held && kept.size === 1 && kept.has(held.member)) {
      selectOnly(kept);
      setDrill(held);
    } else setSelection(kept);
  }

  // Undo and redo work while Appearance or a connector panel is open and leave the selection where it is.
  function appearanceHistory(redo: boolean) {
    doc.history(redo);
    const current = doc.current;
    const ids = new Set([...current.nodes, ...current.edges].map(item => item.id));
    setSelection(new Set([...selection].filter(id => ids.has(id))));
  }

  // Undo from inside a table keeps the keyboard there, unless the table itself is what went away.
  function tableHistory(redo: boolean) {
    doc.history(redo);
    const current = doc.current;
    const ids = new Set([...current.nodes, ...current.edges].map(item => item.id));
    setSelection(new Set([...selection].filter(id => ids.has(id))));
    if (!ids.has(editing)) {
      edit("");
      canvas.current?.focus({ preventScroll: true });
    }
  }

  function toggleFrame() {
    if (active?.assetId) commit({ type: "updateNode", id: active.id, patch: { framed: active.framed ? undefined : true } });
  }

  // Each free pin keeps its nearest side, so ordinary routes dock there once the pin goes.
  // The other way, a place along a side becomes a pin at the same spot.
  function setRoute(route: BoardEdge["route"]) {
    if (edge) commit({
      type: "updateEdge",
      id: edge.id,
      // Yarn keeps only its color, so line style goes. A route adjustment fits one route and never the next.
      patch: route === "yarn"
        ? { route, color: yarnDefault, lineWidth: undefined, lineStyle: undefined, startMarker: undefined, endMarker: undefined,
          bend: undefined, bendAt: undefined, fromAt: undefined, toAt: undefined, ...pinnedSpots(edge, byId) }
        : { route, color: edge?.route === "yarn" ? undefined : edge?.color, fromPin: undefined, toPin: undefined,
          bend: undefined, bendAt: undefined },
    });
  }
  const otherRoutes = (["straight", "bent", "yarn"] as const).filter(route => route !== edge?.route);

  function showContext(id: string | undefined, at: Point, origin: HTMLElement | SVGElement,
    keyboard = false, createOnly = false) {
    endDrag();
    setPicker(undefined);
    setHelp(undefined);
    setShare(undefined);
    if (id !== undefined && !selection.has(id)) select(id);
    if (libraryOrigin) {
      setLibrary(undefined);
      setLibraryOrigin(undefined);
    }
    setContext({ at, world: local(at, cam), origin, keyboard, createOnly });
  }

  function rememberCreatePoint(event: Pointer | React.MouseEvent) {
    const at = point(event);
    if (canvas.current?.contains(document.elementFromPoint(at.x, at.y))) createPointer.current = at;
  }

  /** The top of the notes panel when it covers the lower part of the canvas. */
  function notesTop() {
    return noted && !besideCanvas() ? canvas.current?.parentElement?.querySelector(".notes")?.getBoundingClientRect().top : undefined;
  }

  function createPoint(el: HTMLDivElement) {
    const at = createPointer.current;
    if (at && el.contains(document.elementFromPoint(at.x, at.y))) return at;
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: (rect.top + (notesTop() ?? rect.bottom)) / 2 };
  }

  function cancelNotesClick() {
    clearTimeout(pendingNotes.current);
    pendingNotes.current = undefined;
  }

  useEffect(() => {
    clipboardCopy.current = undefined;
    return cancelNotesClick;
  }, [board.id]);

  function openNotes(id: string, focus = false) {
    cancelNotesClick();
    doc.flush();
    focusNotes.current = focus;
    if (focus) requestFocus();
    setNotes(id);
    if (!review) select(id);
  }

  function leaveNotes(close = false) {
    cancelNotesClick();
    doc.flush();
    if (close) setNotes("");
    canvas.current?.focus({ preventScroll: true });
  }

  // An open panel follows the selected section once a drag ends. Anything else keeps the
  // current notes in place, so the author can still work on the diagram beside them.
  useEffect(() => {
    if (!noted || drag || editing || pendingNotes.current !== undefined || notes === selected || !hasDocument(active)) return;
    doc.flush();
    setNotes(active!.id);
  }, [selected, drag, editing, noted, active]);

  // Bring the section out from under the panel when it opens, and all of a note that fits beside it.
  useLayoutEffect(() => {
    if (!noted) return;
    const x = cam.x + noted.x * cam.zoom, y = cam.y + noted.y * cam.zoom;
    let dx = 0, dy = 0;
    if (besideCanvas()) {
      const across = canvasWidth(), width = noted.width * cam.zoom;
      if (x < innerWidth) dx = Math.max(0, x - across + 180, noted.type === "note" ? Math.min(x - 24, x + width + 40 - across) : 0);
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

  function startConnection(route: "straight" | "yarn", start: Point, node?: BoardNode, done?: () => void) {
    choose();
    setPos({ x: cam.x + start.x * cam.zoom, y: cam.y + start.y * cam.zoom });
    setDrag({ kind: "connect", start, fixed: endpointAt(node, start, cam.zoom, route), route, quick: true, grip: zero, done });
  }

  function createItems({ world: origin }: NonNullable<typeof context>, node?: BoardNode): (CreateCategory | CreateEntry)[] {
    const shapeEntry = (type: string, name?: string, category?: string): CreateEntry => {
      const draft = draftShape(type, origin);
      const drawing = draft.drawingId && drawings.get(draft.drawingId);
      const asset = libraryAsset(type === "box" && category ? "rectangle" : type);
      const art = drawing ? <DrawingArt drawing={drawing} /> : asset ? <ShapeArt asset={asset} /> : undefined;
      const label = name ?? asset!.name;
      const thumbnail = drawing ? <DrawingArt drawing={drawing} thumbnail /> : art;
      const Icon = type === "section" ? tools.find(tool => tool[0] === type)![1] : type === "code" ? CodeXml : type === "table" ? Sheet : type === "document-table" ? Table2 : type === "floating-note" ? NotebookPen : undefined;
      return {
        id: type, label, action: `Place ${label}`,
        icon: Icon ? <Icon /> : thumbnail,
        ghost: <div className={"create-ghost" + (Icon ? " section-ghost" : "")}
          style={{ left: draft.x, top: draft.y, width: draft.width, height: draft.height }}>
          {art}
        </div>,
        run: () => {
          placeShape(type, origin, undefined, !category && type !== "section" && type !== "code" && type !== "table" && type !== "document-table" && type !== "floating-note");
          if (category) rememberCreated(category, type);
        },
      };
    };
    const lineEntry = (route: "straight" | "yarn", label: string): CreateEntry => {
      const Icon = routeActions[route].icon;
      return {
        id: route, label, action: `Start ${label}`, icon: <Icon />,
        ghost: <svg className="wires" width="1" height="1">
          <circle className="snap" cx={origin.x} cy={origin.y} r={5 / cam.zoom} />
          <path className="line preview" d={`M${origin.x} ${origin.y}l${64 / cam.zoom} ${-32 / cam.zoom}`} />
        </svg>,
        run: () => startConnection(route, origin, node, () => rememberCreated("lines", route)),
      };
    };
    const group = (id: string, label: string, types: string[]) =>
      ({ id, label, entries: types.map(type => shapeEntry(type, undefined, id)) });
    const { recents } = pickerEntries(board);
    return [
      { id: "basic", label: "Basic", mnemonic: "b", entries: [shapeEntry("box", "Rectangle", "basic"), shapeEntry("rounded-rectangle", undefined, "basic")] },
      { ...group("shapes", "Shapes", ["diamond", "ellipse", "triangle"]), mnemonic: "s" },
      { id: "lines", label: "Lines", entries: [lineEntry("straight", "Arrow"), lineEntry("yarn", "Yarn")] },
      { id: "text", label: "Text", action: "Place Text", icon: <Type />, run: () => placeText(origin) },
      shapeEntry("floating-note", "Floating note"),
      shapeEntry("section", "Section"),
      shapeEntry("code", "Code editor"),
      shapeEntry("table", "Sheet"),
      shapeEntry("document-table", "Table"),
      group("flowchart", "Flowchart", ["document", "predefined-process", "delay"]),
      group("callouts", "Callouts", ["speech-bubble", "note", "annotation"]),
      { id: "recents", label: "Recent shapes", browse: <History />, entries: [
        ...recents.map(item => shapeEntry(item.id, item.name)),
        { id: ":more", label: "More shapes…", mnemonic: "m", action: "More shapes…", icon: <Shapes />, run: () => {
          choose();
          setLibraryOrigin(origin);
          setLibrary("place");
        } },
      ] },
    ];
  }

  function selectAll() {
    const current = doc.current;
    if (review || (!current.nodes.length && !current.edges.length)) return;
    choose();
    selectOnly(new Set([...current.nodes, ...current.edges].map(item => item.id)));
  }

  function copyCanvas(write: (text: string) => void | Promise<void>) {
    if (review || !selection.size) return;
    const failed = () => doc.setError(`Couldn’t copy canvas objects. Try ${clipboardShortcut("C").shortcut} with the canvas focused.`);
    try {
      const copy = captureCanvasCopy(doc.snapshotForExport(), selection);
      if (!copy) return;
      const remember = () => {
        rememberCanvasCopy(copy);
        if (doc.current.id === copy.boardId) clipboardCopy.current = copy;
      };
      const written = write(copy.text);
      if (written) void written.then(remember, failed);
      else remember();
    } catch {
      failed();
    }
  }

  function pasteContent(text: string, file: Blob | undefined, at: Point) {
    if (review) return false;
    if (file) {
      const el = canvas.current;
      void pasteImage(file, local(center(), cam), cam.zoom).then(node => {
        if (!el || canvas.current !== el || doc.current.id !== board.id || editableTarget(document.activeElement)) return;
        setContext(undefined);
        if (commit(...placementEdits(doc.current, node))) {
          choose();
          select(node.id);
        }
      }).catch(reason => {
        if (doc.current.id === board.id) doc.setError("Could not paste image. " + reason.message);
      });
      return true;
    }
    const boardId = doc.current.id;
    const paste = readCanvasCopy(text, boardId, clipboardCopy.current);
    if (paste) {
      if ("error" in paste) {
        doc.setError(paste.error);
        return true;
      }
      const last = lastCanvasPaste.current;
      const repeat = last?.text === text && last.boardId === boardId && Math.hypot(last.at.x - at.x, last.at.y - at.y) < 3;
      const count = repeat ? last.count + 1 : 1;
      const offset = 24 * count;
      const { edits, ids } = canvasPasteEdits(paste.copy, local({ x: at.x + offset, y: at.y + offset }, cam));
      if (commit(...edits)) {
        lastCanvasPaste.current = { text, boardId, at, count };
        choose();
        setSelection(ids);
        if (paste.skipped) doc.setError(`Pasted eligible objects. Skipped: ${paste.skipped}.`);
      }
      return true;
    }
    const url = website(text);
    if (!url) return false;
    if (isNotionHost(url)) {
      const page = notionPageId(url.href);
      if (!page) { doc.setError("Paste an HTTPS Notion page URL."); return true; }
      const node = makeNode("link", local(at, cam), 300, 144);
      add({ ...node, label: "Notion page", notion: { mode: "title" } });
      void linkNotion(notionSource(page), { pending: true, cloud: cloud && board.id }).then(
        ({ ref }) => doc.attachNotionCard(board.id, node.id, ref),
      ).catch(() => {
        if (doc.current.id === board.id) doc.setError("Notion source couldn’t be saved. Use Set source on the card to retry.");
      });
    } else {
      const node = makeNode("link", local(at, cam), 280, linkCardHeight());
      add({ ...node, label: url.href });
    }
    return true;
  }

  async function pasteFromMenu(at: Point) {
    const el = canvas.current;
    if (!el || review) return;
    el.focus({ preventScroll: true });
    const onSameBoard = () => canvas.current === el && doc.current.id === board.id;
    try {
      const clipboard = navigator.clipboard;
      let file: Blob | undefined, text = "";
      if (clipboard.read) {
        const items = await clipboard.read();
        for (const item of items) {
          const type = item.types.find(type => type.startsWith("image/"));
          if (type) { file = await item.getType(type); break; }
        }
        if (!file) {
          const item = items.find(item => item.types.includes("text/plain"));
          if (item) text = await (await item.getType("text/plain")).text();
        }
      } else text = await clipboard.readText();
      if (!onSameBoard() || document.activeElement !== el || captured.current !== undefined) return;
      if (!pasteContent(text, file, at)) doc.setError("No canvas objects, supported image or website URL on the clipboard.");
    } catch {
      if (onSameBoard()) doc.setError(`Clipboard access unavailable. Try ${clipboardShortcut("V").shortcut} with the canvas focused.`);
    }
  }

  /** The actions for what is selected, as the context menu and the command palette offer them. */
  function contextActions(world: Point) {
    const copy = { label: "Copy", icon: Copy, ...clipboardShortcut("C"), run: () => copyCanvas(text => navigator.clipboard.writeText(text)) };
    const starts = (["straight", "yarn"] as const).map(route => ({
      label: route === "straight" ? "Start arrow here" : "Start yarn here",
      icon: routeActions[route].icon,
      run: () => startConnection(route, world, active),
    }));
    const editLabel = { label: active?.type === "text" ? "Edit text" : "Edit label", icon: Pencil,
      shortcut: "Enter", run: () => { if (selected) openItem(selected); } };
    const layers = layerCommands.map(({ order, label, key, step }, index) => ({
      label, icon: layerIcons[order], separate: index === 0 && !multiple,
      shortcut: (step ? mac ? "⌘" : "Ctrl " : "") + key,
      keys: (step ? mac ? "Meta+" : "Control+" : "") + key,
      run: () => reorder(order),
    }));
    const deleteItem = {
      label: "Delete", icon: Trash2, shortcut: "Delete", separate: true,
      run: remove,
    };
    const grouping = [
      ...(groupCandidates(nodes, groupScope(nodes, selection, drill)).length ? [{ label: "Group", icon: Group, shortcut: mac ? "⌘ G" : "Ctrl G", run: group }] : []),
      ...(ungroupEdits(nodes, groupScope(nodes, selection, drill)).length ? [{ label: "Ungroup", icon: Ungroup, shortcut: mac ? "⌘ ⇧ G" : "Ctrl Shift G", run: ungroup }] : []),
    ];
    const sources = drawingSources(doc.current.nodes, selection);
    const saveDrawing = sources.length ? [{ label: "Save as custom drawing…", icon: BookmarkPlus, run: () => nameDrawing(sources) }] : [];
    if (multiple) return { label: "Selection actions", actions: [
      copy,
      ...grouping,
      ...saveDrawing,
      ...(hasLayers ? layers : []),
      { ...deleteItem, separate: hasLayers, label: "Delete selection" },
    ] };
    if (active?.assetId) return { label: "Image actions", actions: [
      copy,
      { label: active.framed ? "Remove frame" : "Add frame", icon: SquareSquare, shortcut: "F", run: toggleFrame },
      ...starts,
      ...layers,
      deleteItem,
    ] };
    if (active?.type === "section") {
      const inside = subtree(board, active.id);
      const count = inside.size - 1 + board.edges.filter(edge => holdsLine(active, inside, edge)).length;
      return { label: "Section actions", create: active, actions: [
        copy,
        { ...editLabel, label: "Rename section" },
        { label: active.notes ? "Edit notes" : "Add notes", icon: NotebookPen, shortcut: "N", run: () => openNotes(active.id, true) },
        { label: "Fit section", icon: Maximize, shortcut: "Shift 2", run: () => fitSection() },
        ...(!cloud ? [{ label: "Copy section review link", icon: Link2,
          run: () => setShare({ sectionId: active.id, copyNow: true }) }] : []),
        { label: "Copy as PNG", icon: Copy, separate: true, run: () => setExportAction("copy") },
        { label: "Save as PNG", icon: Download, run: () => setExportAction("png") },
        { label: "Save as SVG", icon: Download, run: () => setExportAction("svg") },
        { label: "Export graph JSON", icon: FileJson, run: () => downloadGraph(active.id) },
        ...layers,
        { ...deleteItem, label: "Delete Section Only" },
        { label: "Delete Section + Content", icon: Trash2, shortcut: `${count} ${count === 1 ? "item" : "items"}`,
          run: deleteSectionWithContent },
      ] };
    }
    // Hide or show the controls, and fold or open the panel.
    const panel = !active || (active.type !== "code" && active.type !== "table") ? [] : [
      { label: active.clean ? "Show controls" : "Hide controls", icon: active.clean ? Eye : PanelTopClose, run: () => present(active.id, cleanPatch) },
      ...(canCollapse(active) ? [active.collapsed === undefined
        ? { label: "Collapse to title bar", icon: ChevronsDownUp, run: () => present(active.id, collapsePatch) }
        : { label: "Expand", icon: ChevronsUpDown, run: () => present(active.id, collapsePatch) }] : []),
    ];
    if (active?.type === "code") return { label: "Code actions", actions: [
      copy,
      { label: "Edit code", icon: Pencil, shortcut: "Enter", run: () => edit(active.id) },
      { label: "Copy source", icon: CodeXml, run: () => {
        void navigator.clipboard.writeText(active.source ?? "")
          .catch(() => doc.setError("Couldn’t copy the source. Select it in the panel and copy from the keyboard."));
      } },
      ...panel,
      ...grouping,
      { label: "Connect right", icon: Waypoints, shortcut: mac ? "⌘ Enter" : "Ctrl Enter",
        run: () => extend(active, "right") },
      ...starts,
      ...layers,
      deleteItem,
    ] };
    if (active?.type === "table") return { label: `${tableName(active)} actions`, actions: [
      copy,
      { label: "Edit cells", icon: Pencil, shortcut: "Enter", run: () => edit(active.id) },
      isTableView(active)
        ? { label: "Show as Sheet", icon: Sheet, run: () => present(active.id, node => viewPatch(node, "sheet")) }
        : { label: "Show as Table", icon: Table2, run: () => present(active.id, node => viewPatch(node, "table")) },
      ...panel,
      // Alignment is in the Table's Style menu and the palette, so this menu stays short.
      ...tableCommands.filter(command => !command.view).map(({ label, action, icon, shortcut }) => ({ label, icon, shortcut,
        run: () => tableAction(active.id, action.type === "header" ? { type: "header", on: !active.header } : action) })),
      { label: "Copy as spreadsheet text", icon: Copy, run: () => {
        void navigator.clipboard.writeText(formatTsv(active.cells!))
          .catch(() => doc.setError("Couldn’t copy the table. Select cells in the panel and copy from the keyboard."));
      } },
      ...grouping,
      { label: "Connect right", icon: Waypoints, shortcut: mac ? "⌘ Enter" : "Ctrl Enter",
        run: () => extend(active, "right") },
      ...starts,
      ...layers,
      deleteItem,
    ] };
    if (active?.type === "note") return { label: "Note actions", actions: [
      copy,
      { label: "Edit note", icon: Pencil, shortcut: "Enter", run: () => openNotes(active.id, true) },
      ...noteViews.filter(view => view !== active.view).map((view, index) => ({ label: `Show as ${view}`, icon: noteViewIcons[view], separate: index === 0,
        run: () => present(active.id, node => noteViewPatch(node, view)) })),
      active.pinnedTo ? { label: "Unpin", icon: PinOff, title: `Pinned to ${itemName(active.pinnedTo)}`, run: () => togglePin(active) }
        : { label: "Pin to…", icon: PinIcon, run: () => setPinning({ note: active.id }) },
      { label: "Copy Markdown", icon: CodeXml, run: () => {
        void navigator.clipboard.writeText(doc.snapshotForExport().nodes.find(node => node.id === active.id)?.notes ?? "")
          .catch(() => doc.setError("Couldn’t copy the note. Open its Markdown source and copy from there."));
      } },
      ...(!cloud ? [{ label: "Copy note review link", icon: Link2, run: () => setShare({ sectionId: active.id, copyNow: true }) }] : []),
      ...grouping,
      { label: "Connect right", icon: Waypoints, shortcut: mac ? "⌘ Enter" : "Ctrl Enter",
        run: () => extend(active, "right") },
      ...starts,
      ...layers,
      deleteItem,
    ] };
    if (active?.labelFor) return { label: "Shape label actions", actions: [
      copy,
      editLabel,
      ...labelActions(),
      ...grouping,
      ...layers,
      deleteItem,
    ] };
    if (active) return { label: active.type === "link" ? "Link actions" : "Shape actions", actions: [
      copy,
      ...grouping,
      ...(active.type === "link" || active.type === "drawing" ? [] : active.type === "path"
        ? [{ label: "Edit points", icon: Spline, shortcut: "Enter", run: () => reshape(active.id) }, ...saveDrawing]
        : [editLabel, ...labelActions()]),
      { label: "Connect right", icon: Waypoints, shortcut: mac ? "⌘ Enter" : "Ctrl Enter",
        run: () => extend(active, "right") },
      ...starts,
      ...(!shapeId(active) ? [] : [{ label: "Change shape…", icon: Shapes, run: () => setLibrary("replace") }]),
      ...layers,
      deleteItem,
    ] };
    if (edge) return { label: "Connector actions", actions: [
      copy,
      editLabel,
      ...otherRoutes.map(route => ({
        label: "Make " + route, icon: routeActions[route].icon, run: () => setRoute(route),
      })),
      ...(edge.bend !== undefined || edge.bendAt !== undefined
        ? [{ label: "Reset route", icon: Undo2, shortcut: "Shift R", run: resetRoute }] : []),
      deleteItem,
    ] };
  }

  function contextMenu(state: NonNullable<typeof context>) {
    const { at, keyboard, world } = state;
    const menu = state.createOnly ? undefined : contextActions(world);
    const comment = comments && !doc.deleted ? [{ label: "Add comment", icon: MessageCirclePlus, shortcut: "C", run: () => commentAt(world) }] : [];
    const hasItems = !!(nodes.length || paths.length);
    const paste = { label: "Paste", icon: ClipboardPaste, ...clipboardShortcut("V"), run: () => void pasteFromMenu(at) };
    // A section's inside is also open canvas, so its menu keeps Paste.
    const actions = menu ? [...menu.actions.slice(0, 1), ...(menu.create ? [paste] : []), ...comment, ...menu.actions.slice(1)] : [
      ...(!state.createOnly ? [
        { label: "Select All", icon: Scan, ...clipboardShortcut("A"), run: selectAll, disabled: !hasItems },
        paste,
        ...comment,
      ] : []),
      ...(hasItems ? [{ label: "Fit board", icon: Maximize, shortcut: "Shift 1", run: () => fit() }] : []),
    ];
    return <ContextMenu at={at} keyboard={keyboard} label={menu?.label ?? "Canvas actions"} close={closeContext} actions={actions}
      create={(!menu || menu.create) ? { items: createItems(state, menu?.create), preview: setGhost } : undefined} />;
  }

  function fitSelection() {
    if (active?.type === "section") fitSection();
    else if (active) fitBounds(bounds(active));
    else if (groupBounds) fitBounds(groupBounds);
  }

  function openPalette() {
    cancelNotesClick();
    endDrag();
    closeContext();
    setPicker(undefined);
    setHelp(undefined);
    setPalette(true);
    // Listing boards reads them. Only choosing one switches boards.
    setRecent([]);
    if (!review) listBoards().then(setRecent, () => {});
  }

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (!paletteShortcut(event, mac)) return;
      // K and Ctrl/⌘+K stay with text editing, code panels, menus and open dialogs.
      const target = event.target;
      if (target instanceof Element && target.closest(".code-panel, .table-panel")) return;
      if (target instanceof HTMLElement && target.isContentEditable) return;
      if (target instanceof Element && target.closest("input, textarea, select, [role=textbox], [role=menu], [popover]")) return;
      if (document.querySelector("dialog[open], .context-menu, .appearance-menu, :popover-open")) return;
      event.preventDefault();
      if (!event.repeat) openPalette();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  function commandList(): Entry[] {
    const list: Entry[] = [];
    // Labels carry the whole category path. Headings use its first part.
    const add = (path: string, name: string, run: () => void, extra: Partial<Entry> = {}) => list.push({ name, run, ...extra,
      id: `${path}:${extra.id ?? name}`, label: `${path} / ${name}`, group: path.split(" / ")[0] });
    const click = (selector: string) => () => document.querySelector<HTMLButtonElement>(selector)?.click();
    const current = () => canvas.current?.focus({ preventScroll: true });
    const documents = nodes.filter(hasDocument);
    const notesTarget = active?.type === "section" ? active : noted?.type === "section" ? noted : undefined;

    if (!review) {
      const menu = contextActions(local(center(), cam));
      for (const action of menu?.actions ?? []) {
        add(actionCategories[action.label] ?? "Edit", action.label, () => { current(); action.run(); }, {
          keywords: actionAliases[action.label], icon: <action.icon />,
          ...("disabled" in action && action.disabled ? { disabled: true, detail: "title" in action && typeof action.title === "string" ? action.title : undefined } : {}),
          ..."shortcut" in action && (action.label === "Delete Section + Content"
            ? { detail: action.shortcut } : { shortcut: [action.shortcut] }),
        });
      }
      if (active && !active.assetId && active.type !== "section" && !active.labelFor) for (const side of sides) {
        if (side !== "right") add("Connect", `Connect ${side}`, () => extend(active, side), { keywords: "add linked box pin" });
      }
      if (active && !active.assetId && active.type !== "drawing" && active.type !== "code" && active.type !== "table" && active.type !== "note") {
        if (active.type === "link") {
          add("Link", "Open link", click(".shape.selected .link-source button"), { keywords: "visit website url" });
          document.querySelectorAll<HTMLButtonElement>(".link-actions button:not([aria-label=Delete])").forEach(button =>
            add("Link", button.textContent!, () => button.click(), { disabled: button.disabled, keywords: "website card" }));
        } else if (active.type !== "text") {
          if (active.path) yarnColors.forEach((color, i) => add("Color / Line", lineNames[i],
            () => applyNodeColor(color, "stroke"), { keywords: "stroke" }));
          if (!active.path || active.path.closed) {
            fillColors.forEach((fill, i) => add("Color / Fill", fillNames[i],
              () => applyNodeColor(active.type === "section" && fill === "#ffffff" ? undefined : fill, "fill"),
              { keywords: "color background" }));
          }
          if (!active.path) add("Color / Fill", "Custom…", click(".colors .custom-fill > button"), { keywords: "color picker hex" });
        }
      }
      if (active?.type === "note") for (const { id } of nodes) {
        // The keyboard way to pin. A press on the board does the same.
        if (pinnable(id)?.id === id && id !== active.pinnedTo) add("Notes / Pin to", itemName(id), () => pinNote(active.id, id),
          { id, keywords: "attach follow move with item" });
      }
      if (alignable) for (const { align: to, label } of alignCommands) {
        const Icon = alignIcons[to];
        add("Arrange", label, () => align(to), { keywords: "line up selection", icon: <Icon /> });
      }
      if (edge?.route === "yarn") {
        yarnColors.forEach((color, i) => add("Color / Yarn", lineNames[i], () => applyYarnColor(color), { keywords: "thread" }));
        add("Color / Yarn", "Custom…", click(".connector-inspector [aria-label^='Yarn color'][aria-haspopup]"), { keywords: "thread picker hex" });
      }
      if (edge && edge.route !== "yarn") {
        add("Line", "Reset connector route", resetRoute, { disabled: edge.bend === undefined && edge.bendAt === undefined,
          shortcut: ["Shift R"], keywords: "automatic curve bend elbow straighten" });
        for (const style of ["solid", "dashed", "dotted"] as const) {
          add("Line", `Line style: ${style}`, () => applyLine({ lineStyle: style }), { keywords: "stroke dash dot connector" });
        }
        add("Line", "Line color: automatic", () => applyLine({ color: undefined }), { keywords: "stroke connector default" });
        add("Line", "Start arrowhead: toggle", () => applyLine({ startMarker: resolveLine(edge).start === "arrow" ? "none" : "arrow" }),
          { keywords: "marker connector" });
        add("Line", "End arrowhead: toggle", () => applyLine({ endMarker: resolveLine(edge).end === "arrow" ? "none" : "arrow" }),
          { keywords: "marker connector" });
      }
      if (formatTarget) for (const mark of labelMarks) {
        add("Text", mark, () => formatLabel(mark), { keywords: "format label text style" });
      }

      add("File", "New board", () => void open(true), { keywords: "create file blank", icon: <Plus /> });
      add("File", "Open JSON…", () => void open(), { keywords: "file import load", shortcut: [mac ? "⌘ O" : "Ctrl O"], icon: <FolderOpen /> });
      add("File", "Save JSON", () => void doc.save(), { keywords: "file download export copy board", shortcut: [mac ? "⌘ S" : "Ctrl S"], icon: <Download /> });
      if (web) add("File", "My documents…", () => documentList.current?.show(), { keywords: "recent files drafts reopen boards cloud library sign in" });
      if (desktop || !web) add("File", "Local drafts…", () => draftList.current?.show(), { keywords: "recent files drafts reopen boards" });
      if (desktop) add("File", "Cloud account…", () => settings.current?.open("account"), { keywords: "sign in sign out connect desktop settings" });
      if (hosted) add("File", "Open My documents on the web", hosted.open, { keywords: "cloud hosted library browser signed in online", icon: <ExternalLink /> });
      add("File", "About this build", () => settings.current?.open("about"), { keywords: "version revision git sha commit date time updated pushed", icon: <Info /> });
      add("File", "Copy build info", () => {
        void copyBuild().then(ok => { if (!ok) doc.setError("Couldn’t copy. Open Settings → About and select the line."); });
      }, { keywords: "version revision git sha commit date time updated pushed clipboard" });
      for (const choice of recent) {
        if (choice.kind !== "recovery" && choice.removed) continue;
        const id = boardChoiceKey(choice);
        const detail = choice.kind === "cloud" ? "Cloud board" : choice.kind === "recovery" ? "Unsynced recovery draft" : `Local draft ${choice.number}`;
        const title = choice.title || "Untitled";
        const open = choice.kind === "recovery" ? choice.key === web?.key
          : choice.id === board.id && (choice.kind === "cloud") === !!cloud;
        if (!open && !(choice.kind === "local" && choice.revision === null)) {
          add("File / Open recent", title, () => {
            openBoard(choice).catch(reason => doc.setError(reason instanceof Error ? reason.message : "Couldn’t open this draft."));
          }, { id, detail, keywords: "recent file draft reopen board" });
        }
        if (choice.kind !== "recovery") {
          add("File / Remove from Recents", title, () => (web && !(desktop && choice.kind === "local") ? documentList : draftList).current?.show(choice), { id, detail });
        }
      }
      if (doc.deleted) add("File", "Keep deleted drawing as a local draft", () => void keepLocal(), { keywords: "recovery copy" });
      else if (cloud && doc.sync?.message) {
        if (doc.sync.status === "Conflict") add("Cloud", "Open cloud version", () => web?.latest?.());
        else add("Cloud", "Retry cloud save", () => cloud.retry(), { keywords: "sync upload" });
        add("Cloud", doc.sync.unsafe ? "Save JSON recovery copy" : "Keep as local draft",
          () => void (doc.sync?.unsafe ? doc.save() : keepLocal()), { keywords: "recovery offline" });
      }
      add("File", "Rename board", () => titleInput.current?.focus(), { keywords: "title name" });
      add("File", "Share…", () => setShare({ sectionId: active && isLinkTarget(active) ? active.id : undefined }),
        { keywords: "review link publish invite", icon: <Share2 /> });
      add("File", "Settings…", () => settings.current?.open(), { keywords: "preferences options" });
      add("File", "Agent access…", () => settings.current?.open("agents"), { keywords: "ai mcp codex claude connect permission preferences options", icon: <Bot /> });
      add("File", "Snapping settings…", () => settings.current?.open("canvas"), { keywords: "preferences options canvas magnet align yarn" });
      add("File", "Code editor settings…", () => settings.current?.open("code"), { keywords: "preferences options indent tab width spaces" });

      if (comments) {
        add("Comments", "Add comment", startComment, { disabled: doc.deleted, shortcut: ["C"], keywords: "pin discuss reply thread note feedback", icon: <MessageCirclePlus /> });
        add("Comments", "Show comments", click(".comments-button"), { keywords: "inbox threads conversations open resolved unread", icon: <MessageCircle /> });
      }

      add("Edit", "Undo", () => history(), { disabled: !doc.canUndo, shortcut: [mac ? "⌘ Z" : "Ctrl Z"], icon: <Undo2 /> });
      add("Edit", "Redo", () => history(true), { disabled: !doc.canRedo, shortcut: [mac ? "⌘ ⇧ Z" : "Ctrl Shift Z"], icon: <Redo2 /> });

      for (const [value, Icon, name, key] of tools) {
        add("Tool", name, () => switchTool(value), { keywords: toolAliases[value], shortcut: [key], icon: <Icon /> });
      }
      const place = (category: string, id: string, name: string, keywords: string, icon: Entry["icon"]) =>
        add(`Place / ${category}`, name, () => { current(); placeShape(id, local(center(), cam)); },
          { id, keywords: `add new ${keywords}`, icon });
      const [, BoxIcon] = tools[2], [, SectionIcon] = tools[9];
      place("Basic", "box", "Box", "shape rectangle square", <BoxIcon />);
      place("Sections", "section", "Section", "frame area", <SectionIcon />);
      place("Notes", "floating-note", "Floating note", "sticky markdown document comment page text", <NotebookPen />);
      place("Code", "code", "Code editor", "panel snippet source program script", <CodeXml />);
      place("Tables", "table", "Sheet", "table grid spreadsheet rows columns cells data", <Sheet />);
      place("Tables", "document-table", "Table", "document grid rows columns cells fitted", <Table2 />);
      if (active?.type === "table") for (const { label, action, keywords, view } of tableCommands) {
        if (view && active.view !== view) continue;
        add(tableName(active), label, () => tableAction(active.id, action.type === "header" ? { type: "header", on: !active.header } : action),
          { disabled: !!review, keywords });
      }
      if (active && isTableView(active)) {
        for (const look of tableLooks) add("Table", `Table style: ${lookNames[look]}`, () => present(active.id, node => stylePatch(node, { look })),
          { keywords: "look design lines borders stripes" });
        const compact = active.tableStyle?.density === "compact";
        add("Table", `Table spacing: ${compact ? "Roomy" : "Compact"}`, () => present(active.id, node => stylePatch(node, { density: compact ? undefined : "compact" })),
          { keywords: "density padding" });
      }
      add("Place", "Text box", () => placeText(local(createPoint(canvas.current!), cam)), {
        keywords: "new canvas text typing", icon: <Type />,
      });
      for (const group of searchShapes("")) for (const asset of group.assets) {
        // Box has its own row above. A second one repeats its ID, and React then keeps stale rows.
        if (asset.id !== "box") place(group.name, asset.id, asset.name, ["shape symbol", ...asset.aliases, ...asset.aws ?? []].join(" "),
          <ShapeArt asset={asset} className="command-shape" />);
      }

      for (const drawing of pickerEntries(board).drawings) {
        if ("drawing" in drawing) place("Custom Drawings", drawing.id, drawing.name, "shape", <DrawingArt drawing={drawing.drawing} thumbnail />);
      }

      // Unavailable exports stay listed, so it is clear what they need.
      if (active?.type !== "section") for (const name of ["Copy as PNG", "Save as PNG", "Save as SVG", "Export graph JSON"]) {
        add("Export", name, () => {}, { disabled: true, detail: "Select a section", keywords: actionAliases[name] });
      }
    }

    add("Export", "Export section Markdown and PNG (ZIP)", () => {
      if (!notesTarget) return;
      exportNotes.current = true;
      openNotes(notesTarget.id, true);
    }, { disabled: !notesTarget, detail: notesTarget ? undefined : "Open a section’s notes", keywords: "notes md download" });
    for (const node of documents) {
      if (review && !node.notes) continue;
      add("Notes", node.type === "note" ? noteName(node) : node.label || "Section", () => openNotes(node.id, true),
        { id: node.id, keywords: node.type === "note" ? "floating note open read edit" : "section open read edit" });
    }
    if (noted) {
      add("Notes", "Close notes", () => leaveNotes(true), { keywords: "sidebar panel hide" });
      add("Notes", "Toggle Markdown source", click('aside.notes [aria-label="Markdown source"]'), { keywords: "raw code live view" });
      if (document.querySelector(".notes-source-bar")) {
        add("Export", "Copy notes Markdown", click(".notes-source-bar button"), { keywords: "clipboard md" });
      }
    }

    add("View", "Fit board", () => fit(), { shortcut: ["Shift 1"], keywords: "zoom all whole diagram", icon: <Maximize /> });
    if (!review) add("View", "Fit selection", fitSelection, { disabled: !active && !groupBounds, shortcut: ["Shift 2"], keywords: "zoom" });
    if (linked) add("View", `Fit linked ${linked.type}`, fitLinked, { keywords: "zoom return" });
    add("View", "Zoom in", () => zoom(1.25), { icon: <Plus /> });
    add("View", "Zoom out", () => zoom(0.8), { icon: <Minus /> });
    add("View", "Actual size", () => zoom(1 / cam.zoom), { keywords: "reset zoom 100%" });
    for (const { value, label, icon: Icon } of appearanceOptions) {
      add("View / Theme", label, () => chooseAppearance(value), { keywords: "appearance mode color scheme", icon: <Icon /> });
    }
    if (review) {
      add("File", "Refresh shared board", () => location.reload(), { keywords: "reload update" });
      add("File", "Agent access…", () => setReviewAgents(true), { keywords: "ai mcp codex claude connect permission", icon: <Bot /> });
    } else {
      add("View", `Turn yarn physics ${yarn.physics ? "off" : "on"}`, () => setYarnPhysics(!yarn.physics),
        { id: "yarn-physics", keywords: "motion animation settings" });
      add("View", `Turn snap to objects ${snapping.objects ? "off" : "on"}`, () => setSnap("objects", !snapping.objects),
        { id: "snap-objects", keywords: "smart guides align magnet settings" });
      add("View", `Turn snap to grid ${snapping.grid ? "off" : "on"}`, () => setSnap("grid", !snapping.grid),
        { id: "snap-grid", keywords: "dots align magnet settings" });
      add("View", toolPlacement === "dock" ? "Show selection tools near selection" : "Show selection tools above tool dock",
        () => setToolPlacement(toolPlacement === "dock" ? "near" : "dock"), { id: "selection-tools", keywords: "context bar format toolbar row settings" });
      add("View", "Keyboard shortcuts", () => { current(); setHelp(canvas.current!); }, { shortcut: ["?"], keywords: "help keys" });
    }
    return list;
  }
  commandsRef.current = commandList;

  useEffect(() => {
    // WebKit's mouseup default and Chromium's pointer release can paste PRIMARY even
    // after pointerdown was canceled. Keep ownership through release, even if the pan was canceled.
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    window.addEventListener("pointerdown", event => {
      if (event.pointerType === "mouse") middlePan.current = false;
    }, options);
    function cancelMiddleRelease(event: MouseEvent) {
      if (event.button !== 1 || !middlePan.current) return;
      event.preventDefault();
      if (event.type === "auxclick") middlePan.current = false;
    }
    window.addEventListener("pointerup", cancelMiddleRelease, options);
    window.addEventListener("mouseup", cancelMiddleRelease, options);
    window.addEventListener("auxclick", cancelMiddleRelease, options);
    return () => listeners.abort();
  }, []);

  useEffect(() => {
    if (review) return;
    const el = canvas.current!;
    function copy(event: ClipboardEvent) {
      const data = event.clipboardData;
      if (event.defaultPrevented || !data || drag || !canvasShortcuts(event.target)) return;
      copyCanvas(text => {
        data.setData("text/plain", text);
        // Copied text boxes also offer their words as Markdown to anything that asks for it.
        const boxes = doc.current.nodes.filter(node => selection.has(node.id));
        if (boxes.length && boxes.every(node => node.type === "text")) {
          data.setData("text/markdown", boxes.map(toMarkdown).join("\n\n"));
        }
        event.preventDefault();
      });
    }
    function paste(event: ClipboardEvent) {
      const data = event.clipboardData;
      if (event.defaultPrevented || !data || drag || editing || editableTarget(event.target) || canvasOverlayOpen()) return;
      // A copied image may include its source as text. Files take precedence.
      if (data.files.length) {
        const file = Array.from(data.files).find(item => item.type.startsWith("image/"));
        if (file && pasteContent("", file, center())) event.preventDefault();
      } else if (onBoard(event.target) && pasteContent(data.getData("text/plain"), undefined, pointer.current ?? createPoint(el))) {
        event.preventDefault();
      }
    }
    function onBoard(target: EventTarget | null): target is HTMLElement | SVGElement {
      return (target instanceof HTMLElement || target instanceof SVGElement) &&
        (target === el || (el.contains(target) && target.matches(".shape, .hit, .task-box")));
    }
    /** A control on the selected item: a connect button or a bend handle. */
    function onHandle(target: EventTarget | null): target is HTMLElement | SVGElement {
      return target instanceof Element && el.contains(target) && target.matches(".port, .bend");
    }
    function canvasOverlayOpen() {
      return context || share || picker || library || help || palette || exportAction ||
        document.querySelector("dialog[open], :popover-open, .jam [role=dialog]:not([popover], dialog), .jam .appearance-menu");
    }
    function canvasShortcuts(target: EventTarget | null) {
      return onBoard(target) && !editing && !editableTarget(target) && !canvasOverlayOpen();
    }
    function inCreateMenu(target: EventTarget | null) {
      return target instanceof Element && !!target.closest(".context-menu[data-create]");
    }
    function captureKey(e: KeyboardEvent) {
      if (e.key !== " ") {
        spaceTap.current.cancel();
        return;
      }
      if (!context?.createOnly || !inCreateMenu(e.target)) return;
      spaceTap.current.press(e, true, true, true);
      // A late or held second Space must not click the focused Create row.
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopPropagation();
    }
    function down(e: KeyboardEvent) {
      if (e.key === " ") {
        if (!spaceTap.current.press(e, canvasShortcuts(e.target), !drag && captured.current === undefined)) return;
        e.preventDefault();
        if (!e.repeat) setSpace(true);
        return;
      }
      if (e.altKey && e.key === "F10" && !drag && !editing && e.target instanceof Element && el.contains(e.target) && !editableTarget(e.target)) {
        // The same key reaches the text controls from inside a label. Escape comes back.
        if (focusTools()) e.preventDefault();
        return;
      }
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || e.altKey) return;
      const origin = e.target;
      const bar = origin instanceof Element && origin.closest(selectionTools);
      if (bar && e.key === "Escape" && !editing && !bar.querySelector(":popover-open")) {
        e.preventDefault();
        returnToItem();
        return;
      }
      const handle = onHandle(origin);
      if (!handle && !onBoard(origin)) return;
      // Enter presses a focused handle, and Tab leaves it.
      if (handle && (e.key === "Enter" || e.key === "Tab")) return;
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        const rect = canvas.current?.querySelector(".shape.selected, .chosen .hit")?.getBoundingClientRect();
        const at = rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : center();
        showContext(undefined, at, origin, true);
        return;
      }
      if (e.key === "Escape" && pinning) {
        e.preventDefault();
        setPinning(undefined);
        return;
      }
      if (commenting && (e.key === "Escape" || e.key === "Enter")) {
        e.preventDefault();
        if (e.repeat) return;
        if (e.key === "Escape") comments.place(undefined);
        else if (active) commentAt({ x: active.x + active.width, y: active.y }, active.labelFor ? byId.get(active.labelFor) : active);
        else commentAt(local(center(), cam));
        return;
      }
      if (e.key === "Escape" && drag) {
        e.preventDefault();
        didDrag.current = true;
        endDrag();
        return;
      }
      if (e.key === "Escape" && handle) {
        // Back to the item. The next Escape clears the selection as usual.
        e.preventDefault();
        if (!e.repeat) returnToItem();
        return;
      }
      if (e.key === "Escape" && drilled && !editing && !e.repeat) {
        // Back to the whole group. The next Escape clears the selection as usual.
        e.preventDefault();
        setSelection(new Set([drilled.member]));
        return;
      }
      const layer = layerShortcut(e, mac);
      if (layer && hasLayers && !drag) {
        e.preventDefault();
        if (!e.repeat) reorder(layer.order);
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
      if (mod && !e.shiftKey && k === "a" && !drag && canvasShortcuts(origin)) {
        e.preventDefault();
        if (!e.repeat) selectAll();
        return;
      }
      if (k === "?" && (!mod || e.shiftKey)) {
        e.preventDefault();
        if (!e.repeat) setHelp(origin);
        return;
      }
      if (k === "tab" && drilled && !mod && !drag && !editing && !editableTarget(origin)) {
        // Tab and Shift+Tab step between the members of the group being edited.
        const members = doc.current.nodes.filter(node => node.groupId === drilled.group);
        const next = members[(members.findIndex(node => node.id === drilled.member) + (e.shiftKey ? -1 : 1) + members.length) % members.length];
        if (next) {
          e.preventDefault();
          if (isPairHost(doc.current.nodes, next)) select(next.id);
          else drillTo(next);
          return;
        }
      }
      if (k === "enter" && !e.shiftKey && !mod && !drilled && !pair && !drag) {
        // Enter on a whole group drills into the focused member, or the first. Tab then steps between members.
        const group = selectedGroup(doc.current.nodes, selection);
        const members = group ? doc.current.nodes.filter(node => node.groupId === group) : [];
        const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".shape")?.dataset.item;
        const member = members.find(node => node.id === focused) ?? members[0];
        if (member) {
          e.preventDefault();
          if (!e.repeat) drillTo(member);
          return;
        }
      }
      if (k === "enter" && !e.shiftKey) {
        e.preventDefault();
        if (e.repeat || drag || active?.assetId || multiple) return;
        cancelNotesClick();
        if (mod && active && active.type !== "section") extend(labelHost ?? active, "right");
        else if (!mod && active?.type === "link") (el.querySelector<HTMLElement>(".selected .link-source button") ??
          document.querySelector<HTMLElement>(".notion-mode select"))?.focus();
        else if (!mod && selected) openItem(selected);
        else if (!mod && tool === "text") placeText(local(createPoint(el), cam));
        else if (!mod && (tool === "box" || tool === "ellipse" || tool === "diamond" || tool === "section" || tool === "table" || tool === "floating-note"))
          placeShape(tool, local(center(), cam));
        else if (!mod && armed) placeShape(armed, local(center(), cam));
        return;
      }
      if (mod && k === "g") {
        e.preventDefault();
        if (!e.repeat && !drag) e.shiftKey ? ungroup() : group();
        return;
      }
      if (mod) {
        if (e.shiftKey ? k !== "z" : !["s", "o", "z", "y"].includes(k)) return;
        e.preventDefault();
        if (k === "s") void doc.save();
        else if (k === "o") void open();
        else if (handle) {
          // The handle stays focused for the next key, unless undo took it away.
          flushSync(() => history(k === "y" || e.shiftKey));
          if (origin.isConnected) origin.focus({ preventScroll: true });
        } else history(k === "y" || e.shiftKey);
        return;
      }
      if (nudge[e.key] && !drag && (hasLayers || carriedLines(doc.current, selection).size)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const { x, y } = nudge[e.key];
        commit(...moveEdits(doc.current, movingNodes(doc.current, selection), { x: x * step, y: y * step }));
        return;
      }
      if (e.shiftKey) {
        if (e.code === "Digit1" || k === "!") fit();
        if (e.code === "Digit2" || k === "@") {
          fitSelection();
        }
        if (k === "s") {
          e.preventDefault();
          if (!e.repeat) switchTool("section");
        }
        if (k === "n") {
          e.preventDefault();
          if (!e.repeat) switchTool("floating-note");
        }
        if (k === "r" && edge && !mod && !drag) {
          e.preventDefault();
          if (!e.repeat) resetRoute();
        }
        return;
      }
      if (k === "n" && (noted || hasDocument(active))) {
        e.preventDefault();
        if (!e.repeat) openNotes(hasDocument(active) ? active!.id : notes, true);
        return;
      }
      if (k === "c" && comments) {
        e.preventDefault();
        if (!e.repeat && !drag) commenting ? comments.place(undefined) : startComment();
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
      if (k === "delete" || k === "backspace") remove();
      else if (match) switchTool(match[0]);
      else choose();
    }
    function up(e: KeyboardEvent) {
      if (e.key !== " ") return;
      setSpace(false);
      const origin = e.target;
      if (context?.createOnly && inCreateMenu(origin)) {
        if (spaceTap.current.release(e, origin === document.activeElement, true)) openPalette();
        if (!e.isComposing && e.keyCode !== 229) e.preventDefault();
        return;
      }
      if (!spaceTap.current.release(e, canvasShortcuts(origin) && origin === document.activeElement && !drag) || !onBoard(origin)) return;
      e.preventDefault();
      cancelNotesClick();
      showContext(undefined, createPoint(el), origin, true, true);
    }
    const cancelTap = () => spaceTap.current.cancel();
    const pointerMoved = () => spaceTap.current.pointerMoved();
    function focusChanged(e: FocusEvent) {
      // Browsers can send copy and paste to the text highlight instead of to focus, and a board press never
      // moves the highlight. Drop one left in a code block or notes. Text selected inside a focused card stays.
      const highlight = document.getSelection();
      if (onBoard(e.target) && (e.target === el || !e.target.contains(highlight?.anchorNode ?? null))) {
        highlight?.removeAllRanges();
      }
      // Opening the menu hands focus from the board to its first row, without interrupting a double tap.
      if (onBoard(e.relatedTarget) && inCreateMenu(e.target)) return;
      cancelTap();
      if (!onBoard(e.target)) setSpace(false);
    }
    function blur() {
      cancelTap();
      setSpace(false);
      setContext(undefined);
      endDrag();
    }
    window.addEventListener("copy", copy);
    window.addEventListener("paste", paste);
    window.addEventListener("keydown", captureKey, true);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", blur);
    window.addEventListener("pointerdown", cancelTap, true);
    window.addEventListener("pointermove", pointerMoved, true);
    window.addEventListener("pointercancel", cancelTap, true);
    window.addEventListener("wheel", cancelTap, true);
    window.addEventListener("focusin", focusChanged);
    document.addEventListener("visibilitychange", cancelTap);
    return () => {
      window.removeEventListener("copy", copy);
      window.removeEventListener("paste", paste);
      window.removeEventListener("keydown", captureKey, true);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", blur);
      window.removeEventListener("pointerdown", cancelTap, true);
      window.removeEventListener("pointermove", pointerMoved, true);
      window.removeEventListener("pointercancel", cancelTap, true);
      window.removeEventListener("wheel", cancelTap, true);
      window.removeEventListener("focusin", focusChanged);
      document.removeEventListener("visibilitychange", cancelTap);
    };
  });

  function endDrag() {
    captured.current = undefined;
    setAim(undefined);
    snapMatches.current = undefined;
    setSnapped(undefined);
    setDrag(undefined);
  }

  /** Holding Control or Command moves and resizes freely. */
  function snapped(scene: SnapScene | ResizeScene | undefined, raw: Point, free: boolean, held?: SnapMatches): Snap {
    if (!scene || free) return { delta: raw, guides: [] };
    const view = { ...local(zero, cam), width: canvasWidth() / cam.zoom, height: innerHeight / cam.zoom };
    return "place" in scene ? snapResize(scene, raw, view, cam.zoom, snapping, held)
      : snapMove(scene, raw, view, cam.zoom, snapping, held);
  }

  function previewSnap(at: Point, free: boolean) {
    if (drag?.kind !== "move" && drag?.kind !== "resize" && drag?.kind !== "scale") return;
    const raw = difference(at, drag.start);
    const next = crossedThreshold(raw, cam.zoom) ? snapped(drag.scene, raw, free, snapMatches.current) : undefined;
    snapMatches.current = next?.matches;
    setSnapped(next);
  }

  // Pressing or releasing the bypass takes effect without moving the pointer.
  useEffect(() => {
    if (!drag || !["move", "resize", "scale", "connect"].includes(drag.kind)) return;
    function modifier(event: KeyboardEvent) {
      if (event.key !== "Control" && event.key !== "Meta") return;
      const free = event.ctrlKey || event.metaKey;
      if (drag?.kind === "connect") setSliding(free);
      else previewSnap(pos, free);
    }
    window.addEventListener("keydown", modifier);
    window.addEventListener("keyup", modifier);
    return () => {
      window.removeEventListener("keydown", modifier);
      window.removeEventListener("keyup", modifier);
    };
  });

  function begin(e: Pointer, item?: BoardNode | BoardEdge,
    handle?: { side: Side } | { corner: Corner } | { edge: BoardEdge; end: EdgeEnd } | { edge: BoardEdge; bend: true }) {
    if ((e.button !== 0 && e.button !== 1) || captured.current !== undefined) return;
    cancelNotesClick();
    // Otherwise the browser focuses the pressed item after pointerdown and its Tab handler collapses the set.
    e.preventDefault();
    e.stopPropagation();
    // Moving or resizing the panel being typed in keeps its caret.
    if (!(item && "width" in item && (item.type === "code" || item.type === "table") && item.id === editing)) canvas.current?.focus({ preventScroll: true });
    const reconnect = handle && "end" in handle ? handle : undefined;
    const bender = handle && "bend" in handle ? handle : undefined;
    const quickDrop = connection?.quick && !space && e.button === 0;
    const title = (e.target as Element).closest(".section .caption");
    // Capture on the canvas for controls that can disappear mid-gesture.
    (reconnect || bender || quickDrop || (handle && "corner" in handle) ? canvas.current! : title ?? e.currentTarget).setPointerCapture(e.pointerId);
    captured.current = e.pointerId;
    didDrag.current = false;
    if (quickDrop) {
      setPos(point(e));
      return;
    }
    selectedBefore.current = { ids: selection, drill };
    setPicker(undefined);
    setHelp(undefined);
    setShare(undefined);
    if (tool === "symbol" ? !armed : library) choose();
    const start = local(point(e), cam);
    const free = e.ctrlKey || e.metaKey;
    setPos(start);
    setSliding(free);
    setAim(undefined);
    // Only a section's title takes the pointer. Its border still starts any connector, and its open surface holds a pin.
    if (connecting && !item) item = snapTarget(nodes, "", start, cam.zoom, tool === "yarn");
    // A connector drawn from a movable label starts on its shape.
    if (connecting && item && "labelFor" in item && item.labelFor) item = hostOf(nodes, item);
    if (review || space || tool === "hand" || e.button === 1) {
      if (e.button === 1 && e.pointerType === "mouse") middlePan.current = true;
      setDrag({ kind: "pan", start: point(e), origin: cam });
    } else if (armed) {
      select();
      setDrag({ kind: "create", start, shape: armed });
    } else if (tool === "section" || tool === "box" || tool === "diamond" || tool === "ellipse" || tool === "text" || tool === "table" || tool === "floating-note") {
      select();
      setDrag({ kind: "create", start, shape: tool });
    } else if (bender) {
      select(bender.edge.id);
      setDrag({ kind: "bend", start, edge: bender.edge });
    } else if (reconnect) {
      const { edge, end } = reconnect;
      const fixed = edgeEnd(edge, end === "from" ? "to" : "from", byId);
      const held = endpointPoint(edgeEnd(edge, end, byId));
      select(edge.id);
      setDrag({ kind: "connect", fixed, start, route: edge.route, reconnect,
        grip: difference(held, start) });
    } else if (connecting && !item) {
      // From empty canvas the line starts on a free point, and a drop on empty canvas ends on one.
      select();
      setDrag({ kind: "connect", fixed: { point: start }, start, route: tool, grip: zero });
    } else if (item && "width" in item && (connecting || (handle && "side" in handle))) {
      const route = connecting ? tool : "bent";
      const fixed = handle && "side" in handle ? { node: item, side: handle.side } : endpointAt(item, start, cam.zoom, route, free);
      select(item.id);
      setDrag({ kind: "connect", fixed, start, route, grip: zero });
    } else if (item && "width" in item && handle && "corner" in handle) {
      const { corner } = handle;
      setDrag({ kind: "resize", start, node: item, corner, scene: {
        box: bounds(item), still: leftBehind(board.nodes, movingNodes(board, new Set([item.id]))), corner,
        fit: keepsProportions(item) ? "linked" : "free",
        place: by => bounds({ ...item, ...resizeWithLabel(item, by, corner) }),
      } });
    } else if (!item && handle && "corner" in handle && scaleSet) {
      const ids = scaleSet, box = groupBox(board.nodes, ids);
      const { corner } = handle;
      const members = board.nodes.filter(node => ids.has(node.id));
      if (box) setDrag({ kind: "scale", start, ids, box, corner, scene: {
        box, still: leftBehind(board.nodes, movingNodes(board, ids)), corner,
        fit: linkedScale(members, ids) ? "linked" : "group",
        place: by => {
          const placed = scaleMembers(members, ids, box, by, corner, textHeight, labelRoom);
          return groupBox(members.map(node => ({ ...node, ...placed.get(node.id) })), ids)!;
        },
      } });
    } else if (item) {
      const toggle = tool === "select" && e.shiftKey ? item.id : undefined;
      // Pressing a member of the group being edited switches to it alone. Anything else selects whole groups.
      // The shape of a label pair is never a member of its own: pressing it takes the pair again.
      const sibling = !toggle && drilled && "type" in item && item.groupId === drilled.group &&
        !isPairHost(board.nodes, item) ? item : undefined;
      if (sibling) {
        if (e.detail < 2) switched.current = sibling.id === drilled!.member ? undefined : sibling.id;
        drillTo(sibling);
      }
      const next = sibling ? new Set([sibling.id])
        : withGroups(nodes, toggle ? new Set([...selection, item.id]) : selection.has(item.id) ? selection : new Set([item.id]));
      if (!toggle && !sibling) setSelection(next);
      // A press on a section's title, or on a note that shows no text of its own, opens its document.
      const noteId = !toggle && next.size === 1 && "type" in item &&
        (item.type === "section" || item.type === "note" && item.view !== "document") ? item.id : undefined;
      const ids = movingNodes(board, next);
      setDrag({ kind: "move", start, ids, scene: snapScene(board.nodes, ids), toggle, noteId });
    } else if (tool === "select") setDrag({ kind: "marquee", start, add: e.shiftKey });
    else select();
  }

  function move(e: Pointer) {
    pointer.current = point(e);
    if (cloud) trail.move(local(point(e), cam));
    if (pinning) {
      const over = pinTarget(local(point(e), cam));
      if (over !== pinning.over) setPinning({ ...pinning, over });
      return;
    }
    if (commenting) {
      const over = commentTarget(local(point(e), cam))?.id;
      if (over !== commenting.over) comments.place({ over });
      return;
    }
    if (connection?.quick && (captured.current === undefined || e.pointerId === captured.current)) {
      setPos(point(e));
      setSliding(e.ctrlKey || e.metaKey);
      return;
    }
    if (!drag && connecting && !review && !space) aimAt(local(point(e), cam), e.ctrlKey || e.metaKey);
    if (!drag || e.pointerId !== captured.current) return;
    if (drag.kind === "pan") {
      const d = difference(point(e), drag.start);
      setCam({ ...drag.origin, x: drag.origin.x + d.x, y: drag.origin.y + d.y });
    } else {
      const at = local(point(e), cam);
      setPos(at);
      setSliding(e.ctrlKey || e.metaKey);
      previewSnap(at, e.ctrlKey || e.metaKey);
    }
  }

  function aimAt(at: Point, free: boolean) {
    const node = snapTarget(nodes, undefined, at, cam.zoom, tool === "yarn");
    const next = node && tool !== "yarn" ? { node, ...attach(node, at, cam.zoom, tool as BoardEdge["route"], free) } : undefined;
    if (next?.node !== aim?.node || next?.side !== aim?.side || next?.at !== aim?.at) setAim(next);
  }

  pinchStart.current = () => {
    cancelNotesClick();
    // A connector that follows the pointer between presses was not started by this finger. It waits for the next tap.
    if (connection?.quick) captured.current = undefined;
    else if (captured.current !== undefined && selectedBefore.current) {
      selectOnly(selectedBefore.current.ids);
      setDrill(selectedBefore.current.drill);
    }
  };

  function cancelPointer(e: Pointer) {
    if (e.pointerId === touchTap.current?.id) touchTap.current = undefined;
    if (e.pointerId === captured.current) {
      didDrag.current = true;
      endDrag();
    }
  }

  /** Places something without selecting, dragging or drawing: at once for a mouse, on release for a finger. */
  function placeOnTap(e: Pointer, act: (at: Point) => void) {
    e.preventDefault();
    e.stopPropagation();
    didDrag.current = true;
    if (e.pointerType === "touch") touchTap.current = { id: e.pointerId, act };
    else act(local(point(e), cam));
  }

  function finish(e: Pointer) {
    if (e.pointerId !== captured.current) return;
    const matches = snapMatches.current;
    endDrag();
    if (!drag) return;
    if (drag.kind === "pan") {
      didDrag.current = true;
      return;
    }
    const end = local(point(e), cam);
    const { x, y } = difference(end, drag.start);
    const moved = crossedThreshold({ x, y }, cam.zoom);
    didDrag.current = moved;
    if (drag.kind === "marquee") {
      if (moved) setSelection(marqueeItems(nodes, paths, dragRect(drag.start, end), drag.add ? selection : undefined));
      else select(drag.add ? undefined : sectionAt(nodes, depths, end, cam.zoom));
    }
    if (drag.kind === "create") {
      if (drag.shape === "text") placeText(moved ? { x: Math.min(drag.start.x, end.x), y: drag.start.y } : end,
        moved && Math.abs(x) > 6 ? Math.abs(x) : undefined);
      else if (moved) {
        placeShape(drag.shape, { x: end.x - x / 2, y: end.y - y / 2 }, {
          width: Math.max(64, Math.abs(x)),
          height: Math.max(44, Math.abs(y)),
        });
      } else placeShape(drag.shape, end);
    }
    if (drag.kind === "connect") finishConnection(drag, end, moved, e.ctrlKey || e.metaKey);
    if (drag.kind === "bend" && moved) adjustEdge(drag.edge.id, end);
    if (drag.kind === "move") {
      if (drag.toggle) setSelection(moved ? new Set([...selection, drag.toggle]) : toggleGroup(nodes, selection, drag.toggle));
      if (moved && drag.ids.size) {
        const { delta } = snapped(drag.scene, { x, y }, e.ctrlKey || e.metaKey, matches);
        // A snap can hold an item exactly where it started.
        if (delta.x || delta.y) commit(...moveEdits(doc.current, drag.ids, delta));
      }
      const { noteId } = drag;
      if (!moved && noteId && noteId !== notes) {
        // Opening the sidebar can move or cover the title before the second click lands.
        pendingNotes.current = window.setTimeout(() => openNotes(noteId), 500);
      }
    }
    if (drag.kind === "scale" && moved) {
      const { delta } = snapped(drag.scene, { x, y }, e.ctrlKey || e.metaKey, matches);
      // One batch, so one undo step. Nothing is committed when the box did not change.
      const { placed, ends } = scaleGroup(doc.current, drag.ids, drag.box, delta, drag.corner, textHeight, labelRoom);
      const edits = scaleEdits(doc.current, placed, ends);
      if (edits.length) commit(...edits);
    }
    if (drag.kind === "resize" && moved) {
      const { delta } = snapped(drag.scene, { x, y }, e.ctrlKey || e.metaKey, matches);
      const next = resizeWithLabel(drag.node, delta, drag.corner);
      const current = doc.current;
      const node = current.nodes.find(node => node.id === drag.node.id);
      if (node && (next.width !== node.width || next.height !== node.height || next.x !== node.x || next.y !== node.y)) {
        // A movable label stays in its shape's section however wide it gets.
        if (node.labelFor) commit({ type: "updateNode", id: node.id,
          patch: { x: next.x, y: next.y, width: next.width, height: next.height } });
        else commit(...resizeWithLabelEdits(current, node, next, textHeight));
      }
    }
  }

  function finishConnection({ fixed, route, grip, quick, reconnect, done }: Connection, end: Point, moved: boolean, free: boolean) {
    if (quick) didDrag.current = true;
    else if (!moved) {
      // A click asks for the next shape, so it connects from the middle of the side.
      if (!reconnect && "node" in fixed) extend(fixed.node, fixed.side, undefined, "box", route, { fromPin: fixed.pin });
      return;
    }
    const drop = { x: end.x + grip.x, y: end.y + grip.y };
    const source = "node" in fixed ? fixed.node : undefined;
    const hit = snapTarget(nodes, source?.id, drop, cam.zoom, route === "yarn");
    if (!hit) {
      if (source && snapTarget([source], undefined, drop, cam.zoom, route === "yarn")) return;
      if (reconnect && typeof reconnect.edge[reconnect.end] === "string") return;
      if (!quick && !reconnect && "node" in fixed) {
        setPicker({ source: fixed.node, side: fixed.side, at: fixed.at, pin: fixed.pin, end, route });
        return;
      }
    }
    const placed = endpointAt(hit, drop, cam.zoom, route, free);
    const a = endpointPoint(fixed), b = endpointPoint(placed);
    if (quick && (!source || !hit) && a.x === b.x && a.y === b.y) return;
    const to = "node" in placed ? placed.node.id : placed.point;
    const toSide = "side" in placed ? placed.side : undefined;
    const toPin = "pin" in placed ? placed.pin : undefined;
    const toAt = "at" in placed ? placed.at : undefined;
    if (reconnect) {
      const { edge, end } = reconnect;
      const previous = edgeEnd(edge, end, byId);
      if ("point" in previous && !hit && previous.point.x === b.x && previous.point.y === b.y) return;
      if ("node" in previous && previous.node.id === to && previous.side === toSide && previous.at === toAt &&
          previous.pin?.x === toPin?.x && previous.pin?.y === toPin?.y) return;
      const patch = end === "from"
        ? { from: to, fromSide: toSide, fromAt: toAt, fromPin: toPin } : { to, toSide, toAt, toPin };
      const kept = keptRoute(edge, edgeEnds(edge, byId), { ...edge, ...patch }, end === "from" ? [b, a] : [a, b]);
      commit({ type: "updateEdge", id: edge.id, patch: { ...patch, bend: kept.bend, bendAt: kept.bendAt } });
    } else {
      const from = "node" in fixed ? fixed.node.id : fixed.point;
      const fromSide = "side" in fixed ? fixed.side : undefined;
      const fromPin = "pin" in fixed ? fixed.pin : undefined;
      const fromAt = "at" in fixed ? fixed.at : undefined;
      const existing = source && hit && !fromPin && !toPin && board.edges.find(link =>
        link.from === from && link.fromSide === fromSide && link.to === to && link.toSide === toSide &&
        link.route === route && link.fromAt === fromAt && link.toAt === toAt && !link.fromPin && !link.toPin);
      const edge = existing || { ...newEdge(from, fromSide, to, toSide, route), fromAt, toAt, fromPin, toPin };
      if (!existing) commit({ type: "connect", edge });
      select(edge.id);
      done?.();
    }
    setTool("select");
  }

  const preview = connection
    ? connectorPreview(connection.fixed, endpointAt(target, tip, cam.zoom, connection.route, sliding), connection.route, connection.reconnect?.end,
      connection.reconnect && { edge: connection.reconnect.edge, ends: edgeEnds(connection.reconnect.edge, byId) })
    : picker && connectorPreview({ node: picker.source, side: picker.side, at: picker.at, pin: picker.pin }, { point: picker.end }, picker.route);
  const bending = drag?.kind === "bend" && moved ? drag.edge.id : undefined;
  const paths = board.edges.map(saved => {
    // The color picker previews on the selected line before it commits.
    const link = fillPreview && saved.id === selected && saved.route !== "yarn" ? { ...saved, color: fillPreview }
      : freeEnds?.has(saved.id) ? { ...saved, ...freeEnds.get(saved.id) } : saved;
    const ends = edgeEnds(link, byId);
    const original = edgePath(link, ...ends);
    const moving = preview && connection?.reconnect?.edge === saved ? preview : undefined;
    const adjusted = bending === saved.id ? routeTo(link, pos) : undefined;
    return { link, path: moving?.path ?? (adjusted ? edgePath({ ...link, ...adjusted }, ...ends) : original), original,
      ends: moving?.ends ?? ends, adjusted };
  });
  const bendHandle = edge && !review && edge.route !== "yarn"
    ? (() => {
      const shown = paths.find(item => item.link.id === edge.id);
      return shown && routeHandle({ ...edge, ...shown.adjusted }, ...shown.ends, !!edge.label);
    })() : undefined;
  // Each color and thickness needs its own arrowhead, which a marker cannot take from the line.
  const arrows = new Map<string, ArrowMarker>();
  for (const { link } of paths) {
    if (link.route === "yarn" || !isStyled(link)) continue;
    const look = resolveLine(link);
    for (const ring of [0, 7 / cam.zoom]) {
      const marker = arrowMarker(look.color ?? "var(--wire, #474557)", look.width, ring);
      arrows.set(marker.id, marker);
    }
  }
  const marquee = drag?.kind === "marquee" && moved ? dragRect(drag.start, pos) : undefined;
  const shown = marquee ? marqueeItems(nodes, paths, marquee, drag?.kind === "marquee" && drag.add ? selection : undefined)
    : selection;
  const groupBounds = !marquee && multiple ? selectionBounds(nodes, paths, selection) : undefined;
  const alignable = !review && multiple && alignUnits(board.nodes, selection).length > 1;
  const threads: Thread[] = paths.filter(({ link }) => link.route === "yarn").map(({ link, ends }) => ({
    id: link.id, ends, selected: !marquee && link.id === selected,
    color: fillPreview && link.id === selected ? fillPreview : link.color,
    held: connection?.reconnect?.edge !== link ? undefined : connection.reconnect.end === "from" ? 0 : 1,
  }));
  if (preview && !connection?.reconnect && (connection ?? picker)?.route === "yarn") {
    threads.push({ id: drawing, ends: preview.ends, held: connection && 1, color: yarnDefault });
  }
  const screen = (p: Point) => ({ left: cam.x + p.x * cam.zoom, top: cam.y + p.y * cam.zoom });
  const screenRect = (rect: ReturnType<typeof dragRect>) => ({
    ...screen(rect), width: rect.width * cam.zoom, height: rect.height * cam.zoom,
  });
  // It takes two nodes to scale. Connectors follow their attachments, and free ends scale with the rest.
  let scaleSet: Set<string> | undefined;
  if (multiple && !review && !drilled && tool === "select" && !space && !editing && (!drag || drag.kind === "scale") &&
    !picker && !library) {
    let selectedNodes = 0;
    for (const id of selection) {
      if (byId.has(id) && ++selectedNodes === 2) {
        scaleSet = new Set([...carriedNodes(board, selection), ...carriedLines(board, selection)]);
        break;
      }
    }
  }
  const scaleBounds = scaleSet && groupBox(nodes, scaleSet);
  const outlineBounds = scaleBounds ?? groupBounds;
  const pinnedHost = active?.type === "note" && !drag ? active.pinnedTo : undefined;
  // The icon has one size.
  const resizeBox = active && !review && tool === "select" && !space && !pinning && active.view !== "icon" &&
    (!editing || ((active.type === "code" || active.type === "table") && editing === active.id)) && !pathBeingEdited &&
    !marquee && !carrying && !connection && !picker && !library ? { ...bounds(active), node: active } : undefined;
  // Skip alternate grid lines as the view pulls back. Keep dots aligned to board coordinates.
  const grid = 20 * cam.zoom * Math.pow(2, Math.max(0, Math.ceil(Math.log2(0.6 / cam.zoom))));
  useSelectionTools(() => canvas.current?.parentElement);
  const edgeShown = edge && paths.find(item => item.link.id === edge.id);
  const toScreen = (p: Point) => ({ x: cam.x + p.x * cam.zoom, y: cam.y + p.y * cam.zoom });
  const connectorBar = useConnectorBar(canvas, edge?.id, edgeShown && {
    key: JSON.stringify([edge.id, cam, edgeShown.ends]),
    middle: toScreen(edgeShown.path),
    line: edgeShown.path.points.map(toScreen),
    handles: [...edgeShown.ends, ...(bendHandle ? [bendHandle] : [])].map(toScreen),
    shapes: nodes.filter(node => node.type !== "section").map(node => {
      const { left, top, width, height } = screenRect(node);
      return { left, top, right: left + width, bottom: top + height };
    }),
  }, !!drag);
  const selectionAppearance = appearanceNodes.length > 0 && (
    <div className="selection-appearance" key={JSON.stringify([board.id, ...selection])}>
      <AppearanceTools nodes={appearanceNodes} selectionSize={pair ? 1 : selection.size} recent={recentColors}
        preview={setAppearancePreview} apply={applyAppearance} undo={appearanceHistory} />
    </div>
  );
  const ports = (node: BoardNode) => sides.map(side => (
    <button
      key={side}
      className={"port " + side}
      title={"Connect " + side}
      aria-label={"Connect " + side}
      onPointerDown={e => begin(e, node, { side })}
      onClick={(e) => {
        if (!e.detail) extend(node, side);
      }}
    >
      <Plus width={13} height={13} />
    </button>
  ));
  return (
    <main className="jam" data-layout={compact && !review ? "compact" : "full"} data-notes={noted ? "" : undefined} onPointerDownCapture={event => {
      const target = event.target as Element;
      if (context ? target.closest(".context-menu") : !libraryOrigin || target.closest(".shape-library")) return;
      if (canvas.current?.contains(target)) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (context) closeContext();
      else closeLibrary();
    }}>
      <div
        ref={canvas}
        className="canvas"
        tabIndex={0}
        aria-label="Drawing canvas"
        data-pinning={pinning ? "" : undefined}
        data-commenting={commenting ? "" : undefined}
        data-mode={review || space ? "hand" : connection?.quick ? connection.route : tool}
        style={{
          backgroundPosition: (cam.x - grid / 2) + "px " + (cam.y - grid / 2) + "px",
          backgroundSize: grid + "px " + grid + "px",
        }}
        onFocus={event => {
          const { target } = event;
          if (target !== event.currentTarget && target.matches(":focus-visible") && !editableTarget(target)) showFocused(target);
        }}
        onContextMenu={review ? undefined : event => {
          const target = event.target as Element;
          if (editableTarget(target)) return;
          event.preventDefault();
          rememberCreatePoint(event);
          // A frame's inside takes no pointer events, so find it as a left click does.
          const at = point(event);
          const id = target.closest("[data-item]")?.getAttribute("data-item") ??
            sectionAt(nodes, depths, local(at, cam), cam.zoom) ?? "";
          showContext(id, at, event.currentTarget);
        }}
        onPointerMoveCapture={event => { if (!event.buttons) createPointer.current = point(event); }}
        onPointerUpCapture={event => {
          rememberCreatePoint(event);
          const tap = touchTap.current;
          if (tap?.id !== event.pointerId) return;
          touchTap.current = undefined;
          tap.act(local(point(event), cam));
        }}
        onPointerDownCapture={event => {
          rememberCreatePoint(event);
          if (review || editableTarget(event.target)) return;
          // macOS sends a primary pointer press before a Control-click context menu.
          if (event.button === 2 || (event.button === 0 && event.ctrlKey && mac)) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (commenting && event.button === 0 && !space) {
            placeOnTap(event, at => commentAt(at));
            return;
          }
          if (comments?.active && !(event.target as Element).closest(".comment-pin")) comments.close();
          if (pinning && event.button === 0 && !space) {
            placeOnTap(event, at => {
              const to = pinTarget(at);
              if (to) pinNote(pinning.note, to);
              canvas.current?.focus({ preventScroll: true });
            });
            return;
          }
          if (connection?.quick) begin(event);
        }}
        onPointerDown={(e) => begin(e)}
        onPointerMove={move}
        onPointerLeave={() => { pointer.current = null; trail.leave(); setAim(undefined); }}
        onPointerUp={finish}
        onPointerCancel={cancelPointer}
        onLostPointerCapture={cancelPointer}
        onDoubleClick={(e) => {
          if (!review && (space || e.shiftKey || didDrag.current || tool !== "select")) return;
          // The first click can reveal a bend handle. Its pointer capture sends the second click to the canvas.
          const hit = document.elementFromPoint(e.clientX, e.clientY);
          if (review) {
            const panel = hit?.closest(".shape.code, .shape.table");
            if (panel) {
              codeEntry.current = point(e);
              edit(panel.getAttribute("data-item")!);
            }
            return;
          }
          if (editableTarget(hit)) return;
          const id = hit?.closest(".hit, .edge-label, .bend")?.closest("[data-item]")?.getAttribute("data-item");
          if (id) {
            select(id);
            edit(id);
          } else if (hit === e.currentTarget && e.target === e.currentTarget) {
            placeShape("box", local(point(e), cam));
          }
        }}
      >
        <div
          className="world"
          data-review={review ? "" : undefined}
          style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})`,
            "--note-unit": `${Math.max(1, 1 / cam.zoom)}px` } as CSSProperties}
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
              {[...arrows.values()].map(marker => (
                <marker key={marker.id} id={marker.id} refX={marker.refX} refY={marker.refY} markerWidth={marker.size}
                  markerHeight={marker.size} orient="auto-start-reverse" markerUnits="userSpaceOnUse">
                  <path d={marker.d} transform={marker.transform} stroke={marker.color} fill="none"
                    strokeWidth={marker.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
                </marker>
              ))}
            </defs>
            {paths.map(({ link, path, original }) => {
              const chosen = shown.has(link.id);
              // The yarn layer draws the thread above the shapes. This is its highlight and hit area.
              const yarn = link.route === "yarn" ? link.id : undefined;
              const look = yarn === undefined && isStyled(link) ? resolveLine(link) : undefined;
              const ring = (end: EdgeEnd) => !marquee && link.id === selected && !editing &&
                (!connection || target && connection.reconnect?.end === end);
              const head = (marked: boolean, end: EdgeEnd) => look && marked
                ? `url(#${arrowMarker(look.color ?? "var(--wire, #474557)", look.width, ring(end) ? 7 / cam.zoom : 0).id})` : undefined;
              return (
                <g key={link.id} data-item={link.id} className={chosen ? "chosen" : ""}>
                  {path !== original && <path d={original.d} className="previous-route" />}
                  {look?.color && chosen && <path d={path.d} className="line-halo" style={{ strokeWidth: look.width + 6 }} />}
                  <path d={path.d} className={yarn === undefined ? "line" : "line thread"} data-yarn={yarn}
                    data-color={look?.color ? "" : undefined}
                    style={look && {
                      "--line-color": look.color, strokeWidth: look.width, strokeDasharray: dashArray(look.dash, look.width),
                      strokeLinecap: look.dash === "dotted" ? "round" : undefined,
                    } as CSSProperties}
                    markerStart={head(look?.start === "arrow", "from")}
                    markerEnd={look ? head(look.end === "arrow", "to") : yarn !== undefined ? undefined : ring("to")
                      ? "url(#ring-arrow)" : "url(#arrow)"} />
                  {!review && <path
                    aria-label={connectorName(link)}
                    tabIndex={0}
                    onFocus={() => { if (!returning.current) select(link.id); }}
                    className="hit"
                    data-yarn={yarn}
                    d={path.d}
                    onPointerDown={e => begin(e, link)}
                  />}
                </g>
              );
            })}
            {preview && !connection?.reconnect && (connection ?? picker)?.route !== "yarn" && (
              <>
                <path className="line preview" markerEnd={target ? "url(#ring-arrow)" : "url(#arrow)"} d={preview.path.d} />
                {connection?.quick && <circle className="snap" cx={preview.ends[0].x} cy={preview.ends[0].y} r={4 / cam.zoom} />}
              </>
            )}
          </svg>
          {(textDraft ? [...nodes, grown(textDraft)] : nodes).map((node) => {
            const section = node.type === "section", code = node.type === "code", text = node.type === "text", table = node.type === "table", floating = node.type === "note";
            const draft = node.id === textDraft?.id;
            const customFrame = node.appearance && [node.appearance.frame, node.appearance.frameColor, node.appearance.frameWidth]
              .some(value => value !== undefined);
            const hasNotes = section && !!(node.notes?.trim() || node.notion?.ref);
            const fill = /^#[0-9a-f]{6}$/i.test(node.fill ?? "") ? node.fill : undefined;
            const drawing = node.drawingId ? drawings.get(node.drawingId) : undefined;
            const host = node.labelFor ? byId.get(node.labelFor) : undefined;
            const movable = companionOf(nodes, node.id);
            // A movable label reads as its shape's ink until it is given a background of its own.
            const ink = host && appearanceFor(node).background === "none" ? labelInk(node, host, paper)
              : text || node.appearance ? appearanceInk(node, paper) : readableInk(fill);
            // The words a person sees on a shape, wherever they are stored.
            const words = visibleLabel(nodes, node);
            // Checkboxes are controls of their own, which a button cannot contain.
            const tasks = editing !== node.id && !!node.blocks?.some(block => block.type === "task");
            // Selected with its shape, a label needs no ring of its own.
            const riding = !!node.labelFor && (draft || !drilled && shown.has(node.labelFor));
            const caption = !drawing && (
              <div className="caption"
                style={{ color: section && !fill ? undefined : ink, ...node.symbol && symbolCaption(node, fill, ink),
                  fontSize: editing === node.id ? undefined : node.fontSize, background: section ? fill : undefined }}
                data-typeface={editing === node.id ? undefined : node.typeface}
                data-format={editing === node.id ? undefined : node.marks?.join(" ")}
                title={section && editing !== node.id && node.label || undefined}>
                {label(node) || (section ? "Section" : node.symbol && !shapeAsset(node) && node.symbol)}
              </div>
            );
            return <div
              key={node.id}
              data-item={node.id}
              data-custom-frame={customFrame || undefined}
              data-style-target={canStyle(node, "opacity") || table || undefined}
              role={node.type === "link" || code || table || tasks || floating && (review || node.view === "document") || review && (hasNotes || text) || text && editing === node.id ? "group" : review ? "img" : "button"}
              tabIndex={draft || (review && !code && !table) ? undefined : riding ? -1 : 0}
              aria-pressed={!review && !draft && node.type !== "link" && !code && !table && !tasks && !(floating && node.view === "document") && !(text && editing === node.id) ? selection.has(node.id) : undefined}
              aria-label={node.labelFor ? `Label: ${node.label}` : floating ? `Note: ${noteName(node)}.${node.pinnedTo ? ` Pinned to ${itemName(node.pinnedTo)}.` : ""}${review ? "" : " Enter edits."}` : table ? `${tableName(node)}${node.label ? ": " + node.label : ""}, ${node.cells!.length} by ${node.cells![0].length}. ${node.collapsed !== undefined ? "Collapsed. Enter expands." : "Enter edits."}` : code ? `Code panel: ${node.label || languageNames[node.language!]}. ${node.collapsed !== undefined ? "Collapsed. Enter expands." : "Enter edits."}` : section ? `Section: ${node.label}` : node.type === "link" && !node.notion ? new URL(node.label).host
                : node.symbol ? symbolName(movable ? { ...node, label: words } : node) : node.path ? "Drawn path" : drawing ? drawing.name : words || "Empty " + node.type}
              className={
                "shape " +
                node.type +
                (node.framed ? " framed" : "") +
                (isIcon(shapeAsset(node)) ? " icon" : "") +
                (host ? isIcon(shapeAsset(host)) ? " companion below" : " companion" : "") +
                (!riding && (draft || shown.has(node.id)) ? " selected" : "") +
                (target?.id === node.id ? " target" : "") +
                (pinning || commenting ? (pinning ?? commenting)!.over === node.id ? " pin-aim" : "" : pinnedHost === node.id ? " pin-host" : "") +
                (linked?.id === node.id ? " linked" : "")
              }
              style={{
                transform: `translate(${node.x}px, ${node.y}px)`,
                width: node.width, height: node.height,
                zIndex: node.type === "section" ? depths.get(node.id)! - depths.size : undefined,
                ...node.assetId && { "--image-unit": `${1 / cam.zoom}px`, "--mat": `${frameWidth(node)}px` },
              }}
              onFocus={review ? undefined : (e) => {
                if (e.target !== e.currentTarget || returning.current) return;
                // Tab steps between the members of the group being edited.
                if (drilled && node.groupId === drilled.group && !isPairHost(board.nodes, node)) drillTo(node);
                else select(node.id);
              }}
              onPointerDown={review ? undefined : (e) => begin(e,
                section && (e.target as Element).closest(".outline") ? undefined : node)}
              // Viewers have no canvas editing, but still open a panel to select, copy and find.
              onKeyDown={!review || !(code || table) ? undefined : e => {
                if (e.key !== "Enter" || e.target !== e.currentTarget || node.collapsed !== undefined) return;
                e.preventDefault();
                edit(node.id);
              }}
              onDoubleClick={review ? undefined : (e) => {
                e.stopPropagation();
                if (section && !(e.target as Element).closest(".caption")) return;
                if (e.shiftKey || space || didDrag.current || tool !== "select") return;
                // A member's first double click drills into it. The next one edits, as Enter does.
                if (node.groupId && !isPairHost(board.nodes, node) && !(drilled?.member === node.id && switched.current !== node.id)) {
                  cancelNotesClick();
                  drillTo(node);
                  return;
                }
                if (!node.assetId && node.type !== "link") {
                  cancelNotesClick();
                  if (!node.groupId) select(node.id);
                  if (code) codeEntry.current = point(e);
                  openItem(node.id);
                }
              }}
            >
              {node.assetId ? <>
                <div className="image-frame" />
                <BoardImage asset={node.assetId} reviewId={review?.id} cloudId={cloud ? board.id : undefined}
                  upload={share ? upload : undefined} />
              </> : <>
              {floating ? <NoteCard node={node} selected={selected === node.id} open={noted?.id === node.id} readOnly={!!review}
                onOpen={() => openNotes(node.id, true)} onLeave={() => canvas.current?.focus({ preventScroll: true })} onError={doc.setError} />
              : table ? <TablePanel node={node} boardId={board.id} selected={selected === node.id} active={editing === node.id}
                readOnly={!!review}
                onActivate={() => { if (!review) select(node.id); edit(node.id); }}
                onLeave={focus => {
                  edit(current => current === node.id ? "" : current);
                  if (focus) canvas.current?.focus({ preventScroll: true });
                }}
                onFlush={doc.flush} onDraft={(row, column, text) => doc.writeCell(node.id, row, column, text)} onDiscard={doc.discardCell}
                onAction={action => tableAction(node.id, action)} onHistory={tableHistory}
                onSave={() => void doc.save()} onError={doc.setError}
                onClean={() => present(node.id, cleanPatch)}
                onCollapse={() => present(node.id, collapsePatch)} />
              : code ? <CodePanel node={node} sessionKey={`${board.id}:${node.id}`} source={node.source ?? ""}
                selected={selected === node.id} active={editing === node.id} readOnly={!!review}
                entry={codeEntry} view={`${cam.x} ${cam.y} ${cam.zoom}`} layout={layout}
                onChange={source => doc.writeSource(node.id, source)}
                onLeave={focus => {
                  edit(current => current === node.id ? "" : current);
                  if (focus) canvas.current?.focus({ preventScroll: true });
                }}
                onBlur={doc.flush} onSave={() => void doc.save()} onError={doc.setError}
                onLanguage={language => {
                  preferLanguage(language);
                  commit({ type: "updateNode", id: node.id, patch: { language } });
                }}
                onClean={() => present(node.id, cleanPatch)}
                onCollapse={() => present(node.id, collapsePatch)}
                allowance={() => codeAllowance(doc.current, node.id, !!cloud)}
                onRefuse={() => doc.setError(codeLimitMessage)} />
              : node.type === "link" ? node.notion
                ? <NotionCard node={node} scope={notionScope(node)} wait={notionWaiting(node)} onError={doc.setError} />
                : <LinkCard node={node} onError={doc.setError} /> : <>
              {section ? <>
                <svg className="outline" width="100%" height="100%" viewBox={`0 0 ${node.width} ${node.height}`}
                  fill={fill ?? "var(--ink)"} fillOpacity={0.05 / (1 + depths.get(node.id)! * 0.5)}>
                  <rect width="100%" height="100%" rx="8" />
                </svg>
                <div className="section-title">
                  {caption}
                  {(hasNotes || !review) && (
                    <NoteTab filled={hasNotes} open={noted?.id === node.id}
                      label={node.label} onOpen={() => openNotes(node.id, true)} />
                  )}
                </div>
              </> : <ShapeVisual node={node} drawing={drawing} caption={caption} zoom={cam.zoom}
                reshaping={reshaping === node.id} editing={editing === node.id} paper={paper} />}
              </>}
              {!section && !node.labelFor && !marquee && !carrying && selected === node.id && !picker && !(text && editing === node.id) && ports(node)}
              </>}
            </div>;
          })}
          {active?.type === "section" && !review && tool === "select" && !marquee && !carrying && !picker && !editing && (
            <div className="section-ports" data-item={active.id} style={{
              transform: `translate(${active.x}px, ${active.y}px)`, width: active.width, height: active.height,
            }}>{ports(active)}</div>
          )}
          {!!threads.length && <YarnLayer threads={threads} moves={yarn.moves} zoom={cam.zoom}
            onGrab={review || editing ? undefined : (event, id, end) => {
              const link = board.edges.find(item => item.id === id);
              if (link) begin(event, undefined, { edge: link, end: end ? "to" : "from" });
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
                  onPointerDown={review ? undefined : event => begin(event, e)}
                >
                  {label(e)}
                </div>
              );
            })}
          {edge && edge.route !== "yarn" && !marquee && !editing && !connection && (
            <svg className="wires" data-item={edge.id} width="1" height="1">
              {(["from", "to"] as const).map(end => {
                const p = endpointPoint(edgeEnd(edge, end, byId));
                return (
                  <g key={end} onPointerDown={e => begin(e, undefined, { edge, end })}>
                    <circle cx={p.x} cy={p.y} r={14 / cam.zoom} className="end-hit" />
                    <circle cx={p.x} cy={p.y} r={6 / cam.zoom} className="end" />
                  </g>
                );
              })}
              {bendHandle && (
                <g className="bend" data-kind={bendHandle.kind} data-axis={bendHandle.axis} tabIndex={0} role="button"
                  aria-label={bendHandle.kind === "curve" ? "Bend connector" : "Slide connector segment"}
                  aria-description="Drag or use the arrow keys to adjust. Press Shift R to reset to automatic."
                  onPointerDown={e => begin(e, undefined, { edge, bend: true })}
                  onKeyDown={e => nudgeRoute(e, edge, bendHandle)}>
                  <circle cx={bendHandle.x} cy={bendHandle.y} r={14 / cam.zoom} className="bend-hit" />
                  <circle cx={bendHandle.x} cy={bendHandle.y} r={5 / cam.zoom} className="bend-dot" />
                </g>
              )}
            </svg>
          )}
          {aim && connecting && !drag && !picker && nodes.includes(aim.node) && (
            <svg className="wires side-stops" width="1" height="1">
              <SideStops node={aim.node} zoom={cam.zoom} route={tool as BoardEdge["route"]} />
              <SpotMark {...endpointPoint(aim)} zoom={cam.zoom} held={onStop(aim)} />
            </svg>
          )}
          {target && preview && (
            <svg className="wires side-stops" width="1" height="1">
              <SideStops node={target} zoom={cam.zoom} route={connection!.route} />
              {(connection!.route === "yarn" || onStop(endpointAt(target, tip, cam.zoom, connection!.route, sliding))) &&
                <circle className="snap-halo" cx={preview.moving.x} cy={preview.moving.y} r={12 / cam.zoom} />}
              {connection?.route !== "yarn" && <circle className="snap" cx={preview.moving.x} cy={preview.moving.y} r={6 / cam.zoom} />}
            </svg>
          )}
          {context && ghost?.ghost}
          <PeerCursors store={presence} zoom={cam.zoom} />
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
        {comments && !doc.deleted && <CommentPins comments={comments} nodes={byId} cam={cam} itemName={itemName} show={showComment}
          idle={(tool === "select" || tool === "hand") && !space && !drag && !pinning && !commenting && !pathBeingEdited} />}
        {resizeBox && <div className="resize-handles" data-item={resizeBox.node.id} aria-hidden="true" style={{
          ...screen({ x: resizeBox.x + resizeBox.width / 2, y: resizeBox.y + resizeBox.height / 2 }),
          width: resizeBox.width * cam.zoom, height: resizeBox.height * cam.zoom,
        }}>
          {corners.map(corner => <span key={corner} className={"resize-handle " + corner}
            onPointerDown={event => begin(event, resizeBox.node, { corner })} />)}
        </div>}
        {outlineBounds && <div className="selection-bounds" aria-hidden="true" style={screenRect(outlineBounds)} />}
        {scaleBounds && <div className="resize-handles group-handles" aria-hidden="true" style={{
          ...screen({ x: scaleBounds.x + scaleBounds.width / 2, y: scaleBounds.y + scaleBounds.height / 2 }),
          width: scaleBounds.width * cam.zoom, height: scaleBounds.height * cam.zoom,
        }}>
          {corners.map(corner => <span key={corner} className={"resize-handle " + corner}
            onPointerDown={event => begin(event, undefined, { corner })} />)}
        </div>}
        {drilled && <div className="group-context" aria-hidden="true" style={screenRect(groupBox(nodes, new Set(nodes
          .filter(node => node.groupId === drilled.group).map(node => node.id)))!)} />}
        {!review && (tool === "pen" || pathBeingEdited?.path) && (
          <PenLayer key={pathBeingEdited ? JSON.stringify([pathBeingEdited.id, bounds(pathBeingEdited), pathBeingEdited.path]) : "new"}
            cam={cam} toBoard={event => local(point(event), cam)} panning={space}
            draft={{ points: penDraft, setPoints: setPenDraft }} initial={pathBeingEdited && pathPoints(pathBeingEdited)}
            closed={pathBeingEdited?.path?.closed} leave={() => pathBeingEdited ? reshape("") : choose()} finish={finishPath} />
        )}
        {!!snap?.guides.length && <SnapGuides guides={snap.guides} cam={cam} />}
        {marquee && <div className="marquee" aria-hidden="true" style={screenRect(marquee)} />}
        {cloud && <PeerEdges store={presence} cam={cam} canvas={canvas} />}
      </div>
      <span className="selection-status" role="status">{drilled ? "Editing one item in a group. Escape returns to the group." : multiple ? `${selection.size} items selected` : ""}</span>
      {context && contextMenu(context)}
      {namingDrawing && <DrawingName title="Save custom drawing" initial=""
        close={() => nameDrawing(undefined)} submit={name => {
          try {
            commit({ type: "saveDrawing", drawing: captureDrawing(namingDrawing, name) });
          } catch (reason) {
            doc.setError(String(reason));
          }
          nameDrawing(undefined);
          canvas.current?.focus({ preventScroll: true });
        }} />}
      {exportAction && active?.type === "section" && <SectionExport board={board} section={active}
        action={exportAction} close={() => setExportAction(undefined)} />}
      {review && section && <LinkTarget target={linked} revision={board.revision}
        fitTarget={fitLinked} fitBoard={() => fit()} />}
      {review ? <ReviewBar board={board} appearance={appearance} /> : (
      <header className="surface filebar" data-tauri-drag-region="">
        <span className="brand">
          <AppMark surface={appearance.resolved} />
          <span>Vic Jam</span>
        </span>
        <input
          ref={titleInput}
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
          {(desktop || !web) && <LocalDrafts controls={draftList} compact={compact} web={false} current={{ id: board.id, cloud: !!cloud }}
            list={listDrafts} open={openBoard} setRemoved={setBoardRemoved} hosted={hosted} editor={openDrawing} />}
          {web && <MyDocuments controls={documentList} compact={compact} current={{ id: board.id, cloud: !!cloud, key: web.key }}
            list={listBoards} open={openBoard} setRemoved={setBoardRemoved} hosted={hosted} editor={openDrawing}
            onNew={place => desktop && place === "cloud" ? newCloudBoard() : void open(true)} />}
          {hosted && (
            <Button role={actionRole} variant="ghost" title={hostedHint} aria-label="Open My documents on the web" onClick={hosted.open}>
              <ExternalLink /> <span>{compact ? "Open My documents on the web" : "Web documents"}</span>
            </Button>
          )}
          {compact && <div role="separator" />}
          <Button role={actionRole} variant={compact ? "ghost" : "primary"} title={nodes.some(node => node.assetId) ? "Save JSON (images stay in this profile)" : "Save a portable JSON copy"} aria-label="Save JSON" onClick={doc.save}
            aria-keyshortcuts={compact ? saveKey.keys : undefined}>
            <Download /> <span>{compact ? "Save JSON" : "Save"}</span>{compact && saveKey.hint}
          </Button>
          <Button ref={shareButton} role={actionRole} variant="ghost" aria-label="Share" aria-haspopup="dialog"
            title={cloud ? "Share edit link" : undefined} aria-expanded={!!share}
            onClick={() => setShare({ sectionId: active && isLinkTarget(active) ? active.id : undefined })}>
            <Share2 /> <span>Share</span>
          </Button>
          {compact && <div role="separator" />}
          <BoardSettings controls={settings} compact={compact} board={board} cloud={!!cloud} appearance={appearance}
            onRename={(title) => commit({ type: "title", title })} />
          {compact && (
            <Button role="menuitem" variant="ghost" aria-haspopup="dialog" onClick={() => settings.current?.open("about")}
              title="See the build revision and time, or copy them."
              aria-label={`About this build: ${build ? shortSha(build) ?? "time only" : "unknown"}`}>
              <Info /> <span>About this build</span><span className="menu-build" aria-hidden="true">{shortSha(build) ?? "unknown"}</span>
            </Button>
          )}
        </FileActions>
        {comments && !doc.deleted && <CommentInbox comments={comments} nodes={byId} itemName={itemName} add={startComment} show={showComment} />}
        <PresenceStack store={presence} find={({ x, y }) => setCam(({ zoom }) =>
          ({ zoom, x: canvasWidth() / 2 - x * zoom, y: innerHeight / 2 - y * zoom }))} />
      </header>
      )}
      {review && reviewAgents && <ReviewAgents close={() => { setReviewAgents(false); canvas.current?.focus({ preventScroll: true }); }} />}
      {!review && share && (cloud ? <CloudShare id={board.id} close={closeShare} /> :
        <SharePanel key={board.id} board={board} progress={setUpload}
          section={share.sectionId ? byId.get(share.sectionId) : undefined} copyNow={!!share.copyNow}
          close={closeShare} save={doc.save} />)}
      {doc.deleted ? (
        <section className="surface cloud-warning" aria-label="Drawing deleted" role="alert">
          <strong>This drawing was deleted</strong>
          <p>{doc.sync?.message ?? "It is no longer saved on this device. What’s on screen is read-only and goes away when you leave. Save a JSON copy to keep it."}</p>
          <div className="share-actions">
            <Button variant="primary" onClick={doc.save}>Save JSON copy</Button>
            <Button variant="ghost" onClick={keepLocal}>Keep as local draft</Button>
            <Button variant="ghost" onClick={() => (web ? documentList : draftList).current?.show()}>{web ? "My documents" : "Local drafts"}</Button>
          </div>
        </section>
      ) : disconnected && !doc.sync?.unsafe && doc.sync?.status !== "Conflict" ? (
        <DesktopReconnect keepLocal={() => void keepLocal()} />
      ) : cloud && doc.sync?.message ? (
        <section className="surface cloud-warning" aria-label="Cloud save recovery">
          <p>{doc.sync.message}</p>
          <div className="share-actions">
            {doc.sync.status === "Conflict" ?
              <Button variant="ghost" onClick={web?.latest}>Open cloud version</Button> :
              <Button variant="ghost" onClick={cloud.retry}>Retry</Button>}
            <Button variant="ghost" onClick={doc.sync.unsafe ? doc.save : keepLocal}>
              {doc.sync.unsafe ? "Save JSON" : "Keep as local draft"}
            </Button>
          </div>
        </section>
      ) : cloud && web?.elsewhere?.key && (
        <section className="surface cloud-warning" aria-label="Unsynced edits on this device">
          <p>This device has other edits to this board that aren’t in the cloud. Open them here, or discard them in My documents, under On this device.</p>
          <div className="share-actions">
            <Button variant="ghost" onClick={openElsewhere}>Open unsynced edits</Button>
            <Button variant="ghost" onClick={() => documentList.current?.show()}>My documents</Button>
          </div>
        </section>
      )}

      {noted && (
        <NotesPanel key={JSON.stringify([board.id, noted.id])} board={board} section={noted} readOnly={!!review}
          takeFocus={focusNotes} takeExport={exportNotes} doc={doc} scope={notionScope(noted)} wait={notionWaiting(noted)}
          onSelect={id => openNotes(id)} onLeave={leaveNotes} />
      )}
      {compact && !review ? (
        <span role="status" className="compact-status">{status}</span>
      ) : (
        <StatusBar end={<StatusBarSegment live>{review ? "Revision " + board.revision : status}</StatusBarSegment>}>
          <StatusBarSegment label="Tool">{review ? "Pan" : tools.find((t) => t[0] === tool)?.[2]}</StatusBarSegment>
          <StatusBarSegment label="Shapes" numeric>
            {nodes.filter(node => !node.labelFor).length}
          </StatusBarSegment>
          <StatusBarSegment label="Links" numeric hideBelow={720}>
            {board.edges.length}
          </StatusBarSegment>
        </StatusBar>
      )}
      {doc.sync && <RemoteNote remote={doc.sync.remote} waiting={doc.sync.waiting} />}
      {comments?.active && !doc.deleted && <CommentCard comments={comments} nodes={byId} cam={cam} width={canvasWidth()} itemName={itemName} leave={leaveComment} />}
      {commenting && <span className="text-hint" role="status">Click the board or an item to comment · {active ? "Enter for the selected item · " : ""}Esc to cancel</span>}
      {pinning && <span className="text-hint" role="status">Click the item this note should move with · Esc to cancel</span>}
      {!review && (tool === "text" || editing && (textDraft || nodes.some(node => node.id === editing && node.type === "text"))) && (
        <span className="text-hint" role="status">{tool === "text" ? "Click to type · Enter to place with the keyboard"
          : `${mac ? "⌘" : "Ctrl"}+Enter to finish · Esc to cancel`}</span>
      )}
      {!review && !editing && !nodes.length && !paths.length && !drag && tool === "select" && (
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
      {active && formatTarget && !editing && !drag && !picker && (
        <FormatToolbar
          key={active.id}
          styles={labelRuns(active)}
          defaultSize={labelSize(active)}
          previewSize={size => setFontPreview(size === undefined ? undefined : { id: active.id, size })}
          onFormat={formatLabel}
        />
      )}
      {!review && active && !active.assetId && (!editing || active.type === "table" && editing === active.id) && (!drag || active.type === "link") && !picker && (
        <div className={active.type === "link" ? "surface link-actions" : "surface colors"}
          style={{ display: drag ? "none" : undefined }}>
          {active.type === "link" ? active.notion ? (
            <NotionCardActions key={active.id} node={active} cloud={cloud && board.id} remove={remove} onError={doc.setError}
              apply={notion => commit({ type: "updateNode", id: active.id, patch: { notion } })} />
          ) : (
            <LinkActions key={JSON.stringify([board.id, active.id, active.label])} node={active} remove={remove}
              setPreview={preview => {
                const current = doc.current;
                const node = current.nodes.find(item => item.id === active.id);
                if (current.id !== board.id || node?.type !== "link" || node.label !== active.label) return;
                const extra = Math.max(0, node.height - linkCardHeight(node.preview));
                commit(...resizeEdits(current, node, { width: node.width, height: linkCardHeight(preview) + extra }),
                  { type: "updateNode", id: node.id, patch: { preview } });
              }} />
          ) : active.type === "code" || active.type === "table" ? (
            <ItemTools node={active} boardId={board.id} onDelete={remove} onHistory={doc.history} onAction={action => tableAction(active.id, action)}
              onView={view => present(active.id, node => viewPatch(node, view))}
              onStyle={change => present(active.id, node => stylePatch(node, change))}
              onClean={() => present(active.id, cleanPatch)}
              onReturn={to => (to === "cells" ? canvas.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(active.id)}"] [role=grid]`)
                : canvas.current)?.focus({ preventScroll: true })} />
          ) : active.type === "note" ? (
            <NoteTools node={active} host={active.pinnedTo && itemName(active.pinnedTo)} pinning={pinning?.note === active.id}
              onView={view => present(active.id, node => noteViewPatch(node, view))}
              onOpen={() => openNotes(active.id, true)} onPin={() => togglePin(active)} onDelete={remove} onHistory={doc.history}
              onReturn={() => canvas.current?.focus({ preventScroll: true })} />
          ) : <>
            {active.type !== "drawing" && active.type !== "text" && <>
            {active.path?.closed && <Button variant="ghost" className="paint-target" title="Switch between line and fill color"
              onClick={() => paint(pathPaint === "fill" ? "stroke" : "fill")}>{paintLabel}</Button>}
            <ColorSwatches recent={recentColors} base={paintColors} label={paintLabel}
              value={active.path || fillStyled ? paintValue : paintValue ?? "#ffffff"} apply={applyNodeSwatch} />
            <CustomFill key={`${active.id}:${paintKey}`} label={paintKey === "stroke" ? "Custom line color" : undefined}
              fill={paintValue} preview={setFillPreview} custom={!!paintValue && !paintColors.includes(paintValue.toLowerCase())}
              apply={applyNodeColor} />
            </>}
            {selectionAppearance}
            {active.type === "text" && committedNode && <Button variant="ghost" iconOnly icon={<PaintBucket />}
              pressed={appearanceFor(committedNode).background !== "none"}
              title={appearanceFor(committedNode).background !== "none" ? "Remove shading" : "Shade text box"}
              aria-label="Shade" onClick={event => {
                applyAppearance(shadeChanges(committedNode));
                if (event.detail) canvas.current?.focus({ preventScroll: true });
              }} />}
            {active.type === "text" && <Button variant="ghost" iconOnly icon={<Pencil />} title="Edit text (Enter)"
              aria-label="Edit text" onClick={() => edit(active.id)} />}
            {labelActions().map(({ label, icon: Icon, run, ...state }) => (
              <Button key={label} variant="ghost" iconOnly icon={<Icon />} aria-label={label}
                title={"title" in state && state.title || label} disabled={"disabled" in state && state.disabled}
                onClick={event => {
                  run();
                  if (event.detail) canvas.current?.focus({ preventScroll: true });
                }} />
            ))}
            <span className="change-shape">{active.path ? (
              <Button variant="ghost" title="Edit points (Enter)" aria-label="Edit points"
                onClick={() => { reshape(active.id); canvas.current?.focus({ preventScroll: true }); }}><Spline /></Button>
            ) : shapeId(active) && (
              <Button variant="ghost" title="Change shape" aria-label="Change shape" aria-haspopup="dialog"
                onClick={() => setLibrary(library === "replace" ? undefined : "replace")}><Shapes /></Button>
            )}</span>
            <Button variant="ghost" title="Delete" aria-label="Delete" onClick={remove}>
              <Trash2 />
            </Button>
          </>}
        </div>
      )}
      {(alignable || multiple && selectionAppearance) && !drag && !library && !namingDrawing && (
        <Toolbar label={selectionAppearance ? "Selection actions" : "Align selection"} className="surface align-actions" onClick={event => {
          // Alignment leaves undo and arrow keys on the canvas. Appearance owns its own focus.
          if (event.detail && !(event.target as Element).closest(".selection-appearance")) canvas.current?.focus({ preventScroll: true });
        }}>
          {alignable && alignCommands.map(({ align: to, label }) => {
            const Icon = alignIcons[to];
            return <Fragment key={to}>
              {to === "top" && <ToolbarSeparator />}
              <Button variant="ghost" iconOnly icon={<Icon />} title={label} aria-label={label} onClick={() => align(to)} />
            </Fragment>;
          })}
          {alignable && selectionAppearance && <ToolbarSeparator />}
          {selectionAppearance}
        </Toolbar>
      )}
      {active?.assetId && !drag && !picker && (
        <div className="surface image-actions" onClick={event => {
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
        <ConnectorInspector edge={edge} bar={connectorBar.inspector} side={connectorBar.side} recent={recentColors}
          flip={!!edgeShown && edgeShown.ends[1].x < edgeShown.ends[0].x}
          setRoute={setRoute} resetRoute={resetRoute} applyLine={applyLine} applyYarn={applyYarnColor} preview={setFillPreview}
          editLabel={() => edit(edge.id)} remove={remove} history={appearanceHistory}
          leave={() => canvas.current?.focus({ preventScroll: true })} />
      )}
      {!review && library && !editing && (library !== "replace" || active) && (library !== "connect" || picker) && (
        <ShapeLibrary key={board.id} board={board} mode={library} right={innerWidth - canvasWidth() + 14}
          side={anchored && cam.x + anchored.x * cam.zoom < 340 ? "right" : "left"}
          current={library === "replace" ? shapeId(active!) : armed} fixedOrigin={!!libraryOrigin} pick={pickShape} close={closeLibrary}
          fave={key => commit({ type: "toggleShapeFave", key })}
          rename={(id, name) => commit({ type: "renameDrawing", id, name })} />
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
              onClick={() => extend(picker.source, picker.side, picker.end, kind, picker.route, { fromAt: picker.at, fromPin: picker.pin })}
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
      <Toolbar label="Undo and snapping" className="surface undo">
        <Button
          variant="ghost"
          aria-label="Undo"
          title="Undo"
          aria-keyshortcuts="Control+Z Meta+Z"
          disabled={!doc.canUndo}
          onClick={() => history()}
        >
          <Undo2 />
        </Button>
        <Button
          variant="ghost"
          aria-label="Redo"
          title="Redo"
          aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z"
          disabled={!doc.canRedo}
          onClick={() => history(true)}
        >
          <Redo2 />
        </Button>
        <ToolbarSeparator />
        <ToolbarPopover label="Snapping" side="above" anchor="toolbar" icon={<Magnet />} initialFocus={snapSwitch}>
          <div className="snap-options">
            <SnapSwitches first={snapSwitch} />
            <Button variant="ghost" aria-haspopup="dialog" onClick={event => {
              // Close first, so focus returns to the magnet after Settings.
              event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
              settings.current?.open("canvas");
            }}>Snapping settings…</Button>
          </div>
        </ToolbarPopover>
      </Toolbar>
      <DrawingToolbar compact={compact} tool={tool} choose={switchTool} appearance={appearance.resolved}
        shape={shape} setShape={setShape} recentColors={recentColors} rememberColor={rememberColor}
        fit={() => fit()} resetZoom={() => zoom(1 / cam.zoom)} />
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
        <Button variant="ghost" aria-label="Command palette" title={`Command palette (K or ${mac ? "⌘" : "Ctrl "}K)`}
          aria-haspopup="dialog" aria-keyshortcuts={mac ? "K Meta+K" : "K Control+K"} onClick={openPalette}>
          <Search />
        </Button>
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
      {palette && <CommandMenu build={commandsRef} close={() => setPalette(false)} />}
      {hosted && <HostedFailure failure={hosted.failure} dismiss={hosted.dismiss} />}
      {help && (
        <ShortcutHelp tools={tools.map(([, , name, key]) => [name, key])} close={(restore) => {
          setHelp(undefined);
          if (restore) (help.isConnected ? help : canvas.current)?.focus({ preventScroll: true });
        }} />
      )}
    </main>
  );
}
