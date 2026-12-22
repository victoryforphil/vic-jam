import { Children, type ComponentPropsWithoutRef, type ReactNode } from "react";

export interface StatusBarProps extends ComponentPropsWithoutRef<"footer"> {
  label?: string;
  end?: ReactNode;
}

export interface StatusBarSegmentProps extends Omit<ComponentPropsWithoutRef<"div">, "children"> {
  label?: string;
  numeric?: boolean;
  live?: boolean;
  hideBelow?: 720;
  children: ReactNode;
}

function padPlainText(children: ReactNode) {
  return Children.map(children, child => typeof child === "string" || typeof child === "number" ? <span>{child}</span> : child);
}

export function StatusBar({ label = "Workspace status", children, end, className = "", ...props }: StatusBarProps) {
  return (
    <footer className={`iu-statusbar ${className}`} aria-label={label} {...props}>
      <div className="iu-statusbar-start">{padPlainText(children)}</div>
      {end != null && <div className="iu-statusbar-end">{padPlainText(end)}</div>}
    </footer>
  );
}

export function StatusBarSegment({ label, numeric = false, live = false, hideBelow, children, className = "", ...props }: StatusBarSegmentProps) {
  return (
    <div
      className={`iu-statusbar-segment ${className}`}
      data-hide-below={hideBelow}
      aria-live={live ? "polite" : undefined}
      aria-atomic={live ? true : undefined}
      {...props}
    >
      {label != null && <span className="iu-statusbar-key">{label}</span>}
      <span className="iu-statusbar-value" data-numeric={numeric}>{children}</span>
    </div>
  );
}
