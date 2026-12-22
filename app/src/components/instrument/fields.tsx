"use client";

import { forwardRef, useEffect, useId, useRef } from "react";
import type { CSSProperties, ForwardedRef, InputHTMLAttributes, KeyboardEvent, ReactNode } from "react";
import { ChevronDownIcon, ChevronUpIcon, WarningIcon } from "./icons";

export type FieldLayout = "stacked" | "inline";
export type FieldSize = "sm" | "md";

export interface FieldProps {
  label: ReactNode;
  hideLabel?: boolean;
  help?: ReactNode;
  error?: ReactNode;
  layout?: FieldLayout;
  id?: string;
  className?: string;
}

function useField(props: FieldProps, unit?: string, describedBy?: string) {
  const generatedId = useId();
  const id = props.id ?? generatedId;
  const error = props.error;
  const help = error ? undefined : props.help;
  return {
    ...props,
    id,
    layout: props.layout ?? "stacked",
    error,
    help,
    accessibility: {
      id,
      "aria-invalid": error ? true as const : undefined,
      "aria-describedby": [
        error && id + "-error",
        help && id + "-help",
        unit && id + "-unit",
        describedBy,
      ].filter(Boolean).join(" ") || undefined,
    },
  };
}

function FieldFrame({ field, disabled, children, toggle }: {
  field: ReturnType<typeof useField>;
  disabled?: boolean;
  children: ReactNode;
  toggle?: "check" | "switch";
}) {
  const { id, label, hideLabel, layout, error, help, className } = field;
  const labelText = <span className={hideLabel ? "iu-sr" : undefined}>{label}</span>;
  const stackedToggle = toggle && layout === "stacked";
  return <div className={["iu-field", className].filter(Boolean).join(" ")} data-layout={layout}
    data-invalid={error ? "" : undefined} data-disabled={disabled ? "" : undefined}>
    {stackedToggle ? <label className={toggle === "check" ? "iu-check" : "iu-switch"} htmlFor={id}>
      {toggle === "switch" && labelText}{children}{toggle === "check" && labelText}
    </label> : <>
      <label className={hideLabel ? "iu-sr" : "iu-field-label"} htmlFor={id}>{label}</label>
      {toggle ? <div className="iu-field-control">{children}</div> : children}
    </>}
    {error ? <p className="iu-field-error" id={id + "-error"}><WarningIcon />{error}</p>
      : help ? <p className="iu-field-help" id={id + "-help"}>{help}</p> : null}
  </div>;
}

interface TextInputProps extends FieldProps, Omit<InputHTMLAttributes<HTMLInputElement>,
  keyof FieldProps | "value" | "onChange" | "size" | "type" | "defaultValue" | "children"> {
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "search" | "email" | "url" | "password";
  icon?: ReactNode;
  size?: FieldSize;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput({
  label, hideLabel, help, error, layout, id, className, value, onChange, type = "text", icon, size,
  disabled, readOnly, "aria-describedby": describedBy, ...inputProps
}, ref) {
  const field = useField({ label, hideLabel, help, error, layout, id, className }, undefined, describedBy);
  return <FieldFrame field={field} disabled={disabled}>
    <div className="iu-input" data-kind={type === "search" ? "search" : "text"} data-size={size}
      data-invalid={error ? "" : undefined} data-disabled={disabled ? "" : undefined} data-readonly={readOnly ? "" : undefined}>
      {icon && <span className="iu-input-icon" aria-hidden="true">{icon}</span>}
      <input {...inputProps} {...field.accessibility} className="iu-input-control" type={type} value={value}
        onChange={event => onChange(event.currentTarget.value)} disabled={disabled} readOnly={readOnly} ref={ref} />
    </div>
  </FieldFrame>;
});

function decimalValue(value: string) {
  const draft = value.trim();
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(draft) ? Number(draft) : NaN;
}

export function numberFieldError(value: string, min?: number, max?: number): string | undefined {
  if (value === "") return;
  const number = decimalValue(value);
  if (Number.isFinite(number) && (min === undefined || number >= min) && (max === undefined || number <= max)) return;
  if (min !== undefined && max !== undefined) return `Enter a number from ${min} to ${max}.`;
  if (min !== undefined) return `Enter a number of at least ${min}.`;
  if (max !== undefined) return `Enter a number of at most ${max}.`;
  return "Enter a number.";
}

