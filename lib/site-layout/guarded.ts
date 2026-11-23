import type { ReactNode } from "react";
import { log } from "@/lib/logger";

/** A catalogue section must never take the homepage down: if the database is unreachable, render nothing for it. */
export async function guarded(name: string, render: () => Promise<ReactNode>): Promise<ReactNode> {
  try {
    return await render();
  } catch (error) {
    log("warn", "homepage.section_skipped", { section: name, error });
    return null;
  }
}
