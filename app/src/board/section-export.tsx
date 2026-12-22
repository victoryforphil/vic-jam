import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Download, X } from "lucide-react";
import { Button } from "../components/instrument/button";
import { SegmentedControl } from "../components/instrument/controls";
import { NumberInput } from "../components/instrument/fields";
import type { Board, BoardNode } from "./model";
import { downloadFile, fileName } from "./files";
import { exportSvg, sectionExportFrame, svgLabel } from "./svg-export";
import { copyPng, fitsPng, rasterizePng, sectionPicture } from "./png-export";
import "./section-export.css";

export type ExportAction = "copy" | "png" | "svg";
const backgrounds = [{ value: "white", label: "White" }, { value: "transparent", label: "Transparent" }];
const scales = [1, 2, 3].map(value => ({ value: String(value), label: `${value}×` }));
const message = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);

export function SectionExport({ board, section, action, close }: {
  board: Board;
  section: BoardNode;
  action: ExportAction;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const vector = action === "svg";
  const [source, setSource] = useState("");
  const [padding, setPadding] = useState("0");
  const [background, setBackground] = useState(vector ? "transparent" : "white");
  const [scale, setScale] = useState("1");
  const [preview, setPreview] = useState<{ url: string; svg: string; width: number; height: number }>();
  const [loaded, setLoaded] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const title = svgLabel(section.label) || "Section";
  const pad = Number(padding);
  const valid = padding.trim() !== "" && Number.isFinite(pad) && pad >= 0 && pad <= 4096;

  useEffect(() => {
    dialog.current?.showModal();
    exportSvg(board, section.id).then(setSource, reason => setError(message(reason)));
  }, [board, section.id]);

  useEffect(() => {
    if (!source || !valid) return;
    try {
      const picture = sectionPicture(source, sectionExportFrame(board, section), pad, background === "transparent");
      const url = URL.createObjectURL(new Blob([picture.svg], { type: "image/svg+xml" }));
      setPreview({ ...picture, url });
      return () => URL.revokeObjectURL(url);
    } catch (reason) {
      setError(message(reason));
    }
  }, [source, board, section, pad, background, valid]);

  const width = Math.ceil((preview?.width ?? 0) * Number(scale));
  const height = Math.ceil((preview?.height ?? 0) * Number(scale));
  const tooLarge = preview && !vector && !fitsPng(width, height);
  const disabled = busy || !valid || !preview || loaded !== preview.url || !!tooLarge;

  async function submit(target: ExportAction) {
    if (disabled || !preview) return;
    setBusy(true);
    setError("");
    try {
      if (target === "copy") await copyPng(rasterizePng(preview.url, width, height));
      else {
        const data = vector ? preview.svg : await rasterizePng(preview.url, width, height);
        if (!await downloadFile(fileName(title, vector ? ".svg" : ".png"), data)) return;
      }
      dialog.current?.close();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <dialog ref={dialog} className="board-settings section-export" aria-labelledby="export-heading"
      onClose={close} onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
          event.preventDefault();
          void submit(action);
        }
      }}>
      <header>
        <h2 id="export-heading">Export {vector ? "SVG" : "PNG"}</h2>
        <Button variant="ghost" iconOnly icon={<X />} aria-label="Close export" onClick={() => dialog.current?.close()} />
      </header>
      <section>
        <div className="export-preview" data-transparent={background === "transparent"}>
          {preview ? <img src={preview.url} alt={`Preview of ${title}`}
            onLoad={() => setLoaded(preview.url)} onError={() => setError("Could not load the section preview.")} />
            : !error && "Rendering…"}
        </div>
        <div className="export-caption"><strong>{title}</strong><output>{preview && valid ? `${width} × ${height} px` : ""}</output></div>
        <div className="export-row"><span>Background</span>
          <SegmentedControl label="Background" choices={backgrounds} value={background} onChange={setBackground} disabled={busy} />
        </div>
        <div className="export-row">
          <NumberInput label="Padding" value={padding} onChange={setPadding} min={0} max={4096} step={1} unit="px" disabled={busy} />
          {!vector && <div className="export-scale"><span>Scale</span>
            <SegmentedControl label="Scale" choices={scales} value={scale} onChange={setScale} disabled={busy} />
          </div>}
        </div>
        {(tooLarge || error) && <p role="alert">{tooLarge ? "Too large for PNG. Reduce scale or padding, or save as SVG." : error}</p>}
        <footer>
          {action === "copy" && <Button variant="ghost" disabled={disabled} onClick={() => submit("png")}>Save as PNG</Button>}
          <Button variant="primary" disabled={disabled} icon={action === "copy" ? <Copy /> : <Download />} onClick={() => submit(action)}>
            {action === "copy" ? "Copy as PNG" : vector ? "Save as SVG" : "Save as PNG"}
          </Button>
        </footer>
      </section>
    </dialog>, document.body,
  );
}
