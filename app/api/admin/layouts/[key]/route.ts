import { ok } from "@/lib/http";
import { layoutRoute } from "@/lib/site-layout/route-helpers";
import { getDraftState } from "@/lib/site-layout/store";
import { validateLayout } from "@/lib/site-layout/validate";

/** GET the draft and its publish state (spec 049 contract "Layout (admin)"). */
export const GET = layoutRoute(async (_request, { key }) => {
  const state = await getDraftState(key);
  const published = state.publishedVersionId ? { versionId: state.publishedVersionId } : null;
  return ok({
    key,
    draft: state.data,
    draftRev: state.rev,
    published,
    publishedIds: state.publishedData ? state.publishedData.content.map((s) => s.props.id) : null,
    hasUnpublishedChanges: state.publishedData ? JSON.stringify(state.publishedData) !== JSON.stringify(state.data) : false,
    updatedAt: state.updatedAt?.toISOString() ?? null,
    warnings: validateLayout(state.data, "save").warnings,
  });
});
