import { describe, expect, it } from "vitest";
import { layoutSchema } from "@/lib/site-layout/schema";
import { filterVisible, isLive, statusOf, STATUS_LABEL } from "@/lib/site-layout/visibility";

const now = new Date("2026-11-24T12:00:00.000Z");
const before = "2026-11-24T11:00:00.000Z";
const after = "2026-11-24T13:00:00.000Z";
const image = { kind: "image", url: "/api/site-media/a.webp", width: 10, height: 10 };

describe("isLive", () => {
  it("hides hidden, disabled, not-yet-started and ended items", () => {
    expect(isLive({}, now)).toBe(true);
    expect(isLive({ hidden: true }, now)).toBe(false);
    expect(isLive({ enabled: false }, now)).toBe(false);
    expect(isLive({ startsAt: after }, now)).toBe(false);
    expect(isLive({ endsAt: before }, now)).toBe(false);
    expect(isLive({ startsAt: before, endsAt: after }, now)).toBe(true);
  });

  it("treats endsAt === now as already over, and startsAt === now as started", () => {
    expect(isLive({ endsAt: now.toISOString() }, now)).toBe(false);
    expect(isLive({ startsAt: now.toISOString() }, now)).toBe(true);
  });
});

describe("filterVisible", () => {
  const layout = layoutSchema.parse({
    content: [
      { type: "Hero", props: { id: "h", announcements: [{ id: "a1", text: "قدیمی", endsAt: before }, { id: "a2", text: "فعال" }] } },
      { type: "BrandFilm", props: { id: "hidden", hidden: true } },
      {
        type: "Banners",
        props: {
          id: "group",
          items: [
            { id: "b-ended", media: image, alt: "x", endsAt: before },
            { id: "b-live", media: image, alt: "x" },
          ],
        },
      },
      { type: "Banners", props: { id: "all-ended", items: [{ id: "b", media: image, alt: "x", endsAt: before }] } },
      { type: "AssemblyBand", props: { id: "future", startsAt: after } },
    ],
  });
  const visible = filterVisible(layout, now);

  it("drops hidden and off-schedule sections, and banner groups left empty", () => {
    expect(visible.content.map((s) => s.props.id)).toEqual(["h", "group"]);
  });

  it("filters banners and announcements inside their sections", () => {
    const group = visible.content.find((s) => s.type === "Banners");
    expect(group?.type === "Banners" && group.props.items.map((b) => b.id)).toEqual(["b-live"]);
    const hero = visible.content.find((s) => s.type === "Hero");
    expect(hero?.type === "Hero" && hero.props.announcements.map((a) => a.id)).toEqual(["a2"]);
  });

  it("does not mutate the stored layout", () => {
    expect(layout.content).toHaveLength(5);
  });
});

describe("statusOf", () => {
  it("derives each Persian status label", () => {
    const published = new Set(["p"]);
    expect(STATUS_LABEL[statusOf({ id: "p", hidden: true }, now, published)]).toBe("پنهان");
    expect(STATUS_LABEL[statusOf({ id: "p", startsAt: after }, now, published)]).toBe("زمان‌بندی‌شده");
    expect(STATUS_LABEL[statusOf({ id: "p", endsAt: before }, now, published)]).toBe("پایان‌یافته");
    expect(STATUS_LABEL[statusOf({ id: "new" }, now, published)]).toBe("پیش‌نویس");
    expect(STATUS_LABEL[statusOf({ id: "p" }, now, published)]).toBe("فعال");
  });
});
