import type { ComponentPropsWithoutRef, ReactNode } from "react";

export interface EmptyStateProps extends Omit<ComponentPropsWithoutRef<"div">, "title" | "role"> {
  title: string;
  detail?: ReactNode;
  action?: ReactNode;
  state?: "empty" | "loading" | "error";
  icon?: ReactNode | false;
  framed?: boolean;
}

const warningIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" aria-hidden="true">
    <path d="M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 7.5v6M12 16v1" />
  </svg>
);

export function EmptyState({ title, detail, action, state = "empty", icon, framed = false, className = "", ...props }: EmptyStateProps) {
  const loading = state === "loading";
  const error = state === "error";
  const mark = loading ? null : icon ?? (error ? warningIcon : null);
  return (
    <div
      {...props}
      className={`iu-empty ${className}`}
      data-state={state}
      data-framed={framed}
      role={loading ? "status" : error ? "alert" : undefined}
      aria-busy={loading ? true : undefined}
    >
      <div className="iu-empty-mark">
        {mark && <span className="iu-empty-icon" aria-hidden="true">{mark}</span>}
        <p className="iu-empty-title iu-label">{title}</p>
      </div>
      {loading && <div className="iu-empty-progress" aria-hidden="true" />}
      {detail != null && <div className="iu-empty-detail">{detail}</div>}
      {action != null && <div className="iu-empty-action">{action}</div>}
    </div>
  );
}
