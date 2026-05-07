export type ScalarType = "text" | "multiline" | "image" | "date" | "number" | "email" | "url";

export type FieldAnchor = {
  id: string;
  label: string;
  default: string;
};

export type ScalarField = {
  key: string;
  type: ScalarType;
  label: string;
  default: string;
  /**
   * Present when the field has 2+ anchors in the template (the same key was
   * placed on multiple elements). The buyer can override per-anchor; absent
   * overrides fall back to the shared `data[key]` value.
   */
  anchors?: FieldAnchor[];
};

export type ListField = {
  key: string;
  type: "list";
  label: string;
  itemFields: ScalarField[];
  defaultItems: Record<string, string>[];
};

export type Field = ScalarField | ListField;

export type FieldGroup = {
  name: string;
  fields: Field[];
};

export type EditableSchema = {
  version: 1;
  groups: FieldGroup[];
};

/**
 * Per-anchor (or per-field, for single-anchor fields) style overrides applied
 * by the renderer as inline !important styles. Independent from text overrides.
 */
export type StyleOverride = {
  color?: string;
  fontSize?: string;
};

/**
 * Buyer's edits. Top-level keys are the shared values for each field.
 * Per-anchor text overrides go in `_overrides` keyed by `"<fieldKey>.<anchorId>"`.
 * Per-anchor style overrides go in `_styles` with the same key shape (or
 * just `<fieldKey>` for single-anchor fields).
 */
export type DocumentData = {
  _overrides?: Record<string, string>;
  _styles?: Record<string, StyleOverride>;
} & Record<
  string,
  | string
  | Array<Record<string, string>>
  | Record<string, string>
  | Record<string, StyleOverride>
  | undefined
>;

export const DEFAULT_GROUP = "General";
export const OVERRIDES_KEY = "_overrides";
export const STYLES_KEY = "_styles";

export function overrideKey(fieldKey: string, anchorId: string): string {
  return `${fieldKey}.${anchorId}`;
}

export function styleKey(fieldKey: string, anchorId: string | null): string {
  return anchorId ? `${fieldKey}.${anchorId}` : fieldKey;
}
