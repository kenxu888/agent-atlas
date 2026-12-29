import type { Locale } from "@agent-atlas/core";

const entities: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};

export function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, char => entities[char]!);
}

// Only literals from this tag are markup. Interpolated text (including attributes
// in quotes), numbers and nested lists all pass through the same escaping boundary.
class Markup {
  constructor(readonly value: string) {}
  toString() { return this.value; }
}

type Part = string | number | Markup | undefined | null | false | readonly Part[];

function serialize(part: Part): string {
  if (part === false || part == null) return "";
  if (part instanceof Markup) return part.value;
  if (Array.isArray(part)) return part.map(serialize).join("");
  return escapeHtml(String(part));
}

export function html(literals: TemplateStringsArray, ...parts: Part[]) {
  return new Markup(literals.reduce((text, literal, i) => text + serialize(parts[i - 1]) + literal, ""));
}

export type Fragment = ReturnType<typeof html>;
export const localeText = (locale: Locale) => (zh: string, en: string) => locale === "zh" ? zh : en;
export const number = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 1 });

const paths = {
  audit: "M12 2 3 6v6c0 5 5 8 9 10 4-2 9-5 9-10V6z M8 12l3 3 5-6",
  convert: "M3 7h17l-4-4 M21 17H4l4 4 M20 7l-4 4 M4 17l4-4",
  atlas: "M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M12 8v4 M6 16v-4h12v4",
  diff: "M5 3v18 M2 6l3-3 3 3 M19 21V3 M16 18l3 3 3-3 M10 12h4",
  layers: "M12 2 1.5 8 12 14 22.5 8Z M2 12l10 6 10-6 M2 16l10 6 10-6",
  down: "m6 9 6 6 6-6",
  left: "m15 6-6 6 6 6",
  right: "m9 6 6 6-6 6",
  sun: "M17 12a5 5 0 1 0-10 0 5 5 0 1 0 10 0 M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  moon: "M21 13.5A9.5 9.5 0 0 1 10.5 3 9.5 9.5 0 1 0 21 13.5Z",
  pulse: "M2 12h5l3-8 4 16 3-8h5",
  chart: "M4 20v-6 M10 20V5 M16 20V9 M22 20V3",
  editor: "M8 7l-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16",
  add: "M5 12h14 M12 5v14",
  trash: "M3 6h18 M6 6l1 15h10l1-15 M9 6V3h6v3 M10 10v7 M14 10v7",
  upload: "M4 15v5h16v-5 M12 16V3 M7 8l5-5 5 5",
  download: "M4 16v5h16v-5 M12 3v13 M7 11l5 5 5-5",
  file: "M6 2h8l5 5v15H5V2z M14 2v6h5 M9 13h6 M9 17h4",
  bolt: "M14 2 4 14h7l-1 8 10-13h-7z",
  check: "m4 12 5 5L20 6",
  list: "M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1",
  copy: "M9 9h12v12H9z M5 15H3V3h12v2",
  link: "M14 3h7v7 M21 3 10 14 M10 5H4v15h15v-6",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6",
  target: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 1v6m0 10v6M1 12h6m10 0h6",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v5 M12 7v.3",
  camera: "M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  close: "M6 6l12 12 M18 6 6 18",
  git: "M6 8a3 3 0 1 0 0-6 3 3 0 1 0 0 6v8a3 3 0 1 0 0 6 3 3 0 1 0 0-6 M18 8a3 3 0 1 0 0-6 3 3 0 1 0 0 6c0 7-12 2-12 8",
};
export type Icon = keyof typeof paths;
export function icon(name: Icon) {
  return html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}

export function heading(name: Icon, label: string, count?: number) {
  return html`<h2><span class="tile">${icon(name)}</span>${label}${count !== undefined && html`<span class="count">${count}</span>`}</h2>`;
}

export function switchButton(action: string, text: string, on: boolean, disabled = false) {
  return html`<button type="button" class="switch" role="switch" aria-checked="${String(on)}" data-action="${action}" ${disabled ? "disabled" : ""}>
    <span></span>${text}</button>`;
}

export function iconButton(action: string, name: Icon, label: string, disabled = false) {
  return html`<button class="square" data-action="${action}" title="${label}" aria-label="${label}" ${disabled ? "disabled" : ""}>${icon(name)}</button>`;
}

export function pill(action: string, value: string | number, label: Part, selected: boolean, title?: string) {
  return html`<button class="pill" data-action="${action}" data-value="${value}" aria-pressed="${String(selected)}"
    title="${title ?? (typeof label === "string" ? label : "")}">${label}</button>`;
}

export function empty(text: string) {
  return html`<p class="empty">${text}</p>`;
}

export function polarity(locale: Locale, value: "require" | "prefer" | "forbid") {
  return localeText(locale)({ require: "要求", prefer: "推荐", forbid: "禁止" }[value],
    { require: "Require", prefer: "Prefer", forbid: "Forbid" }[value]);
}
