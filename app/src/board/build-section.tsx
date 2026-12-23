import { Check, Copy } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../components/instrument/button";
import { build, buildCopyLine, localTime, shortSha, type Build } from "../build-info";
import "./build-section.css";

/** Copy the build line. Resolves false when the clipboard is missing or refuses, so the text can be selected instead. */
export async function copyBuild(info: Build | undefined = build) {
  try {
    await navigator.clipboard.writeText(buildCopyLine(info));
    return true;
  } catch {
    return false;
  }
}

/** The About pane in Settings. The line stays visible and selectable, so copy never has to work. */
export function BuildSection({ info = build }: { info?: Build }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const line = buildCopyLine(info);
  const changes = useId();

  async function copy() {
    clearTimeout(timer.current);
    setState(await copyBuild(info) ? "copied" : "failed");
    timer.current = setTimeout(() => setState("idle"), 4000);
  }

  return (
    <div className="build-section">
      {info ? (
        <dl>
          <div><dt>Revision</dt><dd title={info.sha}>{shortSha(info) ?? "Unknown"}</dd></div>
          <div><dt>Built</dt><dd>{info.time
            ? <time dateTime={info.time} title={`${info.time.replace("T", " ").replace("Z", "")} UTC`}>{localTime(info.time)}</time>
            : "Unknown"}</dd></div>
          <div><dt>Channel</dt><dd>{info.channel ?? "Unknown"}</dd></div>
        </dl>
      ) : <p>Build unknown. This copy was built without its source revision, so it can’t say when it was pushed.</p>}
      {info?.dirty && <p>Built with uncommitted changes.</p>}
      <div className="build-copy">
        <code className="build-line" tabIndex={0} aria-label="Build information">{line}</code>
        <Button variant="secondary" icon={state === "copied" ? <Check /> : <Copy />} disabled={!info} onClick={() => void copy()}>
          {state === "copied" ? "Copied" : "Copy"}
        </Button>
      </div>
      <p role="status" className="build-status">
        {state === "copied" ? "Build information copied." : state === "failed" ? "Couldn’t copy. Select the line above and copy it." : ""}
      </p>
      {info?.sha && <>
        <h4 id={changes}>Recent changes</h4>
        {info.commits
          ? <table className="build-changes" aria-labelledby={changes}>
              <thead><tr><th scope="col">Hash</th><th scope="col">Commit message</th></tr></thead>
              <tbody>{info.commits.map(({ hash, subject }) => <tr key={hash}><td>{hash}</td><td>{subject}</td></tr>)}</tbody>
            </table>
          : <p>Commits weren’t recorded in this build.</p>}
      </>}
    </div>
  );
}
