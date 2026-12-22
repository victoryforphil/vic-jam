"use client";

import { forwardRef, useId, useImperativeHandle, useRef, type ForwardedRef, type KeyboardEvent, type ReactElement, type ReactNode, type RefAttributes } from "react";
import { SearchIcon, XIcon } from "./icons";

export interface Choice<T extends string = string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  label: string;
  choices: readonly Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  disabled?: boolean;
  labelRole?: "label" | "data";
  className?: string;
}

function renderSegments<T extends string>({
  label, choices, value, onChange, size, disabled = false, labelRole = "label", className,
}: SegmentedControlProps<T>, ref: ForwardedRef<HTMLInputElement>) {
  const name = useId();
  const enabled = disabled ? [] : choices.filter(choice => !choice.disabled);
  const tabStop = enabled.find(choice => choice.value === value)?.value ?? enabled[0]?.value;
  const refValue = tabStop ?? choices[0]?.value;

  function move(event: KeyboardEvent<HTMLInputElement>, from: T) {
    if (event.altKey || event.ctrlKey || event.metaKey || enabled.length === 0) return;
    const previous = event.key === "ArrowLeft" || event.key === "ArrowUp";
    if (!previous && event.key !== "ArrowRight" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const index = enabled.findIndex(choice => choice.value === from);
    const next = (index + (previous ? -1 : 1) + enabled.length) % enabled.length;
    const inputs = event.currentTarget.closest(".iu-segments")?.querySelectorAll<HTMLInputElement>("input:enabled");
    inputs?.[next]?.focus();
    if (enabled[next].value !== value) onChange(enabled[next].value);
  }

  return <div className={className ? `iu-segments ${className}` : "iu-segments"} role="radiogroup" aria-label={label}
    data-size={size} data-label-role={labelRole} aria-disabled={disabled || undefined}>
    {choices.map(choice => <label key={choice.value}>
      <input ref={choice.value === refValue ? ref : undefined} type="radio" className="iu-sr" name={name} value={choice.value}
        checked={value === choice.value} disabled={disabled || choice.disabled} tabIndex={choice.value === tabStop ? 0 : -1}
        onChange={() => onChange(choice.value)} onKeyDown={event => move(event, choice.value)} />
      <span title={typeof choice.label === "string" || typeof choice.label === "number" ? String(choice.label) : undefined}>{choice.label}</span>
    </label>)}
  </div>;
}

export const SegmentedControl = forwardRef(renderSegments) as <T extends string>(
  props: SegmentedControlProps<T> & RefAttributes<HTMLInputElement>,
) => ReactElement;

export interface FilterInputProps {
  label: string;
  value: string;
  onChange: (query: string) => void;
  placeholder?: string;
  count?: ReactNode;
  shortcut?: { label: string; keys: string };
  size?: "sm" | "md";
  disabled?: boolean;
  onClear?: () => void;
  className?: string;
}

export const FilterInput = forwardRef<HTMLInputElement, FilterInputProps>(function FilterInput({
  label, value, onChange, placeholder = label, count, shortcut, size, disabled = false, onClear, className,
}, ref) {
  const countId = useId();
  const input = useRef<HTMLInputElement>(null);
  const showCount = count !== undefined && count !== null && count !== false;
  useImperativeHandle(ref, () => input.current!, []);

  function clear() {
    onChange("");
    onClear?.();
    input.current?.focus();
  }

  return <div className={className ? `iu-input iu-filter ${className}` : "iu-input iu-filter"}
    data-kind="search" data-size={size} data-disabled={disabled || undefined}
    onPointerDown={event => {
      if (disabled || event.button !== 0 || !(event.target instanceof Element) || event.target.closest("input, button")) return;
      event.preventDefault();
      input.current?.focus();
    }}>
    <SearchIcon className="iu-input-icon" />
    <input ref={input} className="iu-input-control" type="search" aria-label={label} value={value}
      placeholder={placeholder} disabled={disabled} aria-describedby={showCount ? countId : undefined} aria-keyshortcuts={shortcut?.keys}
      onChange={event => onChange(event.currentTarget.value)}
      onKeyDown={event => {
        if (event.key !== "Escape" || !value || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        clear();
      }} />
    {showCount && <span className="iu-filter-count" id={countId} aria-live="polite">{count}</span>}
    {shortcut && <kbd className="iu-input-kbd" aria-hidden="true">{shortcut.label}</kbd>}
    {value.length > 0 && <button className="iu-filter-clear" type="button" aria-label={`Clear ${label}`} disabled={disabled} onClick={clear}>
      <XIcon />
    </button>}
  </div>;
});
