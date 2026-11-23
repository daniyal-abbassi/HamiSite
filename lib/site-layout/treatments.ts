/**
 * Brand banner treatments (spec 049 FR-020): the default look and one-tap starting points.
 * Each is an overlay + text pair from the existing palette (oxblood RAL 3004, champagne, ink,
 * paper). "custom" hands the colours to the owner, under the contrast rules in validate.ts.
 */
export type Treatment = { id: string; label: string; overlay: string; text: string };

export const TREATMENTS: Treatment[] = [
  { id: "brand-ink", label: "سایهٔ تیره", overlay: "#11040899", text: "#FFFFFF" },
  { id: "brand-oxblood", label: "زرشکی برند", overlay: "#640211CC", text: "#E5D3B3" },
  { id: "brand-champagne", label: "شامپاینی", overlay: "#E5D3B3E6", text: "#140408" },
  { id: "none", label: "بدون پوشش (فقط تصویر)", overlay: "#00000000", text: "#FFFFFF" },
];

export const CUSTOM_TREATMENT = "custom";

export function treatmentById(id: string | null | undefined): Treatment {
  return TREATMENTS.find((t) => t.id === id) ?? TREATMENTS[0];
}
