import { Fragment, useId, type ReactNode } from "react";

export interface InspectorField {
  key: string;
  label: string;
  value: ReactNode;
  unit?: string;
  kind?: "text" | "numeric" | "mono";
}

export interface InspectorGroup {
  key: string;
  label: string;
  fields: readonly InspectorField[];
}

export interface InspectorProps {
  label: string;
  fields?: readonly InspectorField[];
  groups?: readonly InspectorGroup[];
  headingLevel?: 2 | 3 | 4 | 5 | 6;
  empty?: ReactNode;
}

function InspectorList({ fields, labelledBy }: { fields: readonly InspectorField[]; labelledBy?: string }) {
  return <dl className="iu-inspector-list" aria-labelledby={labelledBy}>
    {fields.map(({ key, label, value, unit, kind = typeof value === "number" ? "numeric" : "text" }) =>
      <div className="iu-inspector-row" key={key}>
        <dt className="iu-inspector-label" title={label}>{label}</dt>
        <dd className="iu-inspector-value" data-kind={kind} title={typeof value === "string" || typeof value === "number" ? String(value) : undefined}>
          {value}{unit && <>{" "}<span className="iu-inspector-unit">{unit}</span></>}
        </dd>
      </div>
    )}
  </dl>;
}

export function Inspector({ label, fields = [], groups = [], headingLevel = 3, empty }: InspectorProps) {
  const id = useId();
  return <div className="iu-inspector" role="group" aria-label={label}>
    {fields.length > 0 && <InspectorList fields={fields} />}
    {groups.map((group, index) => {
      const groupId = `${id}-group-${index}`;
      return <Fragment key={group.key}>
        <div className="iu-inspector-group" role="heading" aria-level={headingLevel} id={groupId} title={group.label}>{group.label}</div>
        <InspectorList fields={group.fields} labelledBy={groupId} />
      </Fragment>;
    })}
    {fields.length === 0 && groups.length === 0 && (empty ?? <p className="iu-inspector-empty">Nothing selected</p>)}
  </div>;
}
