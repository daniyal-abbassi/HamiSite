import { Prisma, StockType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { persianIncludes } from "@/lib/persian";
import { isPurchasable } from "@/lib/product-identity";

const productRelations = {
  brand: true,
  mainCategory: true,
  otherCategories: true,
  tags: true,
  images: { orderBy: [{ order: "asc" as const }, { id: "asc" as const }] },
  variants: { orderBy: [{ isDefault: "desc" as const }, { id: "asc" as const }], include: { image: true } },
} satisfies Prisma.ProductInclude;

type BadgeRow = { badgeId: number; badge: { id: number; text: string; textColor: string; bgColor: string; font: string | null; startsAt: Date | null; endsAt: Date | null } };
type ProductRecord = Prisma.ProductGetPayload<{ include: typeof productRelations }> & { badges?: BadgeRow[] };

/**
 * Owner badges (spec 049) are loaded in a separate query that fails soft: if the badge tables
 * are missing (code deployed before `db:push`) or the query errors, products render exactly as
 * before instead of the whole catalogue failing.
 */
async function attachBadges<T extends { id: number }>(records: T[]): Promise<(T & { badges?: BadgeRow[] })[]> {
  if (records.length === 0) return records;
  try {
    const rows = await prisma.productBadge.findMany({
      where: { productId: { in: records.map((r) => r.id) } },
      orderBy: { order: "asc" },
      include: { badge: true },
    });
    const byProduct = new Map<number, BadgeRow[]>();
    for (const row of rows) byProduct.set(row.productId, [...(byProduct.get(row.productId) ?? []), row]);
    return records.map((r) => ({ ...r, badges: byProduct.get(r.id) ?? [] }));
  } catch (error) {
    console.warn("catalog: product badges unavailable", error);
    return records;
  }
}

/** findMany with the standard relations plus badges. */
async function findProducts(args: Omit<Prisma.ProductFindManyArgs, "include">): Promise<ProductRecord[]> {
  return attachBadges(await prisma.product.findMany({ ...args, include: productRelations }));
}

function asNumber(value: Prisma.Decimal | null | undefined): number | null {
  return value == null ? null : value.toNumber();
}

function stockLabel(value: StockType): string {
  return value.toLowerCase();
}

/** Owner badges that are live now (spec 049 FR-039). Additive: they sit beside stock and price, never replace them. */
function activeBadges(product: ProductRecord, now = Date.now()) {
  return (product.badges ?? [])
    .map(({ badge }) => badge)
    .filter((b) => (!b.startsAt || b.startsAt.getTime() <= now) && (!b.endsAt || b.endsAt.getTime() > now))
    .map((b) => ({ id: b.id, text: b.text, textColor: b.textColor, bgColor: b.bgColor, font: b.font }));
}

function serializeProduct(product: ProductRecord, includeVariants: boolean, includeAdminFields = false) {
  const defaultVariant = product.variants.find((variant) => variant.isDefault) ?? product.variants[0];
  const basePrice = asNumber(product.price) ?? 0;
  const price = basePrice > 0 ? basePrice : asNumber(defaultVariant?.price) ?? 0;
  const compareAt = asNumber(product.compareAtPrice);
  const images = product.images.map((image) => ({
    id: image.id,
    url: image.url,
    altText: image.altText ?? product.name,
    isDefault: image.isDefault,
    order: image.order,
  }));
  const variants = includeVariants ? product.variants.map((variant) => {
    const options = variant.options && typeof variant.options === "object" && !Array.isArray(variant.options)
      ? variant.options as Record<string, unknown>
      : {};
    const variantPrice = asNumber(variant.price) ?? price;
    const variantCompareAt = asNumber(variant.compareAtPrice);
    return {
      id: variant.id,
      ...(includeAdminFields ? { imageId: variant.imageId } : {}),
      color: variant.color ?? (typeof options["رنگ"] === "string" ? options["رنگ"] : null),
      storage: variant.storage ?? (typeof options["حافظه"] === "string" ? options["حافظه"] : null),
      options: Object.entries(options).filter((entry): entry is [string, string] => typeof entry[1] === "string").map(([label, value]) => ({ label, value })),
      guarantee: variant.guarantee ?? product.guarantee,
      price: variantPrice,
      compareAtPrice: variantCompareAt != null && variantCompareAt > variantPrice ? variantCompareAt : null,
      stock: variant.stock,
      stockType: stockLabel(variant.stockType),
      ...(includeAdminFields ? { barcode: variant.barcode, productIdentifier: variant.productIdentifier } : {}),
      isDefault: variant.isDefault,
      imageUrl: variant.image?.url ?? null,
      unitPrice: variantPrice,
      matchedTier: null,
      quoted: { quantity: 1, role: "RETAIL", unitPrice: variantPrice, matchedTier: null },
    };
  }) : [];
  const specs = Array.isArray(product.specs) ? product.specs.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Prisma.JsonObject;
    return typeof row.name === "string" && typeof row.value === "string" ? [{ name: row.name, value: row.value }] : [];
  }) : [];

  return {
    id: product.id,
    name: product.name,
    englishName: product.englishName,
    slug: product.slug,
    description: product.description,
    descriptionText: product.descriptionText,
    analysis: product.analysis,
    kind: product.kind,
    isDigital: product.isDigital,
    showPrice: product.showPrice,
    guarantee: product.guarantee,
    batchSize: product.batchSize,
    minOrderQuantity: product.minOrderQuantity,
    maxOrderQuantity: product.maxOrderQuantity,
    seoTitle: product.seoTitle,
    seoDescription: product.seoDescription,
    specialOffer: product.specialOffer,
    specialOfferEnd: product.specialOfferEnd?.toISOString() ?? null,
    available: product.available,
    stock: product.stock,
    stockType: stockLabel(product.stockType),
    brand: product.brand ? { id: product.brand.id, name: product.brand.name, slug: product.brand.slug } : null,
    mainCategory: product.mainCategory ? { id: product.mainCategory.id, name: product.mainCategory.name, slug: product.mainCategory.slug } : null,
    otherCategories: product.otherCategories.map((category) => ({ id: category.id, name: category.name, slug: category.slug })),
    tags: product.tags.map((tag) => tag.value),
    badges: activeBadges(product),
    ...(includeAdminFields ? { badgeIds: (product.badges ?? []).map((b) => b.badgeId) } : {}),
    images,
    specs,
    basePrice: price,
    compareAtPrice: compareAt != null && compareAt > price ? compareAt : null,
    displayPrice: price,
    price,
    variantCount: product.variants.length,
    ...(includeAdminFields ? { costPerItem: asNumber(product.costPerItem) } : {}),
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
    variants,
  };
}

