import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/http";
import { revalidateHomepage } from "@/lib/revalidate-homepage";
import { DEFAULT_HOME_LAYOUT } from "./defaults";
import { layoutSchema, NEVER_ADDABLE, type Layout } from "./schema";
import { summarize } from "./summary";
import { validateLayout, type Lookup } from "./validate";
import { log } from "@/lib/logger";
import { stat } from "node:fs/promises";
import path from "node:path";
import { siteMediaPath } from "@/lib/media/site-media";

/**
 * Persistence for managed page layouts (spec 049, data-model §1/§3). Every write is one
 * transaction with an optimistic revision check, so a publish is all-or-nothing (FR-040) and a
 * stale editor can never silently overwrite a newer draft (FR-043).
 */

export const LAYOUT_KEYS = ["home"] as const;
export type LayoutKey = (typeof LAYOUT_KEYS)[number];
export const RESTORABLE_VERSIONS = 20;
export const DELETED_RETENTION_DAYS = 30;

export function assertLayoutKey(key: string): asserts key is LayoutKey {
  if (!(LAYOUT_KEYS as readonly string[]).includes(key)) throw new ApiError(404, "این صفحه قابل مدیریت نیست.");
}

const defaultFor = (_key: LayoutKey): Layout => DEFAULT_HOME_LAYOUT;
const json = (data: Layout) => data as unknown as Prisma.InputJsonValue;

function parseStored(value: unknown, what: string): Layout | null {
  const parsed = layoutSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  log("warn", "site_layout.stored_invalid", { what, issues: parsed.error.issues.slice(0, 3) });
  return null;
}

/** What shoppers see. Any failure — no table, no row, bad JSON — serves today's homepage (FR-051). */
export async function getPublishedLayout(key: LayoutKey): Promise<Layout> {
  try {
    const row = await prisma.siteLayout.findUnique({ where: { key }, select: { publishedVersionId: true } });
    if (!row?.publishedVersionId) return defaultFor(key);
    const version = await prisma.siteLayoutVersion.findUnique({ where: { id: row.publishedVersionId }, select: { data: true } });
    return (version && parseStored(version.data, "published layout")) ?? defaultFor(key);
  } catch (error) {
    log("warn", "site_layout.published_unavailable", { key, error });
    return defaultFor(key);
  }
}

export type DraftState = {
  data: Layout;
  rev: number;
  publishedVersionId: number | null;
  publishedData: Layout | null;
  updatedAt: Date | null;
  updatedById: number | null;
};

export async function getDraftState(key: LayoutKey): Promise<DraftState> {
  const row = await prisma.siteLayout.findUnique({ where: { key } });
  if (!row) return { data: defaultFor(key), rev: 0, publishedVersionId: null, publishedData: null, updatedAt: null, updatedById: null };
  const published = row.publishedVersionId
    ? await prisma.siteLayoutVersion.findUnique({ where: { id: row.publishedVersionId }, select: { data: true } })
    : null;
  return {
    data: parseStored(row.draft, "draft") ?? defaultFor(key),
    rev: row.draftRev,
    publishedVersionId: row.publishedVersionId,
    publishedData: published ? parseStored(published.data, "published layout") : null,
    updatedAt: row.updatedAt,
    updatedById: row.updatedById,
  };
}

/** Existence lookups for validation rule 7 and the font limit. */
export async function loadLookup(client: Prisma.TransactionClient = prisma): Promise<Lookup> {
  const [badges, fonts] = await Promise.all([
    client.badge.findMany({ select: { id: true, font: true } }),
    client.siteFont.findMany({ select: { id: true } }),
  ]);
  return {
    badgeIds: new Set(badges.map((b) => b.id)),
    uploadFontIds: new Set(fonts.map((f) => f.id)),
    badgeFonts: new Map(badges.map((b) => [b.id, b.font])),
  };
}

type Tx = Prisma.TransactionClient;

/** Row-locks the layout (creating it from the default on first write) and checks the revision. */
async function lockForWrite(tx: Tx, key: LayoutKey, expectedRev: number, userId: number) {
  let row = await tx.siteLayout.findUnique({ where: { key } });
  if (!row) {
    if (expectedRev !== 0) throw conflict(0, null, null);
    // First write: the default becomes version #1, so "restore" can always reach today's homepage.
    const base = defaultFor(key);
    const v1 = await tx.siteLayoutVersion.create({
      data: { layoutKey: key, data: json(base), source: "PUBLISH", summary: "نسخهٔ پیش‌فرض (صفحهٔ فعلی سایت)", createdById: userId },
    });
    try {
      row = await tx.siteLayout.create({ data: { key, draft: json(base), draftRev: 0, publishedVersionId: v1.id, updatedById: userId } });
    } catch (error) {
      // Two first-ever saves raced; the other one created the row, so this editor is now stale.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw conflict(0, null, null);
      throw error;
    }
  }
  await tx.$queryRaw`SELECT key FROM site_layouts WHERE key = ${key} FOR UPDATE`;
  const fresh = await tx.siteLayout.findUniqueOrThrow({ where: { key } });
  if (fresh.draftRev !== expectedRev) throw conflict(fresh.draftRev, fresh.updatedAt, fresh.updatedById);
  return fresh;
}

