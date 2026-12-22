"use client";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

export type NoticeTone = "info" | "caution" | "warning";

interface NoticeBase extends Omit<ComponentPropsWithoutRef<"div">, "title" | "role"> {
  title: string;
  actions?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  icon?: ReactNode | false;
  live?: "auto" | "off";
}

export interface NoticeMetaItem {
  key: string;
  label: string;
  value: ReactNode;
  priority?: "low";
}

export type NoticeProps =
  | (NoticeBase & { variant?: "inline"; tone?: NoticeTone | "nominal" | "neutral" | "critical" })
  | (NoticeBase & { variant: "banner"; tone: "caution" | "warning"; meta?: readonly NoticeMetaItem[] });

const iconPaths = {
  info: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 11v6M12 7.5v1",
  caution: "M12 3.5l9.5 16.5h-19zM12 10v4.5M12 17v1",
  warning: "M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 7.5v6M12 16v1",
  dismiss: "M6 6l12 12M18 6L6 18",
};

function NoticeIcon({ kind, strong }: { kind: keyof typeof iconPaths; strong?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strong ? 2 : 1.5} strokeLinecap="square" aria-hidden="true">
      <path d={iconPaths[kind]} />
    </svg>
  );
}

export function Notice(props: NoticeProps) {
  const meta = props.variant === "banner" ? props.meta : undefined;
  const {
    title, actions, onDismiss, dismissLabel = `Dismiss ${title}`, tone = "info", variant = "inline",
    icon, live = "auto", className = "", children, ...attributes
  } = props;
  const { meta: _meta, ...domAttributes } = attributes as typeof attributes & { meta?: readonly NoticeMetaItem[] };
  const resolvedTone = tone === "critical" ? "warning" : tone === "nominal" || tone === "neutral" ? "info" : tone;
  const role = live === "off" ? undefined : resolvedTone === "warning" ? "alert" : "status";
  const banner = variant === "banner";
  const mark = icon === false ? null : <span className="iu-notice-icon" aria-hidden="true">{icon ?? <NoticeIcon kind={resolvedTone} strong={banner} />}</span>;
  const body = children != null && <div className="iu-notice-body">{children}</div>;
  const actionArea = actions != null && <div className="iu-notice-actions">{actions}</div>;
  const dismiss = onDismiss && (
    <button type="button" className="iu-notice-dismiss" aria-label={dismissLabel} onClick={onDismiss}>
      <NoticeIcon kind="dismiss" strong />
    </button>
  );

  return (
    <div
      {...domAttributes}
      className={`iu-notice ${className}`}
      data-variant={variant}
      data-tone={resolvedTone}
      role={banner ? undefined : role}
    >
      {banner ? <>
        <div className="iu-notice-announce" role={role}>
          <div className="iu-notice-title">{mark}<span className="iu-label">{title}</span></div>
          {body}
        </div>
        {(meta?.length || actionArea || dismiss) ? (
          <div className="iu-notice-end">
            {meta && meta.length > 0 && (
              <dl className="iu-notice-meta">
                {meta.map(item => (
                  <div key={item.key} data-priority={item.priority}>
                    <dt className="iu-label">{item.label}</dt><dd className="iu-data">{item.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {actionArea}{dismiss}
          </div>
        ) : null}
      </> : <>
        {mark}<span className="iu-notice-title iu-label">{title}</span>{dismiss}{body}{actionArea}
      </>}
    </div>
  );
}
