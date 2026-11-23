import type { Layout } from "./schema";

const n = (x: number) => x.toLocaleString("fa-IR");

/** Persian one-line change summary for a published version (spec 049 FR-041). */
export function summarize(prev: Layout | null, next: Layout): string {
  if (!prev) return "نخستین انتشار";
  const before = new Map(prev.content.map((s, i) => [s.props.id, { s, i }]));
  const after = new Map(next.content.map((s, i) => [s.props.id, { s, i }]));
  const added = next.content.filter((s) => !before.has(s.props.id));
  const removed = prev.content.filter((s) => !after.has(s.props.id));
  const kept = next.content.filter((s) => before.has(s.props.id));
  const keptOrderBefore = prev.content.filter((s) => after.has(s.props.id)).map((s) => s.props.id);
  const moved = kept.some((s, i) => keptOrderBefore[i] !== s.props.id);
  const edited = kept.filter((s) => JSON.stringify(s) !== JSON.stringify(before.get(s.props.id)!.s));

  const parts: string[] = [];
  if (added.length) parts.push(`${n(added.length)} بخش اضافه شد`);
  if (removed.length) parts.push(`${n(removed.length)} بخش حذف شد`);
  if (moved) parts.push("ترتیب تغییر کرد");
  if (edited.length === 1) parts.push(`«${edited[0].props.label || edited[0].type}» ویرایش شد`);
  else if (edited.length > 1) parts.push(`${n(edited.length)} بخش ویرایش شد`);
  return parts.length ? parts.join("، ") : "بدون تغییر در بخش‌ها";
}