function conflict(currentRev: number, updatedAt: Date | null, updatedBy: number | null) {
  return ApiError.coded(409, "CONFLICT", "پیش‌نویس در این فاصله تغییر کرده است. نسخهٔ تازه را بارگذاری کنید.", {
    currentRev,
    updatedAt: updatedAt?.toISOString() ?? null,
    updatedBy,
  });
}

function assertValid(data: Layout, mode: "save" | "publish", lookup: Lookup, confirmEmpty = false) {
  const result = validateLayout(data, mode, lookup);
  if (result.issues.length) {
    throw new ApiError(mode === "publish" ? 422 : 400, result.issues[0].message, { issues: result.issues, warnings: result.warnings });
  }
  if (result.needsConfirm === "empty" && !confirmEmpty) {
    throw new ApiError(422, "هیچ بخشی در صفحه نمایش داده نمی‌شود. برای انتشار، آن را تأیید کنید.", { issues: [], needsConfirm: "empty" });
  }
  return result.warnings;
}

export async function saveDraft(key: LayoutKey, expectedRev: number, input: unknown, userId: number) {
  const parsed = layoutSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    throw new ApiError(400, issues[0]?.message ?? "دادهٔ صفحه معتبر نیست.", { issues });
  }
  const data = parsed.data;
  const warnings = assertValid(data, "save", await loadLookup());

  return prisma.$transaction((tx) => saveDraftInTransaction(tx, key, expectedRev, data, userId, warnings));
}

export async function saveDraftInTransaction(tx: Tx, key: LayoutKey, expectedRev: number, data: Layout, userId: number, warnings: ReturnType<typeof validateLayout>["warnings"] = [], protectAgentContent = false) {
    const row = await lockForWrite(tx, key, expectedRev, userId);
    const previous = parseStored(row.draft, "draft") ?? defaultFor(key);
    if (protectAgentContent) assertAgentChanges(previous, data);
    const nextIds = new Set(data.content.map((s) => s.props.id));
    const removed = previous.content.map((s, formerIndex) => ({ s, formerIndex })).filter(({ s }) => !nextIds.has(s.props.id));
    if (removed.length) {
      await tx.deletedSection.createMany({
        data: removed.map(({ s, formerIndex }) => ({
          layoutKey: key,
          sectionId: s.props.id,
          item: s as unknown as Prisma.InputJsonValue,
          formerIndex,
          deletedById: userId,
        })),
      });
    }
    const updated = await tx.siteLayout.update({
      where: { key },
      data: { draft: json(data), draftRev: { increment: 1 }, updatedById: userId },
    });
    return { draftRev: updated.draftRev, warnings, deletedSectionIds: removed.map(({ s }) => s.props.id) };
}

export async function publish(key: LayoutKey, expectedRev: number, userId: number, opts: { note?: string; confirmEmpty?: boolean }) {
  const lookup = await loadLookup();
  const result = await prisma.$transaction((tx) => publishInTransaction(tx, key, expectedRev, userId, opts, lookup));
  revalidateHomepage();
  return result;
}

export async function publishInTransaction(tx: Tx, key: LayoutKey, expectedRev: number, userId: number, opts: { note?: string; confirmEmpty?: boolean }, lookup: Lookup, forAgent = false) {
    const row = await lockForWrite(tx, key, expectedRev, userId);
    const data = parseStored(row.draft, "draft");
    if (!data) throw new ApiError(400, "پیش‌نویس معتبر نیست.");
    if (forAgent) {
      const issues = await agentMediaIssues(data);
      if (issues.length) throw new ApiError(400, "رسانهٔ صفحه در دسترس نیست.", { issues });
    }
    assertValid(data, "publish", lookup, opts.confirmEmpty);
    const prev = row.publishedVersionId
      ? await tx.siteLayoutVersion.findUnique({ where: { id: row.publishedVersionId }, select: { data: true } })
      : null;
    const summary = [summarize(prev ? parseStored(prev.data, "published layout") : null, data), opts.note?.trim()].filter(Boolean).join(" — ");
    const version = await tx.siteLayoutVersion.create({
      data: { layoutKey: key, data: json(data), source: "PUBLISH", summary, createdById: userId },
    });
    await tx.siteLayout.update({ where: { key }, data: { publishedVersionId: version.id } });
    return { versionId: version.id, summary };
}

