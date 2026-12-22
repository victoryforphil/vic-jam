"use client";

import { forwardRef, useEffect, useId, useState, type ComponentPropsWithoutRef } from "react";
import { Button } from "./button";

export type ClockZone = "utc" | "local";

const monthOffsets = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

export function formatClockTime(at: Date, zone: ClockZone = "utc"): string {
  if (!Number.isFinite(at.getTime())) return "---:--:--:--";

  const local = zone === "local";
  const year = local ? at.getFullYear() : at.getUTCFullYear();
  const month = local ? at.getMonth() : at.getUTCMonth();
  const date = local ? at.getDate() : at.getUTCDate();
  const hour = local ? at.getHours() : at.getUTCHours();
  const minute = local ? at.getMinutes() : at.getUTCMinutes();
  const second = local ? at.getSeconds() : at.getUTCSeconds();
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const day = monthOffsets[month] + date + (leap && month > 1 ? 1 : 0);
  return [String(day).padStart(3, "0"), ...[hour, minute, second].map(part => String(part).padStart(2, "0"))].join(":");
}

export interface ClockProps extends Omit<ComponentPropsWithoutRef<"button">,
  "children" | "type" | "aria-label" | "aria-labelledby"> {
  /** Initial zone. The user can toggle it on the clock. */
  defaultZone?: ClockZone;
  /** Optional timestamp. Omit to track the device clock. */
  at?: Date;
}

const labels: Record<ClockZone, string> = { utc: "UTC", local: "Local" };

export const Clock = forwardRef<HTMLButtonElement, ClockProps>(function Clock({
  defaultZone = "utc", at, className = "", title, onClick, "aria-describedby": describedBy, ...props
}, ref) {
  const timeId = useId();
  const [zone, setZone] = useState(defaultZone);
  const [now, setNow] = useState(() => new Date());
  const live = at === undefined;

  useEffect(() => {
    if (!live) return;
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      const timestamp = Date.now();
      setNow(new Date(timestamp));
      timer = setTimeout(tick, 1000 - timestamp % 1000);
    }
    tick();
    return () => clearTimeout(timer);
  }, [live]);

  const value = at ?? now;
  const label = labels[zone];
  const nextLabel = zone === "utc" ? "Local" : "UTC";
  const description = [timeId, describedBy].filter(Boolean).join(" ");
  const accessibleName = `${label} time. Switch to ${nextLabel} time`;
  return <Button {...props} type="button" ref={ref} variant="ghost" size="sm"
    className={className ? "iu-clock " + className : "iu-clock"} data-zone={zone}
    aria-label={accessibleName} aria-describedby={description} title={title ?? accessibleName}
    onClick={event => {
      onClick?.(event);
      if (!event.defaultPrevented) setZone(current => current === "utc" ? "local" : "utc");
    }}>
    <span className="iu-clock-zone iu-label" aria-hidden="true">{label}</span>
    <time className="iu-clock-time iu-data" id={timeId} aria-live="off" suppressHydrationWarning={live}
      dateTime={Number.isFinite(value.getTime()) ? value.toISOString() : undefined}>
      {formatClockTime(value, zone)}
    </time>
  </Button>;
});