export type CatalogProduct = ReturnType<typeof serializeProduct>;

export type CatalogQuery = {
  q?: string;
  brandId?: number;
  categoryId?: number;
  categorySubtreeId?: number;
  /** Category ids whose products are left out (main or secondary filing). */
  excludeCategoryIds?: number[];
  stockType?: string;
  purchasableOnly?: boolean;
  specialOffer?: boolean;
  minPrice?: number;
  maxPrice?: number;
  sort?: "newest" | "price-asc" | "price-desc" | "special";
  includeVariants?: boolean;
  page: number;
  pageSize: number;
};

function prismaStockType(value: string): StockType | undefined {
  const match = Object.values(StockType).find((item) => stockLabel(item) === value);
  return match;
}

function productPrice(record: { price: Prisma.Decimal; variants: { isDefault: boolean; price: Prisma.Decimal }[] }): number {
  const price = asNumber(record.price) ?? 0;
  if (price > 0) return price;
  const defaultVariant = record.variants.find((variant) => variant.isDefault) ?? record.variants[0];
  return asNumber(defaultVariant?.price) ?? 0;
}

export async function queryProducts(input: CatalogQuery, { includeAdminFields = false }: { includeAdminFields?: boolean } = {}) {
  const where: Prisma.ProductWhereInput = {};
  if (input.brandId != null) where.brandId = input.brandId;
  if (input.purchasableOnly) where.available = true;
  if (input.stockType) {
    const stock = prismaStockType(input.stockType);
    if (stock) where.stockType = stock;
  }
  if (input.specialOffer != null) where.specialOffer = input.specialOffer;
  if (input.categoryId != null) {
    where.OR = [
      { mainCategoryId: input.categoryId },
      { otherCategories: { some: { id: input.categoryId } } },
    ];
  }
  if (input.categorySubtreeId != null) {
    const ids = await descendantCategoryIds(input.categorySubtreeId);
    where.AND = [{ OR: [{ mainCategoryId: { in: [...ids] } }, { otherCategories: { some: { id: { in: [...ids] } } } }] }];
  }
  if (input.excludeCategoryIds?.length) {
    const ids = input.excludeCategoryIds;
    where.NOT = { OR: [{ mainCategoryId: { in: ids } }, { otherCategories: { some: { id: { in: ids } } } }] };
  }

  const start = Math.max(0, (input.page - 1) * input.pageSize);
  const needsPrice = input.minPrice != null || input.maxPrice != null || input.sort === "price-asc" || input.sort === "price-desc";
  const orderBy: Prisma.ProductOrderByWithRelationInput[] = input.sort === "newest"
    ? [{ createdAt: "desc" }, { id: "desc" }]
    : input.sort === "special"
      ? [{ specialOffer: "desc" }, { updatedAt: "desc" }, { id: "asc" }]
      : [{ available: "desc" }, { specialOffer: "desc" }, { updatedAt: "desc" }, { id: "asc" }];

  if (!input.q && !needsPrice) {
    const [total, records] = await Promise.all([
      prisma.product.count({ where }),
      findProducts({ where, orderBy, skip: start, take: input.pageSize }),
    ]);
    return { data: records.map((record) => serializeProduct(record, input.includeVariants ?? true, includeAdminFields)), total };
  }

  // Folded Persian search and variant-derived prices cannot be expressed by the
  // current product columns. Scan only scalar candidates, then hydrate one page.
  const candidates = await prisma.product.findMany({
    where,
    select: {
      id: true, name: true, englishName: true, slug: true, price: true,
      available: true, specialOffer: true, createdAt: true, updatedAt: true,
      variants: needsPrice ? { select: { price: true, isDefault: true }, orderBy: [{ isDefault: "desc" }, { id: "asc" }] } : false,
    },
    orderBy: { id: "asc" },
  });
  let filtered = candidates.filter((product) => !input.q || [product.name, product.englishName, product.slug]
    .some((value) => value && persianIncludes(value, input.q!)));
  if (input.minPrice != null || input.maxPrice != null) {
    filtered = filtered.filter((product) => {
      const price = productPrice(product);
      return price > 0 && (input.minPrice == null || price >= input.minPrice) && (input.maxPrice == null || price <= input.maxPrice);
    });
  }

  const compareRecency = (a: typeof filtered[number], b: typeof filtered[number]) => b.updatedAt.getTime() - a.updatedAt.getTime();
  const compareCreatedAt = (a: typeof filtered[number], b: typeof filtered[number]) =>
    b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id;
  if (input.sort === "newest") filtered.sort(compareCreatedAt);
  else if (input.sort === "special") filtered.sort((a, b) => Number(b.specialOffer) - Number(a.specialOffer) || compareRecency(a, b));
  else if (input.sort === "price-asc" || input.sort === "price-desc") {
    const direction = input.sort === "price-asc" ? 1 : -1;
    filtered.sort((a, b) => {
      const pa = productPrice(a), pb = productPrice(b);
      if (pa <= 0 && pb > 0) return 1;
      if (pb <= 0 && pa > 0) return -1;
      return (pa - pb) * direction;
    });
  } else {
    filtered.sort((a, b) => Number(b.available) - Number(a.available) || Number(b.specialOffer) - Number(a.specialOffer) || compareRecency(a, b));
  }

  const total = filtered.length;
  const ids = filtered.slice(start, start + input.pageSize).map((product) => product.id);
  if (ids.length === 0) return { data: [], total };
  const records = await findProducts({ where: { id: { in: ids } } });
  const byId = new Map(records.map((record) => [record.id, record]));
  return { data: ids.flatMap((id) => {
    const record = byId.get(id);
    return record ? [serializeProduct(record, input.includeVariants ?? true, includeAdminFields)] : [];
  }), total };
}

