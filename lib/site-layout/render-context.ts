/** What the page hands every section through Puck `metadata` (spec 049). Serializable on purpose. */
export type BadgeView = { id: number; text: string; textColor: string; bgColor: string; font: string | null };

export type RenderContext = {
  /** Rendering the draft for an admin preview (code sections then load their draft document). */
  draft: boolean;
  /** Active badges by id; ids that resolve to nothing are simply not shown. */
  badges: Record<number, BadgeView>;
};