function decimals(value: number) {
  const [mantissa = "", exponent = "0"] = String(value).split("e");
  return Math.min(100, Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent)));
}

function stepDirection(key: string) {
  if (key === "ArrowUp" || key === "PageUp") return 1;
  if (key === "ArrowDown" || key === "PageDown") return -1;
  return 0;
}

function clamp(value: number, min = -Infinity, max = Infinity) {
  return Math.max(min, Math.min(max, value));
}

interface NumberInputProps extends FieldProps {
  value: string;
  onChange: (value: string) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number | "any";
  stepper?: boolean;
  size?: FieldSize;
  disabled?: boolean;
  readOnly?: boolean;
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput({
  value, onChange, unit, min, max, step = "any", stepper = true, size, disabled, readOnly, ...props
}, ref) {
  const field = useField({ ...props, error: props.error ?? numberFieldError(value, min, max) }, unit);
  const number = decimalValue(value);
  const valid = Number.isFinite(number);
  const increment = typeof step === "number" && Number.isFinite(step) && step > 0 ? step : 1;
  const precision = decimals(increment);
  const numberWidth = max === undefined || !Number.isFinite(max) ? undefined
    : Math.max(max.toFixed(precision).length, min?.toFixed(precision).length ?? 0) + (unit ? unit.length + 1 : 0);
  function advance(direction: number, multiple = 1) {
    if (disabled || readOnly) return;
    const base = valid ? number : (min ?? 0);
    const rounded = Number((base + direction * multiple * increment).toFixed(Math.max(precision, decimals(base))));
    onChange(String(clamp(rounded, min, max)));
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (disabled || readOnly || event.ctrlKey || event.altKey || event.metaKey) return;
    const direction = stepDirection(event.key);
    if (!direction) return;
    event.preventDefault();
    advance(direction, event.shiftKey || event.key.startsWith("Page") ? 10 : 1);
  }
  return <FieldFrame field={field} disabled={disabled}>
    <div className="iu-input" data-kind="number" data-size={size} data-invalid={field.error ? "" : undefined}
      data-disabled={disabled ? "" : undefined} data-readonly={readOnly ? "" : undefined}
      style={numberWidth === undefined ? undefined : { "--iu-number-ch": numberWidth } as CSSProperties}>
      <input {...field.accessibility} className="iu-input-control" type="text" inputMode="decimal" role="spinbutton"
        aria-valuenow={valid ? clamp(number, min, max) : undefined} aria-valuemin={min} aria-valuemax={max}
        ref={ref} value={value} disabled={disabled} readOnly={readOnly} onKeyDown={onKeyDown}
        onChange={event => onChange(event.currentTarget.value)} />
      {unit && <span className="iu-input-unit" id={field.id + "-unit"}>{unit}</span>}
      {stepper && <span className="iu-input-stepper" aria-hidden="true">
        <button type="button" tabIndex={-1} disabled={disabled || readOnly}
          onPointerDown={event => event.preventDefault()} onClick={() => advance(1)}><ChevronUpIcon /></button>
        <button type="button" tabIndex={-1} disabled={disabled || readOnly}
          onPointerDown={event => event.preventDefault()} onClick={() => advance(-1)}><ChevronDownIcon /></button>
      </span>}
    </div>
  </FieldFrame>;
});

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectProps extends FieldProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly (string | SelectOption)[];
  placeholder?: string;
  loading?: boolean;
  loadingLabel?: string;
  size?: FieldSize;
  disabled?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({
  value, onChange, options, placeholder, loading, loadingLabel = "Loading…", size, disabled, ...props
}, ref) {
  const field = useField(props);
  const inactive = disabled || loading;
  return <FieldFrame field={field} disabled={inactive}>
    <div className="iu-input" data-kind="select" data-size={size} data-invalid={field.error ? "" : undefined}
      data-disabled={inactive ? "" : undefined} data-placeholder={loading || (placeholder !== undefined && value === "") ? "" : undefined}>
      <select {...field.accessibility} className="iu-input-control" ref={ref}
        value={loading ? "" : value} onChange={event => onChange(event.currentTarget.value)}
        disabled={inactive} aria-busy={loading || undefined}>
        {loading ? <option value="">{loadingLabel}</option> : <>
          {placeholder !== undefined && <option value="" disabled>{placeholder}</option>}
          {options.map(option => typeof option === "string" ? <option key={option}>{option}</option>
            : <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
        </>}
      </select>
      <ChevronDownIcon className="iu-input-chevron" />
    </div>
  </FieldFrame>;
});

interface ToggleProps extends FieldProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

function forwardInput(ref: ForwardedRef<HTMLInputElement>, input: HTMLInputElement | null) {
  if (typeof ref === "function") return ref(input);
  if (ref) ref.current = input;
}

export const Checkbox = forwardRef<HTMLInputElement, ToggleProps & { indeterminate?: boolean }>(function Checkbox({
  checked, onChange, disabled, indeterminate = false, ...props
}, ref) {
  const field = useField(props);
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate;
  });
  return <FieldFrame field={field} toggle="check" disabled={disabled}>
    <input {...field.accessibility} type="checkbox" className="iu-check-box"
      ref={input => { inputRef.current = input; return forwardInput(ref, input); }}
      checked={checked} disabled={disabled} onChange={event => {
        if (indeterminate) event.currentTarget.indeterminate = true;
        onChange(event.currentTarget.checked);
      }} />
  </FieldFrame>;
});