export async function discardDraft(key: LayoutKey, expectedRev: number, userId: number) {
  return prisma.$transaction(async (tx) => {
    const row = await lockForWrite(tx, key, expectedRev, userId);
    const published = row.publishedVersionId
      ? await tx.siteLayoutVersion.findUnique({ where: { id: row.publishedVersionId }, select: { data: true } })
      : null;
    const data = (published && parseStored(published.data, "published layout")) ?? defaultFor(key);
    const updated = await tx.siteLayout.update({ where: { key }, data: { draft: json(data), draftRev: { increment: 1 }, updatedById: userId } });
    return { draftRev: updated.draftRev };
  });
}

export async function listVersions(key: LayoutKey) {
  return prisma.siteLayoutVersion.findMany({
    where: { layoutKey: key },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: RESTORABLE_VERSIONS,
    select: { id: true, source: true, summary: true, createdAt: true, createdById: true, restoredFromId: true },
  });
}

export async function restoreVersion(key: LayoutKey, versionId: number, expectedRev: number, userId: number) {
  const restorable = await listVersions(key);
  if (!restorable.some((v) => v.id === versionId)) throw new ApiError(404, "این نسخه قابل بازگردانی نیست.");
  const result = await prisma.$transaction(async (tx) => {
    await lockForWrite(tx, key, expectedRev, userId);
    const source = await tx.siteLayoutVersion.findUniqueOrThrow({ where: { id: versionId } });
    const data = parseStored(source.data, "version");
    if (!data) throw new ApiError(400, "دادهٔ این نسخه معتبر نیست.");
    const version = await tx.siteLayoutVersion.create({
      data: { layoutKey: key, data: json(data), source: "RESTORE", restoredFromId: versionId, summary: "بازگردانی نسخهٔ پیشین", createdById: userId },
    });
    const updated = await tx.siteLayout.update({
      where: { key },
      data: { draft: json(data), draftRev: { increment: 1 }, publishedVersionId: version.id, updatedById: userId },
    });
    return { versionId: version.id, draftRev: updated.draftRev };
  });
  revalidateHomepage();
  return result;
}

