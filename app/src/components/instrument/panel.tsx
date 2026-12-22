"use client";
import { useId, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { Toolbar } from "./toolbar";

type HeadingLevel = 2 | 3 | 4 | 5 | 6;

export interface PanelHeaderProps {
  title?: ReactNode;
  icon?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  headingLevel?: HeadingLevel;
  headingId?: string;
  designator?: string;
}

export interface PanelProps extends Omit<ComponentPropsWithoutRef<"section">, "title">, Omit<PanelHeaderProps, "headingId"> {
  tools?: ReactNode;
  toolsLabel?: string;
  variant?: "header" | "strip";
  framed?: boolean;
  bodyClassName?: string;
}

export function PanelHeader({ title, icon, actions, meta, designator, headingLevel = 2, headingId }: PanelHeaderProps) {
  const Heading = `h${headingLevel}` as const;
  const designatorId = headingId == null ? undefined : `${headingId}-designator`;
  return (
    <header className="iu-panel-header iu-panel-heading">
      {designator != null ? <span className="iu-panel-designator" id={designatorId}>{designator}</span>
        : icon != null && <span className="iu-panel-icon" aria-hidden="true">{icon}</span>}
      {title != null && <Heading className="iu-panel-title" id={headingId}>{title}</Heading>}
      {meta != null && <span className="iu-panel-meta">{meta}</span>}
      {actions != null && <div className="iu-panel-actions">{actions}</div>}
    </header>
  );
}

export function Panel({
  title, icon, actions, meta, designator, tools, toolsLabel, variant = "header",
  framed = variant === "header", headingLevel = 2, bodyClassName = "", className = "", children, ...props
}: PanelProps) {
  const headingId = useId();
  const Heading = `h${headingLevel}` as const;
  const headerName = title == null ? undefined : variant === "header" && designator != null
    ? `${headingId}-designator ${headingId}` : headingId;
  const hasHeader = [title, designator, icon, meta, actions].some(part => part != null);
  return (
    <section
      className={`iu-panel ${className}`}
      data-variant={variant}
      data-framed={framed}
      aria-labelledby={headerName}
      {...props}
    >
      {variant === "header" ? hasHeader && (
        <PanelHeader title={title} icon={icon} actions={actions} meta={meta} designator={designator} headingLevel={headingLevel} headingId={headingId} />
      ) : <>
        {title != null && <Heading className="iu-sr" id={headingId}>{title}</Heading>}
        {(tools != null || actions != null) && (
          <Toolbar
            className="iu-panel-strip"
            appearance="strip"
            label={toolsLabel ?? (typeof title === "string" ? `${title} tools` : "Panel tools")}
            end={actions}
          >{tools}</Toolbar>
        )}
      </>}
      <div className={`iu-panel-body ${bodyClassName}`}>{children}</div>
    </section>
  );
}