interface SwitchProps extends ToggleProps {
  stateLabels?: readonly [on: string, off: string];
  showState?: boolean;
}

export const Switch = forwardRef<HTMLInputElement, SwitchProps>(function Switch({
  checked, onChange, disabled, stateLabels = ["On", "Off"], showState = true, ...props
}, ref) {
  const field = useField(props);
  return <FieldFrame field={field} toggle="switch" disabled={disabled}>
    <input {...field.accessibility} type="checkbox" role="switch" className="iu-switch-track"
      ref={ref} checked={checked} disabled={disabled} onChange={event => onChange(event.currentTarget.checked)} />
    {showState && <span className="iu-switch-state" aria-hidden="true">{stateLabels[checked ? 0 : 1]}</span>}
  </FieldFrame>;
});

interface RangeSliderProps extends FieldProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  format?: (value: number) => string;
  ticks?: number;
  showValue?: boolean;
  disabled?: boolean;
}

export const RangeSlider = forwardRef<HTMLInputElement, RangeSliderProps>(function RangeSlider({
  value, onChange, min, max, step = 1, unit, format, ticks, showValue = true, disabled, ...props
}, ref) {
  const field = useField(props);
  const increment = Number.isFinite(step) && step > 0 ? step : 1;
  const precision = decimals(increment);
  const safeValue = clamp(Number.isFinite(value) ? value : min, min, max);
  const formatted = format ? format(safeValue) : safeValue.toFixed(precision);
  const percent = max > min ? (safeValue - min) * 100 / (max - min) : 0;
  const intervals = ticks === undefined || !Number.isFinite(ticks) ? 0 : clamp(Math.round(ticks), 2, 20);
  return <FieldFrame field={field} disabled={disabled}>
    <div className="iu-range" data-disabled={disabled ? "" : undefined}>
      <div className="iu-range-rail" style={intervals ? { "--iu-range-ticks": intervals } as CSSProperties : undefined}>
        <input {...field.accessibility} className="iu-range-control" type="range" ref={ref} min={min} max={max} step={increment}
          value={safeValue} style={{ "--iu-range-fill": percent + "%" } as CSSProperties}
          aria-valuetext={unit ? formatted + " " + unit : formatted} disabled={disabled}
          onChange={event => onChange(event.currentTarget.valueAsNumber)}
          onKeyDown={event => {
            if (event.key !== "PageUp" && event.key !== "PageDown") return;
            event.preventDefault();
            const next = Number((safeValue + stepDirection(event.key) * increment * 10).toFixed(Math.max(precision, decimals(min))));
            onChange(clamp(next, min, max));
          }} />
        {intervals > 0 && <span className="iu-range-ticks" aria-hidden="true" />}
      </div>
      {showValue && <span className="iu-range-value" aria-hidden="true">{formatted}
        {unit && <span className="iu-input-unit">{unit}</span>}
      </span>}
    </div>
  </FieldFrame>;
});
