import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";
import { normalizeLayout } from "@/lib/site-layout/normalize";
import { layoutSchema } from "@/lib/site-layout/schema";
import { validateLayout } from "@/lib/site-layout/validate";

describe("normalizeLayout", () => {
  it("gives a duplicated announcement a fresh id instead of a duplicate-id error", () => {
    const data = JSON.parse(JSON.stringify(DEFAULT_HOME_LAYOUT));
    const hero = data.content[0].props;
    hero.announcements.push({ ...hero.announcements[0] }, { ...hero.announcements[0] }); // Puck's "duplicate", twice
    const out = normalizeLayout(data) as typeof data;
    expect(out.content[0].props.announcements.map((a: { id: string }) => a.id)).toEqual(["ann-telegram", "ann-telegram-2", "ann-telegram-3"]);
    const parsed = layoutSchema.parse(out);
    expect(validateLayout(parsed, "save").issues).toEqual([]);
  });

  it("leaves unique ids untouched", () => {
    const data = JSON.parse(JSON.stringify(DEFAULT_HOME_LAYOUT));
    expect(normalizeLayout(data)).toEqual(normalizeLayout(JSON.parse(JSON.stringify(DEFAULT_HOME_LAYOUT))));
    expect((normalizeLayout(data) as typeof data).content[0].props.announcements[0].id).toBe("ann-telegram");
  });
});