/** Provenance remains in PostgreSQL so the UI can state the source snapshot's age honestly. */
export async function catalogGeneratedAt(): Promise<string | null> {
  const row = await prisma.catalogImportMetadata.findUnique({ where: { id: 1 }, select: { sourceGeneratedAt: true } });
  return row?.sourceGeneratedAt?.toISOString() ?? null;
}

export async function findProductBySlug(slug: string, { includeAdminFields = false }: { includeAdminFields?: boolean } = {}) {
  const decoded = decodeURIComponent(slug);
  const product = await prisma.product.findUnique({ where: { slug: decoded }, include: productRelations });
  if (!product) return null;
  const [withBadges] = await attachBadges([product]);
  return serializeProduct(withBadges, true, includeAdminFields);
}

/** A reduction under 3% reads as noise, not an offer; the shelf must not sell on it. */
export const MIN_MEANINGFUL_DISCOUNT = 0.03;

function hasPriceReduction(price: number | null | undefined, compareAtPrice: number | null | undefined) {
  return price != null && price > 0 && compareAtPrice != null && compareAtPrice > price
    && (compareAtPrice - price) / compareAtPrice >= MIN_MEANINGFUL_DISCOUNT;
}

export type DiscountedRailProduct = CatalogProduct & { initialVariantId?: number };

