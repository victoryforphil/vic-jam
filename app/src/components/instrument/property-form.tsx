"use client";

import { forwardRef, useId } from "react";
import { Checkbox, NumberInput, RangeSlider, Select, Switch, TextInput } from "./fields";
import type { FieldLayout, SelectOption } from "./fields";

export type FormFieldType = "text" | "number" | "select" | "checkbox" | "switch" | "range";

export interface FormField {
  key: string;
  label: string;
  type: FormFieldType;
  options?: readonly (string | SelectOption)[];
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  section?: string;
  help?: string;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
}

export type FormValues = Record<string, string | boolean>;

interface PropertyFormProps {
  label: string;
  fields: readonly FormField[];
  values: FormValues;
  onChange: (values: FormValues) => void;
  errors?: Readonly<Record<string, string>>;
  layout?: FieldLayout;
  hideLegend?: boolean;
  disabled?: boolean;
  className?: string;
}

export const PropertyForm = forwardRef<HTMLFieldSetElement, PropertyFormProps>(function PropertyForm({
  label, fields, values, onChange, errors, layout = "inline", hideLegend, disabled, className,
}, ref) {
  const id = useId();
  const unsectioned: FormField[] = [];
  const sections = new Map<string, FormField[]>();
  for (const field of fields) {
    if (!field.section) {
      unsectioned.push(field);
      continue;
    }
    const section = sections.get(field.section) ?? [];
    section.push(field);
    sections.set(field.section, section);
  }
  function renderField(field: FormField) {
    const { key, label, type, help, placeholder, readOnly, min, max, step, unit } = field;
    const value = values[key] ?? "";
    const update = (next: string | boolean) => onChange({ ...values, [key]: next });
    const controlDisabled = disabled || field.disabled;
    const props = { label, layout, help, error: errors?.[key], disabled: controlDisabled };
    switch (type) {
      case "text":
        return <TextInput key={key} {...props} value={String(value)} onChange={update} placeholder={placeholder} readOnly={readOnly} />;
      case "number":
        return <NumberInput key={key} {...props} value={String(value)} onChange={update} min={min} max={max} step={step} unit={unit} readOnly={readOnly} />;
      case "select":
        return <Select key={key} {...props} value={String(value)} onChange={update} options={field.options ?? []}
          placeholder={placeholder} disabled={controlDisabled || readOnly} />;
      case "checkbox":
        return <Checkbox key={key} {...props} checked={value === true} onChange={update} disabled={controlDisabled || readOnly} />;
      case "switch":
        return <Switch key={key} {...props} checked={value === true} onChange={update} disabled={controlDisabled || readOnly} />;
      case "range": {
        const low = min ?? 0;
        const number = Number(value);
        return <RangeSlider key={key} {...props} min={low} max={max ?? 100} step={step} unit={unit}
          value={Number.isFinite(number) ? number : low} onChange={next => update(String(next))} disabled={controlDisabled || readOnly} />;
      }
    }
  }
  return <fieldset disabled={disabled} className={["iu-form", className].filter(Boolean).join(" ")} ref={ref}>
    <legend className={hideLegend ? "iu-form-legend iu-sr" : "iu-form-legend"}>{label}</legend>
    <div className="iu-form-body">
      {unsectioned.map(renderField)}
      {Array.from(sections, ([title, groupedFields], index) => {
        const sectionId = `${id}-section-${index}`;
        return <div className="iu-form-section" key={title} role="group" aria-labelledby={sectionId}>
          <div className="iu-form-section-title" id={sectionId}>{title}</div>
          {groupedFields.map(renderField)}
        </div>;
      })}
    </div>
  </fieldset>;
});
