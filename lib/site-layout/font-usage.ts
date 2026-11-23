import { prisma } from "@/lib/prisma";
import { layoutSchema, type Layout, type StyleSettings } from "./schema";
import { getDraftState, LAYOUT_KEYS, listVersions } from "./store";

/** Where things are used, for "delete?" confirmations (spec 049 FR-039/069). */

const stylesOf = (data: Layout) => {
  const out: { sectionId: string; label: string; style: StyleSettings | null | undefined; badgeIds: number[] }[] = [];
  for (const s of data.content) {
    out.push({ sectionId: s.props.id, label: s.props.label, style: s.props.style, badgeIds: s.props.badgeIds });
    if (s.type === "Hero") s.props.announcements.forEach((a) => out.push({ sectionId: s.props.id, label: s.props.label, style: a.style, badgeIds: [] }));
    if (s.type === "Banners") s.props.items.forEach((b) => out.push({ sectionId: s.props.id, label: s.props.label, style: b.style, badgeIds: b.badgeIds }));
  }
  return out;
};

const usesFont = (style: StyleSettings | null | undefined, ref: string) =>
  !!style && [style.headingFont, style.bodyFont, style.ctaFont].includes(ref);

async function restorableVersionData() {
  const out: Layout[] = [];
  for (const key of LAYOUT_KEYS) {
    const versions = await listVersions(key);
    const rows = await prisma.siteLayoutVersion.findMany({ where: { id: { in: versions.map((v) => v.id) } }, select: { data: true } });
    for (const r of rows) {
      const parsed = layoutSchema.safeParse(r.data);
      if (parsed.success) out.push(parsed.data);
    }
  }
  return out;
}

export async function fontUsage(ref: string) {
  const sections: { layoutKey: string; sectionId: string; label: string }[] = [];
  for (const key of LAYOUT_KEYS) {
    const { data } = await getDraftState(key);
    for (const u of stylesOf(data)) {
      if (usesFont(u.style, ref) && !sections.some((s) => s.sectionId === u.sectionId)) sections.push({ layoutKey: key, sectionId: u.sectionId, label: u.label });
    }
  }
  const badges = await prisma.badge.findMany({ where: { font: ref }, select: { id: true, text: true } });
  const versions = (await restorableVersionData()).filter((d) => stylesOf(d).some((u) => usesFont(u.style, ref))).length;
  return { sections, badges, versions };
}

export async function badgeSectionUsage(id: number) {
  let sections = 0;
  for (const key of LAYOUT_KEYS) {
    const { data } = await getDraftState(key);
    sections += stylesOf(data).filter((u) => u.badgeIds.includes(id)).length;
  }
  return sections;
}

/** Remove a font ref or a badge id from the drafts (older versions resolve stale refs to nothing). */
export function stripFromLayout(data: Layout, opts: { fontRef?: string; badgeId?: number }): Layout {
  const clean = (style: StyleSettings | null | undefined) => {
    if (!style || !opts.fontRef) return style ?? null;
    const next = { ...style };
    for (const k of ["headingFont", "bodyFont", "ctaFont"] as const) if (next[k] === opts.fontRef) next[k] = null;
    return next;
  };
  const ids = (list: number[]) => (opts.badgeId ? list.filter((b) => b !== opts.badgeId) : list);
  return {
    ...data,
    content: data.content.map((s) => {
      const props = { ...s.props, style: clean(s.props.style), badgeIds: ids(s.props.badgeIds) };
      if (s.type === "Hero") return { ...s, props: { ...props, announcements: s.props.announcements.map((a) => ({ ...a, style: clean(a.style) })) } } as typeof s;
      if (s.type === "Banners") return { ...s, props: { ...props, items: s.props.items.map((b) => ({ ...b, style: clean(b.style), badgeIds: ids(b.badgeIds) })) } } as typeof s;
      return { ...s, props } as typeof s;
    }),
  };
}
