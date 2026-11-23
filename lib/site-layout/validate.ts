import { contrastRatio, nearestPassing, requiredRatio, type TextRole } from "./contrast";
import { isExtraFont } from "./fonts";
import { SINGLETON_TYPES, type Layout, type StyleSettings } from "./schema";
import { CUSTOM_TREATMENT, treatmentById } from "./treatments";
import { isLive } from "./visibility";

/**
 * Document rules (spec 049 data-model §2.3) on top of the zod shape. DB-free: existence checks
 * take a lookup so the same function runs in the editor, the API and tests.
 */

export type Issue = { path: string; message: string; ratio?: number; required?: number; suggestion?: string | null };
export type Lookup = {
  badgeIds: ReadonlySet<number>;
  uploadFontIds: ReadonlySet<number>;
  /** Font ref of each badge, for the per-page font limit. */
  badgeFonts?: ReadonlyMap<number, string | null>;
};
export type ValidationResult = { issues: Issue[]; warnings: Issue[]; needsConfirm?: "empty" };

export const MAX_EXTRA_FONTS = 3;

function pair(issues: Issue[], path: string, fg: string, bg: string, role: TextRole, what: string) {
  const ratio = contrastRatio(fg, bg);
  const required = requiredRatio(role);
  if (ratio >= required) return;
  issues.push({
    path,
    message: `${what} خوانا نیست: کنتراست ${(Math.floor(ratio * 10) / 10).toLocaleString("fa-IR")} است و دست‌کم ${required.toLocaleString("fa-IR")} لازم است.`,
    ratio,
    required,
    suggestion: nearestPassing(fg, bg, required),
  });
}

const fontsOf = (style: StyleSettings | null | undefined) =>
  style ? [style.headingFont, style.bodyFont, style.ctaFont].filter((f): f is string => !!f) : [];

/** Colour rules shared by sections, banners, badges and announcements (FR-057/059). */
export function checkStyle(issues: Issue[], path: string, style: StyleSettings | null | undefined, groundForText?: string | null) {
  if (!style) return;
  const bg = style.bg ?? groundForText ?? null;
  if (style.text && !bg) {
    issues.push({ path: `${path}.bg`, message: "برای رنگ متن، رنگ پس‌زمینه را هم انتخاب کنید تا خوانایی سنجیده شود." });
  } else if (style.text && bg) {
    const large = style.bodySize === "headline" || style.bodySize === "display";
    pair(issues, `${path}.text`, style.text, bg, large ? "large" : "body", "رنگ متن روی پس‌زمینه");
  }
  if (style.cta) {
    pair(issues, `${path}.cta.text`, style.cta.text, style.cta.fill, "body", "متن دکمه روی رنگ دکمه");
    if (style.cta.border && bg) pair(issues, `${path}.cta.border`, style.cta.border, bg, "outline", "حاشیهٔ دکمه روی پس‌زمینه");
  }
}

function checkSchedule(issues: Issue[], path: string, item: { startsAt?: string | null; endsAt?: string | null }) {
  if (item.startsAt && item.endsAt && Date.parse(item.startsAt) >= Date.parse(item.endsAt)) {
    issues.push({ path: `${path}.endsAt`, message: "زمان شروع باید پیش از زمان پایان باشد." });
  }
}

