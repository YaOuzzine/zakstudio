import * as cheerio from "cheerio";
import {
  DEFAULT_GROUP,
  type EditableSchema,
  type Field,
  type FieldAnchor,
  type FieldGroup,
  type ListField,
  type ScalarField,
  type ScalarType,
} from "./types";

const KEY_RE = /^[a-z][a-z0-9_]*$/;

// We intentionally use `any` for cheerio wrappers throughout this file. The
// alternative is depending on a specific domhandler version for the Element
// type, which breaks under pnpm's strict transitive resolution.
type Cheerio$ = cheerio.CheerioAPI;
type CheerioEl = ReturnType<Cheerio$>;

export function parseTemplate(html: string): EditableSchema {
  const $ = cheerio.load(html);

  // Keys are globally unique. The FIRST occurrence's data-edit-group decides
  // which editor group the field lives in; subsequent anchors can appear
  // anywhere in the document without re-stating the group.
  const fields = new Map<string, Field>();
  const fieldGroup = new Map<string, string>();
  const groupOrder: string[] = [];

  const noteGroupForFirstOccurrence = (key: string, groupName: string) => {
    if (fieldGroup.has(key)) return;
    fieldGroup.set(key, groupName);
    if (!groupOrder.includes(groupName)) groupOrder.push(groupName);
  };

  // Single pass in DOM order so groups appear as the designer wrote them.
  $("[data-edit], [data-edit-image], [data-edit-list]").each((_, el) => {
    const $el = $(el);
    if ($el.parents("[data-edit-list], [data-edit-item]").length > 0) return;

    if ($el.is("[data-edit-list]")) {
      const list = parseListField($, $el);
      if (fields.has(list.key)) {
        throw new Error(`Key "${list.key}" already used`);
      }
      fields.set(list.key, list);
      noteGroupForFirstOccurrence(list.key, groupNameOf($el));
      return;
    }

    const { field, anchorId } = parseScalarOccurrence($el);
    const existing = fields.get(field.key);

    if (!existing) {
      fields.set(field.key, field);
      noteGroupForFirstOccurrence(field.key, groupNameOf($el));
      return;
    }
    if (existing.type === "list") {
      throw new Error(`Key "${field.key}" is used as both a scalar and a list`);
    }

    // Second+ occurrence of an existing scalar — promote to multi-anchor.
    if (!existing.anchors) {
      throw new Error(
        `Key "${field.key}" appears more than once but the first occurrence has no data-edit-anchor. ` +
          `Add data-edit-anchor="<id>" to ALL occurrences of a multi-anchor field.`,
      );
    }
    if (!anchorId) {
      throw new Error(
        `Key "${field.key}" appears more than once. ` +
          `Every occurrence must have a unique data-edit-anchor="<id>".`,
      );
    }
    if (existing.anchors.some((a) => a.id === anchorId)) {
      throw new Error(
        `Duplicate data-edit-anchor="${anchorId}" for key "${field.key}"`,
      );
    }
    const anchorLabel = $el.attr("data-edit-anchor-label");
    existing.anchors.push({
      id: anchorId,
      label: anchorLabel ?? toLabel(anchorId),
      default: field.default,
    });
  });

  // Build the final ordered group list.
  const groups: FieldGroup[] = groupOrder.map((name) => ({ name, fields: [] }));
  const groupByName = new Map(groups.map((g) => [g.name, g] as const));
  // Preserve first-occurrence ordering of fields within each group.
  for (const [key, field] of fields) {
    const groupName = fieldGroup.get(key) ?? DEFAULT_GROUP;
    groupByName.get(groupName)!.fields.push(field);
  }
  return { version: 1, groups };
}

function parseScalarOccurrence($el: CheerioEl): {
  field: ScalarField;
  anchorId?: string;
} {
  const isImage = $el.is("[data-edit-image]");
  const key = mustAttr($el, isImage ? "data-edit-image" : "data-edit");
  validateKey(key);

  const explicitType = $el.attr("data-edit-type") as ScalarType | undefined;
  const type = explicitType ?? inferType($el, isImage);
  const label = $el.attr("data-edit-label") ?? toLabel(key);

  let defaultValue: string;
  if (type === "image") {
    defaultValue = $el.attr("src") ?? extractBackgroundImage($el) ?? "";
    if (!defaultValue) {
      throw new Error(`Image field "${key}" has no default src or background-image`);
    }
  } else {
    defaultValue = collapseWhitespace($el.text());
  }

  const anchorId = $el.attr("data-edit-anchor");
  const anchorLabel = $el.attr("data-edit-anchor-label");

  const field: ScalarField = {
    key,
    type,
    label,
    default: defaultValue,
  };

  if (anchorId) {
    validateAnchorId(anchorId);
    field.anchors = [
      {
        id: anchorId,
        label: anchorLabel ?? toLabel(anchorId),
        default: defaultValue,
      },
    ];
  }

  return { field, anchorId };
}

