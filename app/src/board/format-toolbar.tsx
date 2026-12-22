import { Bold, Italic, Underline, Strikethrough, CaseUpper, Code, Link, Check, Unlink, X } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/instrument/button";
import { Toolbar } from "../components/instrument/toolbar";
import { FontMenu } from "./font-menu";
import { labelMarks, safeLink, type RunStyle } from "./model";
import { commonFont, pressed, type Format, type Toggle } from "./runs";

const icons = { Bold, Italic, Underline, Strikethrough, Uppercase: CaseUpper, Code };
const keys: Partial<Record<Toggle, string>> = {
  Bold: "B", Italic: "I", Underline: "U", Strikethrough: "Shift+X", Code: "E",
};

export function markShortcut(event: KeyboardEvent): Toggle | undefined {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
  const key = (event.shiftKey ? "Shift+" : "") + event.key.toUpperCase();
  return (Object.keys(keys) as Toggle[]).find(name => keys[name] === key);
}

interface LinkControl {
  open: boolean;
  enabled: boolean;
  show: () => void;
  close: () => void;
}

export function FormatToolbar({ styles, defaultSize, onFormat, link }: {
  styles: RunStyle[];
  defaultSize: number;
  onFormat: (format: Format) => void;
  link?: LinkControl;
}) {
  const [invalid, setInvalid] = useState(false);
  const href = styles[0].href;
  const mixed = styles.some(style => style.href !== href);
  const toggles: Toggle[] = link ? [...labelMarks, "Code"] : [...labelMarks];
  return (
    <Toolbar label="Label formatting" className="surface formatting"
      onPointerDown={event => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}>
      {link?.open ? (
        <form className="link-form" onSubmit={event => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("href")).trim();
          if (!safeLink(value)) return setInvalid(true);
          onFormat({ href: value });
        }}>
          <input autoFocus name="href" aria-label="Link address" aria-invalid={invalid}
            defaultValue={mixed ? "" : href} placeholder={mixed ? "Multiple links" : "https://example.com"}
            onFocus={event => event.target.select()} onChange={() => setInvalid(false)} />
          <Button type="submit" variant="ghost" iconOnly icon={<Check />} aria-label="Apply link" title="Apply link" />
          {(mixed || href) && <Button variant="ghost" iconOnly icon={<Unlink />} aria-label="Remove link"
            title="Remove link" onClick={() => onFormat({ href: undefined })} />}
          <Button variant="ghost" iconOnly icon={<X />} aria-label="Cancel link" title="Cancel link" onClick={link.close} />
          {invalid && <span role="alert">Enter an HTTP or HTTPS address without credentials.</span>}
        </form>
      ) : <>
        <FontMenu {...commonFont(styles, defaultSize)} onTypography={onFormat} />
        {toggles.map(name => {
          const Icon = icons[name];
          const key = keys[name];
          return <Button key={name} variant="ghost" iconOnly icon={<Icon />}
            title={key ? `${name} (Ctrl/⌘+${key})` : name} aria-label={name}
            aria-keyshortcuts={key && `Control+${key} Meta+${key}`}
            aria-pressed={pressed(styles, name)} onClick={() => onFormat(name)} />;
        })}
        {link && <Button variant="ghost" iconOnly icon={<Link />} aria-label="Link"
          aria-keyshortcuts="Control+K Meta+K" title={link.enabled ? "Link (Ctrl/⌘+K)" : "Select text to link"}
          aria-pressed={mixed ? "mixed" : !!href} disabled={!link.enabled}
          onClick={() => { setInvalid(false); link.show(); }} />}
      </>}
    </Toolbar>
  );
}
