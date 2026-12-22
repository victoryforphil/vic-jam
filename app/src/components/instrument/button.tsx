"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

interface ButtonBaseProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** The accent and default aliases resolve to primary and secondary. */
  variant?: ButtonVariant | "accent" | "default";
  size?: ButtonSize;
  icon?: ReactNode;
  /** Use "mixed" when a toggle covers items in different states. */
  pressed?: boolean | "mixed";
  loading?: boolean;
}

export type ButtonProps =
  | (ButtonBaseProps & { iconOnly?: false })
  | (ButtonBaseProps & { iconOnly: true; icon: ReactNode; "aria-label": string; children?: never });

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({
  variant = "secondary", size, icon, iconOnly = false, pressed, loading, type = "button",
  className = "", children, onClick, "aria-disabled": ariaDisabled, "aria-busy": ariaBusy,
  "aria-pressed": ariaPressed, ...props
}, ref) {
  const resolved = variant === "accent" ? "primary" : variant === "default" ? "secondary" : variant;
  const toggle = resolved === "secondary" || resolved === "ghost";
  const classes = [
    "iu-button", `iu-button-${resolved}`, variant === "accent" && "iu-button-accent",
    variant === "default" && "iu-button-default", className,
  ].filter(Boolean).join(" ");
  const hasIcon = icon !== undefined && icon !== null && icon !== false;

  return <button {...props} ref={ref} type={type} className={classes}
    data-variant={resolved} data-size={size} data-icon-only={iconOnly || undefined} data-loading={loading || undefined}
    aria-pressed={toggle ? pressed ?? ariaPressed : undefined}
    aria-busy={loading ? true : ariaBusy} aria-disabled={loading ? true : ariaDisabled}
    onClick={event => {
      if (loading) {
        event.preventDefault();
        event.stopPropagation();
      } else {
        onClick?.(event);
      }
    }}>
    {loading || (!hasIcon && !iconOnly && loading !== undefined)
      ? <span className="iu-button-spinner" aria-hidden="true" />
      : hasIcon && <span className="iu-button-icon" aria-hidden="true">{icon}</span>}
    {!iconOnly && <span className="iu-button-label">{children}</span>}
  </button>;
});
