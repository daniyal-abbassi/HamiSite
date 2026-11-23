import type { ReactNode } from "react";
import type { Section } from "@/lib/site-layout/schema";
import { styleVars } from "@/lib/site-layout/style-vars";
import { cn } from "@/lib/utils";
import { ScheduleGate } from "./ScheduleGate";
import "./sections.css";

type FrameProps = Pick<
  Section["props"],
  "devices" | "width" | "height" | "spaceTop" | "spaceBottom" | "style" | "startsAt" | "endsAt"
> & { badges?: ReactNode; children: ReactNode };

/**
 * Common wrapper for every managed section (spec 049): width, height preset, spacing, device
 * visibility, owner styling and schedule. With every prop at its built-in default it returns
 * the children unwrapped, which is what keeps the first-release homepage pixel-identical.
 */
export function SectionFrame({ devices, width, height, spaceTop, spaceBottom, style, startsAt, endsAt, badges, children }: FrameProps) {
  const vars = styleVars(style);
  const plain =
    devices === "all" && width === "full" && height === "natural" && spaceTop === "none" && spaceBottom === "none" && !vars && !badges;
  const content = plain ? (
    children
  ) : (
    <div
      className={cn(
        "sf",
        devices !== "all" && `sf--${devices}`,
        height !== "natural" && `sf--h-${height}`,
        spaceTop !== "none" && `sf--pt-${spaceTop}`,
        spaceBottom !== "none" && `sf--pb-${spaceBottom}`,
      )}
      style={vars}
    >
      {width === "contained" ? (
        <div className="wrap container">
          {badges}
          {children}
        </div>
      ) : (
        <>
          {badges}
          {children}
        </>
      )}
    </div>
  );
  return startsAt || endsAt ? <ScheduleGate startsAt={startsAt} endsAt={endsAt}>{content}</ScheduleGate> : content;
}
