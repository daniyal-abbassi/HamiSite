import { describe, expect, it } from "vitest";
import { converter, parse } from "culori";
import { contrastRatio, nearestPassing, requiredRatio } from "@/lib/site-layout/contrast";

const hue = (hex: string) => converter("oklch")(parse(hex))?.h ?? 0;

describe("contrastRatio", () => {
  it("matches WCAG for opaque pairs", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#888888")).toBeLessThan(4.5);
  });

  it("brackets a translucent background between black and white, counting the worse", () => {
    // White text over a light 20% overlay passes over black but fails over white: the worst case wins.
    expect(contrastRatio("#FFFFFF", "#11040833")).toBeLessThan(2);
    // A near-opaque dark overlay holds whatever media sits under it.
    expect(contrastRatio("#FFFFFF", "#110408F2")).toBeGreaterThan(4.5);
  });

  it("composites translucent text before measuring", () => {
    expect(contrastRatio("#FFFFFF33", "#000000")).toBeLessThan(contrastRatio("#FFFFFF", "#000000"));
  });
});

describe("requiredRatio", () => {
  it("uses 4.5 for body text and 3 for large text and outlines", () => {
    expect(requiredRatio("body")).toBe(4.5);
    expect(requiredRatio("large")).toBe(3);
    expect(requiredRatio("outline")).toBe(3);
  });
});

describe("nearestPassing", () => {
  it("returns a passing colour that keeps the hue", () => {
    const fg = "#B0484F"; // muted red on a dark burgundy ground
    const bg = "#640211";
    expect(contrastRatio(fg, bg)).toBeLessThan(4.5);
    const fixed = nearestPassing(fg, bg, 4.5);
    expect(fixed).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastRatio(fixed!, bg)).toBeGreaterThanOrEqual(4.5);
    expect(Math.abs(hue(fixed!) - hue(fg))).toBeLessThan(10);
  });

  it("leaves a passing colour unchanged", () => {
    expect(nearestPassing("#000000", "#FFFFFF", 4.5)).toBe("#000000");
  });

  it("fixes the quickstart example (#777777 on #888888)", () => {
    const fixed = nearestPassing("#777777", "#888888", 4.5);
    expect(fixed).not.toBeNull();
    expect(contrastRatio(fixed!, "#888888")).toBeGreaterThanOrEqual(4.5);
  });
});
