import { z } from "zod";
import { ApiError } from "@/lib/http";
import { colorSchema, fontRefSchema } from "./schema";
import { contrastRatio, nearestPassing } from "./contrast";

/** Badge input (spec 049 FR-038, data-model "Badge"). Colours must pass 4.5:1 (FR-057). */
export const badgeInput = z
  .object({
    text: z.string().trim().min(1, "متن برچسب را بنویسید.").max(24, "حداکثر ۲۴ نویسه مجاز است."),
    textColor: colorSchema,
    bgColor: colorSchema,
    font: fontRefSchema.nullable().optional(),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
  })
  .strict();

export function assertBadgeRules(b: { textColor: string; bgColor: string; startsAt?: string | null; endsAt?: string | null }) {
  const ratio = contrastRatio(b.textColor, b.bgColor);
  if (ratio < 4.5) {
    throw new ApiError(400, "رنگ متن برچسب روی رنگ زمینه خوانا نیست.", {
      issues: [{ path: "textColor", message: "کنتراست کافی نیست.", ratio, required: 4.5, suggestion: nearestPassing(b.textColor, b.bgColor, 4.5) }],
    });
  }
  if (b.startsAt && b.endsAt && Date.parse(b.startsAt) >= Date.parse(b.endsAt)) {
    throw new ApiError(400, "زمان شروع باید پیش از زمان پایان باشد.");
  }
}

export const serializeBadge = (b: { id: number; text: string; textColor: string; bgColor: string; font: string | null; startsAt: Date | null; endsAt: Date | null }) => ({
  id: b.id,
  text: b.text,
  textColor: b.textColor,
  bgColor: b.bgColor,
  font: b.font,
  startsAt: b.startsAt?.toISOString() ?? null,
  endsAt: b.endsAt?.toISOString() ?? null,
});