export function validateLayout(data: Layout, mode: "save" | "publish", lookup?: Lookup, now = new Date()): ValidationResult {
  const issues: Issue[] = [];
  const warnings: Issue[] = [];
  const ids = new Set<string>();
  const seenTypes = new Set<string>();
  const extraFonts = new Map<string, string[]>(); // ref -> section ids using it (visible only)
  const useFont = (ref: string | null | undefined, sectionId: string, visible: boolean) => {
    if (!ref || !visible || !isExtraFont(ref)) return;
    extraFonts.set(ref, [...(extraFonts.get(ref) ?? []), sectionId]);
  };
  const checkId = (id: string, path: string) => {
    if (ids.has(id)) issues.push({ path: `${path}.id`, message: "شناسهٔ تکراری در صفحه وجود دارد." });
    ids.add(id);
  };
  const checkRefs = (path: string, badgeIds: number[], style: StyleSettings | null | undefined) => {
    if (!lookup) return;
    badgeIds.forEach((b, i) => {
      if (!lookup.badgeIds.has(b)) issues.push({ path: `${path}.badgeIds.${i}`, message: "این برچسب دیگر وجود ندارد." });
    });
    for (const ref of fontsOf(style)) {
      const m = /^upload:(\d+)$/.exec(ref);
      if (m && !lookup.uploadFontIds.has(Number(m[1]))) issues.push({ path: `${path}.style`, message: "یکی از فونت‌های انتخاب‌شده حذف شده است." });
    }
  };
  const badgeFontsUse = (badgeIds: number[], sectionId: string, visible: boolean) =>
    badgeIds.forEach((b) => useFont(lookup?.badgeFonts?.get(b), sectionId, visible));

  let visibleCount = 0;
  data.content.forEach((section, index) => {
    const path = `content.${index}.props`;
    const p = section.props;
    checkId(p.id, path);
    if (SINGLETON_TYPES.has(section.type)) {
      if (seenTypes.has(section.type)) issues.push({ path: `content.${index}`, message: "این بخش فقط یک بار در صفحه مجاز است." });
      seenTypes.add(section.type);
    }
    checkSchedule(issues, path, p);
    checkStyle(issues, `${path}.style`, p.style);
    checkRefs(path, p.badgeIds, p.style);
    const visible = isLive(p, now);
    if (visible) visibleCount++;
    fontsOf(p.style).forEach((f) => useFont(f, p.id, visible));
    badgeFontsUse(p.badgeIds, p.id, visible);

    if (section.type === "Hero") {
      section.props.announcements.forEach((a, i) => {
        const ap = `${path}.announcements.${i}`;
        checkId(a.id, ap);
        checkSchedule(issues, ap, a);
        checkStyle(issues, `${ap}.style`, a.style);
        fontsOf(a.style).forEach((f) => useFont(f, p.id, visible && isLive(a, now)));
      });
    }

    if (section.type === "Banners") {
      section.props.items.forEach((b, i) => {
        const bp = `${path}.items.${i}`;
        checkId(b.id, bp);
        checkSchedule(issues, bp, b);
        checkRefs(bp, b.badgeIds, b.style);
        const itemVisible = visible && isLive(b, now);
        fontsOf(b.style).forEach((f) => useFont(f, p.id, itemVisible));
        badgeFontsUse(b.badgeIds, p.id, itemVisible);

        if (b.countdown && Date.parse(b.countdown.target) <= now.getTime()) {
          warnings.push({ path: `${bp}.countdown.target`, message: "زمان پایان شمارش گذشته است." });
        }

        const hasText = b.textPosition !== "none" && !!(b.headline || b.body || b.ctaLabel || b.countdown);
        const custom = b.treatment === CUSTOM_TREATMENT;
        const overlay = custom ? b.overlay : treatmentById(b.treatment).overlay;
        if (hasText) {
          if (!overlay) {
            issues.push({ path: `${bp}.overlay`, message: "متن روی تصویر به رنگ پوشش نیاز دارد تا خوانایی تضمین شود." });
          } else {
            const textColor = custom ? (b.style?.text ?? "#FFFFFF") : treatmentById(b.treatment).text;
            const large = !(b.body || b.ctaLabel || b.countdown);
            pair(issues, custom ? `${bp}.style.text` : `${bp}.treatment`, textColor, overlay, large ? "large" : "body", "متن روی تصویر");
          }
        }
        // Section-level text checks don't apply to a banner's own ground; check its CTA pair and outline.
        checkStyle(issues, `${bp}.style`, b.style ? { ...b.style, text: null } : null);
      });
    }
  });

  if (mode === "publish") {
    if (extraFonts.size > MAX_EXTRA_FONTS) {
      const sections = [...new Set([...extraFonts.values()].flat())];
      issues.push({
        path: "content",
        message: `این صفحه ${extraFonts.size.toLocaleString("fa-IR")} فونت اضافه دارد؛ حداکثر ${MAX_EXTRA_FONTS.toLocaleString("fa-IR")} مجاز است. فونت بخش‌های ${sections.join("، ")} را یکی کنید.`,
      });
    }
  }

  const result: ValidationResult = { issues, warnings };
  if (mode === "publish" && visibleCount === 0) result.needsConfirm = "empty";
  return result;
}

/** All font refs a rendered page needs (sections, banners, announcements, badges). */
export function fontsUsed(data: Layout, badgeFonts: ReadonlyMap<number, string | null>): Set<string> {
  const refs = new Set<string>();
  const add = (style: StyleSettings | null | undefined) => fontsOf(style).forEach((f) => refs.add(f));
  const addBadges = (ids: number[]) => ids.forEach((id) => {
    const f = badgeFonts.get(id);
    if (f) refs.add(f);
  });
  for (const s of data.content) {
    add(s.props.style);
    addBadges(s.props.badgeIds);
    if (s.type === "Hero") s.props.announcements.forEach((a) => add(a.style));
    if (s.type === "Banners") s.props.items.forEach((b) => {
      add(b.style);
      addBadges(b.badgeIds);
    });
  }
  return refs;
}