function parseListField($: Cheerio$, $el: CheerioEl): ListField {
  const key = mustAttr($el, "data-edit-list");
  validateKey(key);

  const $items = $el.children("[data-edit-item]");
  if ($items.length !== 1) {
    throw new Error(
      `data-edit-list="${key}" must have exactly one direct [data-edit-item] child (found ${$items.length})`,
    );
  }

  const $item = $items.first();
  const itemFields: ScalarField[] = [];
  const defaultItem: Record<string, string> = {};
  const itemKeys = new Set<string>();

  const candidates: CheerioEl[] = [];
  if ($item.is("[data-edit], [data-edit-image]")) candidates.push($item);
  $item.find("[data-edit], [data-edit-image]").each((_, child) => {
    candidates.push($(child));
  });

  for (const $c of candidates) {
    if ($c.parents("[data-edit-item]").length > 1) {
      throw new Error(`Nested data-edit-list is not supported (inside list "${key}")`);
    }

    const { field } = parseScalarOccurrence($c);
    if (itemKeys.has(field.key)) {
      throw new Error(`Duplicate key "${field.key}" inside list item "${key}"`);
    }
    itemKeys.add(field.key);

    // Strip per-anchor data on item-scoped fields — anchors don't apply inside
    // lists since each item is its own scope.
    const flatField: ScalarField = {
      key: field.key,
      type: field.type,
      label: field.label,
      default: field.default,
    };
    itemFields.push(flatField);
    defaultItem[flatField.key] = flatField.default;
  }

  if (itemFields.length === 0) {
    throw new Error(`data-edit-list="${key}" item template has no editable fields`);
  }

  return {
    key,
    type: "list",
    label: $el.attr("data-edit-label") ?? toLabel(key),
    itemFields,
    defaultItems: [defaultItem],
  };
}

function inferType($el: CheerioEl, isImage: boolean): ScalarType {
  if (isImage) return "image";
  const tagName = tagNameOf($el);
  if (tagName === "img") return "image";
  if (tagName === "input") {
    const inputType = $el.attr("type");
    if (inputType === "date") return "date";
    if (inputType === "email") return "email";
    if (inputType === "number") return "number";
    if (inputType === "url") return "url";
  }
  const text = $el.text();
  if (/^\s*\d{4}-\d{2}-\d{2}\s*$/.test(text)) return "date";
  if (
    tagName === "p" ||
    tagName === "textarea" ||
    text.includes("\n") ||
    text.trim().length > 80
  ) {
    return "multiline";
  }
  return "text";
}

function tagNameOf($el: CheerioEl): string | undefined {
  const node = $el.get(0) as { tagName?: string } | undefined;
  return node?.tagName?.toLowerCase();
}

function groupNameOf($el: CheerioEl): string {
  // Walk up to the nearest ancestor (or self) carrying data-edit-group.
  // Lets the annotator put data-edit-group="..." once on a wrapping section
  // rather than on every span inside.
  return $el.closest("[data-edit-group]").attr("data-edit-group") ?? DEFAULT_GROUP;
}

function extractBackgroundImage($el: CheerioEl): string | undefined {
  const style = $el.attr("style") ?? "";
  return style.match(/background-image\s*:\s*url\(['"]?([^'")]+)['"]?\)/)?.[1];
}

function mustAttr($el: CheerioEl, name: string): string {
  const v = $el.attr(name);
  if (v === undefined || v === "") {
    throw new Error(`Element with empty "${name}" attribute`);
  }
  return v;
}

function validateKey(key: string) {
  if (!KEY_RE.test(key)) {
    throw new Error(`Invalid key "${key}" — must match /^[a-z][a-z0-9_]*$/`);
  }
}

function validateAnchorId(id: string) {
  if (!KEY_RE.test(id)) {
    throw new Error(`Invalid anchor id "${id}" — must match /^[a-z][a-z0-9_]*$/`);
  }
}

function toLabel(key: string): string {
  return key
    .split("_")
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(" ");
}

function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
