/**
 * Editor data → storable layout (spec 049). Puck object fields cannot hold null, so the editor
 * keeps empty objects ({} styles, half-filled countdowns, "" strings); this folds them back to
 * the nulls the schema expects. Also maps the catalogue alias "BannerSlider" to "Banners".
 * Pure — used by the editor before validating and saving.
 */

type Json = unknown;

const isPlainObject = (v: Json): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);

function blankToNull(v: Json): Json {
  return typeof v === "string" && v.trim() === "" ? null : v;
}

function cleanStyle(style: Json): Json {
  if (!isPlainObject(style)) return null;
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(style)) {
    if (k === "cta") {
      const cta = isPlainObject(v) ? v : null;
      if (cta && blankToNull(cta.fill) && blankToNull(cta.text)) out.cta = { fill: cta.fill, text: cta.text, border: blankToNull(cta.border) };
      continue;
    }
    const value = blankToNull(v);
    if (value !== null && value !== undefined) out[k] = value;
  }
  return Object.keys(out).length ? out : null;
}

function cleanCountdown(c: Json): Json {
  if (!isPlainObject(c) || !blankToNull(c.target)) return null;
  return { target: c.target, onZero: c.onZero ?? "hide-countdown", message: blankToNull(c.message) };
}

const OPTIONAL_STRINGS = ["href", "startsAt", "endsAt", "overlay"];

function cleanItem(item: Record<string, Json>): Record<string, Json> {
  const out: Record<string, Json> = { ...item };
  for (const k of OPTIONAL_STRINGS) if (k in out) out[k] = blankToNull(out[k]);
  if ("style" in out) out.style = cleanStyle(out.style);
  if ("countdown" in out) out.countdown = cleanCountdown(out.countdown);
  return out;
}

export function normalizeLayout(data: Json): Json {
  if (!isPlainObject(data) || !Array.isArray(data.content)) return data;
  // Puck's array "duplicate" copies an item's id too; ids are internal keys, so a repeat gets a
  // fresh suffix instead of blocking the save with a duplicate-id error the owner cannot fix.
  const seen = new Set<string>();
  const uniqueId = (item: Record<string, Json>) => {
    if (typeof item.id !== "string" || !item.id) return item;
    let id = item.id;
    for (let n = 2; seen.has(id); n++) id = `${item.id}-${n}`;
    seen.add(id);
    return id === item.id ? item : { ...item, id };
  };
  return {
    root: isPlainObject(data.root) ? { props: isPlainObject(data.root.props) ? { title: data.root.props.title ?? "" } : {} } : {},
    content: data.content.map((section) => {
      if (!isPlainObject(section) || !isPlainObject(section.props)) return section;
      const type = section.type === "BannerSlider" ? "Banners" : section.type;
      const props = cleanItem(section.props);
      if (Array.isArray(props.items)) props.items = props.items.map((i) => (isPlainObject(i) ? uniqueId(cleanItem(i)) : i));
      if (Array.isArray(props.announcements)) props.announcements = props.announcements.map((a) => (isPlainObject(a) ? uniqueId(cleanItem(a)) : a));
      return { type, props };
    }),
  };
}

const EMPTY_STYLE = { cta: {} };
const EMPTY_COUNTDOWN = { target: null, onZero: "hide-countdown", message: "" };

/** Stored layout → editor data: give Puck's object fields objects instead of nulls. */
export function toEditorData(data: Json): Json {
  if (!isPlainObject(data) || !Array.isArray(data.content)) return data;
  const prep = (item: Record<string, Json>): Record<string, Json> => ({
    ...item,
    ...("style" in item || "badgeIds" in item ? { style: isPlainObject(item.style) ? { ...item.style, cta: isPlainObject(item.style.cta) ? item.style.cta : {} } : EMPTY_STYLE } : {}),
    ...("countdown" in item ? { countdown: isPlainObject(item.countdown) ? item.countdown : EMPTY_COUNTDOWN } : {}),
  });
  return {
    ...data,
    content: data.content.map((section) => {
      if (!isPlainObject(section) || !isPlainObject(section.props)) return section;
      const props = prep(section.props);
      if (Array.isArray(props.items)) props.items = props.items.map((i) => (isPlainObject(i) ? prep(i) : i));
      if (Array.isArray(props.announcements)) props.announcements = props.announcements.map((a) => (isPlainObject(a) ? prep({ style: null, ...a }) : a));
      return { ...section, props };
    }),
  };
}