/**
 * Deep query projection: retrieves the top purchasable products with active price reductions,
 * computing variant-level eligibility and ranking by highest discount rate in one cohesive module.
 */
/** A product whose default photo is one of the studio shots, not an old catalogue mirror. */
export function hasStudioPhoto(product: { images: Array<{ url: string; isDefault: boolean }> }) {
  const primary = product.images.find((image) => image.isDefault) ?? product.images[0];
  return primary?.url.startsWith("/images/products/") ?? false;
}

export async function queryDiscountedRailProducts(limit = 5): Promise<DiscountedRailProduct[]> {
  const records = await findProducts({
    where: { available: true },
    orderBy: [{ specialOffer: "desc" }, { updatedAt: "desc" }, { id: "asc" }],
  });

  const products = records.map((record) => serializeProduct(record, true));

  const candidates = products.flatMap((product) => {
    if (product.variants?.length) {
      const eligibleVariants = product.variants.filter((variant) =>
        isPurchasable({ available: product.available, stockType: variant.stockType })
        && !(variant.stockType === "limited" && variant.stock <= 0)
        && hasPriceReduction(variant.price, variant.compareAtPrice),
      );
      if (!eligibleVariants.length) return [];
      const featuredVariant = eligibleVariants.reduce((best, variant) => {
        const bestRate = (best.compareAtPrice! - best.price) / best.compareAtPrice!;
        const rate = (variant.compareAtPrice! - variant.price) / variant.compareAtPrice!;
        return rate > bestRate ? variant : best;
      });
      const rate = (featuredVariant.compareAtPrice! - featuredVariant.price) / featuredVariant.compareAtPrice!;
      return [{ product: { ...product, initialVariantId: featuredVariant.id }, rate }];
    }

    if (!isPurchasable(product) || !hasPriceReduction(product.displayPrice, product.compareAtPrice)) {
      return [];
    }
    const rate = (product.compareAtPrice! - product.displayPrice) / product.compareAtPrice!;
    return [{ product, rate }];
  });

  return candidates
    .sort((a, b) => Number(hasStudioPhoto(b.product)) - Number(hasStudioPhoto(a.product)) || b.rate - a.rate)
    .slice(0, limit)
    .map(({ product }) => product);
}

/**
 * Read every currently available product in the offer comparator's order.
 * @deprecated Prefer queryDiscountedRailProducts(limit) which encapsulates variant discount ranking.
 */
export async function availableProductsForDiscountRail(): Promise<CatalogProduct[]> {
  const records = await findProducts({
    where: { available: true },
    orderBy: [{ specialOffer: "desc" }, { updatedAt: "desc" }, { id: "asc" }],
  });
  return records.map((record) => serializeProduct(record, true));
}

export async function findProductSlugById(id: number) {
  return (await prisma.product.findUnique({ where: { id }, select: { slug: true } }))?.slug ?? null;
}

/** Every product with its kind, which the serialized shape does not carry. */
export async function productsWithKind() {
  const records = await findProducts({});
  return records.map((record) => ({ kind: record.kind, product: serializeProduct(record, true) }));
}

export async function countProductsByKind(): Promise<Record<string, number>> {
  const groups = await prisma.product.groupBy({ by: ["kind"], _count: { _all: true } });
  return Object.fromEntries(groups.map((group) => [group.kind ?? "(none)", group._count._all]));
}

