"use client";
import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import type { AnnunciatorTone } from "./status";

export interface AnnunciatorProps extends Omit<ComponentPropsWithoutRef<"span">, "children" | "onClick"> {
  label: string;
  tone?: AnnunciatorTone;
  on?: boolean;
  size?: "sm" | "md" | "lg";
  detail?: ReactNode;
  description?: string;
  announce?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}

export function Annunciator({
  label, tone = "nominal", on = false, size = "md", detail, description, announce = false,
  onClick, disabled, className = "", ...props
}: AnnunciatorProps) {
  const wasOn = useRef(on);
  const [announcement, setAnnouncement] = useState("");
  const name = description ?? label;
  useEffect(() => {
    if (!announce || !on) setAnnouncement("");
    else if (!wasOn.current) setAnnouncement(`${name} on`);
    wasOn.current = on;
  }, [announce, name, on]);

  const content = <>
    <span className="iu-annunciator-label iu-label" aria-hidden={description != null ? true : undefined}>{label}</span>
    {description != null && <span className="iu-sr">{description}</span>}
    {detail != null && <span className="iu-annunciator-detail iu-data">{detail}</span>}
    <span className="iu-sr">{on ? ", on" : ", off"}</span>
  </>;
  const cellProps = { ...props, className: `iu-annunciator ${className}`, "data-tone": tone, "data-state": on ? "on" : "off", "data-size": size };
  return <>
    {onClick ? <button type="button" {...cellProps} onClick={onClick} disabled={disabled}>{content}</button>
      : <span {...cellProps}>{content}</span>}
    {announce && (
      <span className="iu-sr iu-annunciator-live" aria-live={tone === "warning" ? "assertive" : "polite"} aria-atomic="true">
        {announcement}
      </span>
    )}
  </>;
}