export async function listDeleted(key: LayoutKey) {
  const cutoff = new Date(Date.now() - DELETED_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  await prisma.deletedSection.deleteMany({ where: { layoutKey: key, deletedAt: { lt: cutoff } } });
  const rows = await prisma.deletedSection.findMany({ where: { layoutKey: key }, orderBy: { deletedAt: "desc" } });
  return rows.map((r) => {
    const item = r.item as { type?: string; props?: { label?: string } };
    return { id: r.id, sectionId: r.sectionId, type: item.type ?? "", label: item.props?.label ?? "", deletedAt: r.deletedAt, deletedById: r.deletedById };
  });
}

export async function restoreDeleted(key: LayoutKey, id: number, expectedRev: number, userId: number) {
  return prisma.$transaction(async (tx) => {
    const row = await lockForWrite(tx, key, expectedRev, userId);
    const deleted = await tx.deletedSection.findFirst({ where: { id, layoutKey: key } });
    if (!deleted) throw new ApiError(404, "این بخش در فهرست حذف‌شده‌ها نیست.");
    const draft = parseStored(row.draft, "draft") ?? defaultFor(key);
    const candidate = { ...draft, content: [...draft.content] };
    candidate.content.splice(Math.min(deleted.formerIndex, candidate.content.length), 0, deleted.item as never);
    const parsed = layoutSchema.safeParse(candidate);
    if (!parsed.success) throw new ApiError(400, "این بخش با صفحهٔ فعلی سازگار نیست.");
    const check = validateLayout(parsed.data, "save");
    if (check.issues.length) throw new ApiError(400, check.issues[0].message, { issues: check.issues });
    await tx.deletedSection.delete({ where: { id } });
    const updated = await tx.siteLayout.update({ where: { key }, data: { draft: json(parsed.data), draftRev: { increment: 1 }, updatedById: userId } });
    return { draftRev: updated.draftRev };
  });
}

/**
 * Apply a mechanical rewrite to every stored draft (e.g. removing a deleted badge or font).
 * Bumps the revision so an editor holding the old draft gets a conflict instead of writing
 * the stale reference back.
 */
export async function rewriteDrafts(tx: Tx, fn: (data: Layout) => Layout, userId: number) {
  const rows = await tx.siteLayout.findMany();
  for (const row of rows) {
    const data = parseStored(row.draft, "draft");
    if (!data) continue;
    const next = fn(data);
    if (JSON.stringify(next) === JSON.stringify(data)) continue;
    await tx.siteLayout.update({ where: { key: row.key }, data: { draft: json(next), draftRev: { increment: 1 }, updatedById: userId } });
  }
}

export async function getLayoutSnapshot(key: LayoutKey, view: "draft" | "published") {
  return prisma.$transaction(async (tx) => {
    const row = await tx.siteLayout.findUnique({ where: { key } });
    const version = view === "published" && row?.publishedVersionId
      ? await tx.siteLayoutVersion.findUnique({ where: { id: row.publishedVersionId } }) : null;
    const fallback = !row || (view === "published" && !row.publishedVersionId);
    const data = fallback ? defaultFor(key) : parseStored(view === "draft" ? row!.draft : version?.data, "mcp snapshot");
    if (!data) throw new ApiError(503, "محتوای ذخیره‌شده قابل خواندن نیست.");
    return { data, fallback, draftRev: row?.draftRev ?? 0, publishedVersionId: row?.publishedVersionId ?? null };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10000 });
}

function assertAgentChanges(previous: Layout, next: Layout) {
  const code = (data: Layout) => JSON.stringify(data.content.filter((section) => section.type === "Code").sort((a, b) => a.props.id.localeCompare(b.props.id)));
  const addedProtected = next.content.some((section) => NEVER_ADDABLE.has(section.type) && !previous.content.some((old) => old.type === section.type && old.props.id === section.props.id));
  if (code(previous) !== code(next) || addedProtected) throw ApiError.coded(403, "UNSUPPORTED_CONTENT", "این بخش از طریق دستیار قابل تغییر نیست.");
}

async function agentMediaIssues(data: Layout) {
  const issues: Array<{ path: string; message: string }> = [];
  const check = async (url: string, field: string) => {
    let filename: string | null = null;
    try {
      const decoded = decodeURIComponent(url);
      if (!decoded.split("/").includes("..")) {
        if (decoded.startsWith("/api/site-media/")) {
          const name = decoded.slice("/api/site-media/".length);
          if (/^[0-9a-f-]+\.(jpg|png|webp|avif|mp4|webm)$/.test(name)) filename = siteMediaPath(name);
        } else if (decoded.startsWith("/images/") || decoded.startsWith("/videos/")) filename = path.join(process.cwd(), "public", decoded);
      }
      if (filename && (await stat(filename)).isFile()) return;
    } catch { /* Missing or unreadable media is a field issue, not valid content. */ }
    issues.push({ path: field, message: "این رسانه در دسترس نیست؛ فایل معتبر بارگذاری یا انتخاب کنید." });
  };
  const visit = async (value: unknown, field: string): Promise<void> => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { await Promise.all(value.map((item, index) => visit(item, `${field}.${index}`))); return; }
    const object = value as Record<string, unknown>;
    if ((object.kind === "image" || object.kind === "video") && typeof object.url === "string") {
      await check(object.url, `${field}.url`);
      if (typeof object.poster === "string") await check(object.poster, `${field}.poster`);
    }
    await Promise.all(Object.entries(object).map(([key, item]) => visit(item, field ? `${field}.${key}` : key)));
  };
  await visit(data, "");
  return issues;
}

export async function validateAgentDraft(tx: Tx, key: LayoutKey, expectedRev: number, input: unknown, userId: number, mode: "save" | "publish") {
  const row = await tx.siteLayout.findUnique({ where: { key } });
  if ((row?.draftRev ?? 0) !== expectedRev) throw conflict(row?.draftRev ?? 0, row?.updatedAt ?? null, row?.updatedById ?? null);
  const parsed = layoutSchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "دادهٔ صفحه معتبر نیست.");
  assertAgentChanges((row && parseStored(row.draft, "draft")) ?? defaultFor(key), parsed.data);
  const validation = validateLayout(parsed.data, mode, await loadLookup(tx));
  validation.issues.push(...await agentMediaIssues(parsed.data));
  return { data: parsed.data, ...validation };
}

export async function restoreVersionToDraft(tx: Tx, key: LayoutKey, versionId: number, expectedRev: number, userId: number) {
  await lockForWrite(tx, key, expectedRev, userId);
  const restorable = await tx.siteLayoutVersion.findMany({ where: { layoutKey: key }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: RESTORABLE_VERSIONS, select: { id: true } });
  if (!restorable.some((version) => version.id === versionId)) throw new ApiError(404, "این نسخه قابل بازگردانی نیست.");
  const source = await tx.siteLayoutVersion.findUniqueOrThrow({ where: { id: versionId } });
  const data = parseStored(source.data, "version");
  if (!data) throw new ApiError(400, "دادهٔ نسخه معتبر نیست.");
  const mediaIssues = await agentMediaIssues(data);
  if (mediaIssues.length) throw new ApiError(400, "رسانهٔ نسخه در دسترس نیست.", { issues: mediaIssues });
  const warnings = assertValid(data, "save", await loadLookup(tx));
  const result = await saveDraftInTransaction(tx, key, expectedRev, data, userId, warnings, true);
  return { draftRev: result.draftRev, restoredFromId: versionId };
}