export async function relatedProducts(productId: number, limit = 8): Promise<Array<{ product: CatalogProduct; reason: "same-brand" | "same-category" }>> {
  const source = await prisma.product.findUnique({ where: { id: productId }, select: { brandId: true, mainCategoryId: true, otherCategories: { select: { id: true } } } });
  if (!source) return [];
  const categoryIds = [source.mainCategoryId, ...source.otherCategories.map((category) => category.id)].filter((id): id is number => id != null);
  const records = await findProducts({
    where: { id: { not: productId }, OR: [
      ...(source.brandId == null ? [] : [{ brandId: source.brandId }]),
      ...(categoryIds.length ? [{ mainCategoryId: { in: categoryIds } }, { otherCategories: { some: { id: { in: categoryIds } } } }] : []),
    ] } });
  const rank = (a: ProductRecord, b: ProductRecord) => Number(b.available) - Number(a.available) || Number(b.specialOffer) - Number(a.specialOffer) || b.updatedAt.getTime() - a.updatedAt.getTime();
  const sameBrand = records.filter((record) => source.brandId != null && record.brandId === source.brandId).sort(rank);
  const sameBrandIds = new Set(sameBrand.map((record) => record.id));
  const sameCategory = records.filter((record) => !sameBrandIds.has(record.id)).sort(rank);
  return [...sameBrand, ...sameCategory].map((record) => ({
    product: serializeProduct(record, false),
    reason: record.brandId != null && record.brandId === source.brandId ? "same-brand" as const : "same-category" as const,
  })).slice(0, limit);
}

export async function listBrands() {
  const rows = await prisma.brand.findMany({
    where: { products: { some: {} } },
    include: { _count: { select: { products: true } } },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  });
  return rows.map((brand) => ({
    id: brand.id, name: brand.name, slug: brand.slug, imageUrl: brand.imageUrl,
    imageAlt: brand.imageAlt, iconUrl: brand.iconUrl, seoTitle: brand.seoTitle,
    seoDescription: brand.seoDescription, productCount: brand._count.products,
    updatedAt: brand.updatedAt,
  }));
}

export async function descendantCategoryIds(id: number): Promise<Set<number>> {
  const categories = await prisma.category.findMany({ select: { id: true, parentId: true } });
  const children = new Map<number, number[]>();
  for (const category of categories) {
    if (category.parentId == null) continue;
    const siblings = children.get(category.parentId) ?? [];
    siblings.push(category.id);
    children.set(category.parentId, siblings);
  }
  const seen = new Set([id]);
  const queue = [id];
  while (queue.length) for (const child of children.get(queue.shift()!) ?? []) {
    if (!seen.has(child)) { seen.add(child); queue.push(child); }
  }
  return seen;
}

export async function categorySubtreeCounts(): Promise<Map<number, number>> {
  const [categories, products] = await Promise.all([
    prisma.category.findMany({ select: { id: true, parentId: true } }),
    prisma.product.findMany({ select: { mainCategoryId: true, otherCategories: { select: { id: true } } } }),
  ]);
  const children = new Map<number, number[]>();
  for (const category of categories) if (category.parentId != null) {
    const siblings = children.get(category.parentId) ?? [];
    siblings.push(category.id); children.set(category.parentId, siblings);
  }
  return new Map(categories.map((category) => {
    const ids = new Set([category.id]);
    const queue = [category.id];
    while (queue.length) for (const child of children.get(queue.shift()!) ?? []) if (!ids.has(child)) { ids.add(child); queue.push(child); }
    const count = products.filter((product) => (product.mainCategoryId != null && ids.has(product.mainCategoryId)) || product.otherCategories.some((item) => ids.has(item.id))).length;
    return [category.id, count];
  }));
}

export async function listCategories() {
  const rows = await prisma.category.findMany({ orderBy: [{ order: "asc" }, { name: "asc" }] });
  return rows.map((category) => ({
    id: category.id, name: category.name, slug: category.slug, parentId: category.parentId,
    level: category.level, description: category.description, imageUrl: category.imageUrl,
    imageAlt: category.imageAlt, iconUrl: category.iconUrl, updatedAt: category.updatedAt,
  }));
}
