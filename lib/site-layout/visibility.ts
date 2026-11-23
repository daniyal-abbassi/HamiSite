import type { Layout, Section } from "./schema";

type Scheduled = { hidden?: boolean; enabled?: boolean; startsAt?: string | null; endsAt?: string | null };

/** Live = not hidden/disabled and inside its schedule. `endsAt === now` is already over. */
export function isLive(item: Scheduled, now: Date): boolean {
  if (item.hidden || item.enabled === false) return false;
  const t = now.getTime();
  if (item.startsAt && Date.parse(item.startsAt) > t) return false;
  if (item.endsAt && Date.parse(item.endsAt) <= t) return false;
  return true;
}

/** What shoppers may see right now: hidden and off-schedule sections, banners and announcements are removed. */
export function filterVisible(data: Layout, now: Date): Layout {
  const content: Section[] = [];
  for (const section of data.content) {
    if (!isLive(section.props, now)) continue;
    if (section.type === "Banners") {
      const items = section.props.items.filter((item) => isLive(item, now));
      if (items.length === 0) continue; // an empty group renders nothing, not an empty frame
      content.push({ ...section, props: { ...section.props, items } });
    } else if (section.type === "Hero") {
      content.push({
        ...section,
        props: { ...section.props, announcements: section.props.announcements.filter((a) => isLive(a, now)) },
      });
    } else {
      content.push(section);
    }
  }
  return { ...data, content };
}

export type SectionStatus = "hidden" | "scheduled" | "ended" | "draft" | "live";

export const STATUS_LABEL: Record<SectionStatus, string> = {
  hidden: "پنهان",
  scheduled: "زمان‌بندی‌شده",
  ended: "پایان‌یافته",
  draft: "پیش‌نویس",
  live: "فعال",
};

/** Derived status for the dashboard (data-model §3); never stored. */
export function statusOf(item: Scheduled & { id?: string }, now: Date, publishedIds?: ReadonlySet<string>): SectionStatus {
  if (item.hidden) return "hidden";
  if (item.startsAt && Date.parse(item.startsAt) > now.getTime()) return "scheduled";
  if (item.endsAt && Date.parse(item.endsAt) <= now.getTime()) return "ended";
  if (publishedIds && item.id && !publishedIds.has(item.id)) return "draft";
  return "live";
}
