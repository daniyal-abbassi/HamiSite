import { Suspense, type ReactNode } from "react";
import type { Config } from "@puckeditor/core";
import { Hero } from "@/components/home/Hero";
import { FeaturedProducts } from "@/components/home/FeaturedProducts";
import { DiscountedProducts } from "@/components/home/DiscountedProducts";
import { AssemblyBand } from "@/components/home/AssemblyBand";
import { BlackFridayHeroVideo } from "@/components/home/BlackFridayHeroVideo";
import { BlackFridayBanner } from "@/components/home/BlackFridayBanner";
import { BrandFilm } from "@/components/home/BrandFilm";
import { BrandShowcase } from "@/components/home/BrandShowcase";
import { CategoryHub } from "@/components/home/CategoryHub";
import { HomeRailSkeleton } from "@/components/home/HomeRailSkeleton";
import { SectionFrame } from "@/components/sections/SectionFrame";
import { BannersSection } from "@/components/sections/BannersSection";
import { ImageSection } from "@/components/sections/ImageSection";
import { CodeSection } from "@/components/sections/CodeSection";
import { SectionBadges } from "@/components/sections/SectionBadges";
import { discountedProductsRail, homepageProductsRail } from "@/lib/home-rails-db";
import { guarded } from "./guarded";
import type { SectionOf, SectionType } from "./schema";
import type { RenderContext } from "./render-context";

/**
 * Storefront Puck config (spec 049, research R1): server-safe renders only. Interactive parts
 * (carousel, countdown, schedule gate, code frame) are separate "use client" files.
 * `metadata` carries the render context (badges, layout key, draft flag) from the page.
 */

const FeaturedProductsSection = () =>
  guarded("featured rail", async () => <FeaturedProducts products={await homepageProductsRail()} />);

const DiscountedProductsSection = () =>
  guarded("discounted rail", async () => {
    const products = await discountedProductsRail();
    return products.length === 0 ? null : <DiscountedProducts products={products} />;
  });

const CategoryHubSection = () => guarded("category hub", () => CategoryHub());
const BrandShowcaseSection = () => guarded("brand showcase", () => BrandShowcase());

type Props<T extends SectionType> = SectionOf<T>["props"] & { puck?: { metadata?: RenderContext } };

function frame<T extends SectionType>(props: Props<T>, children: ReactNode) {
  const ctx = props.puck?.metadata;
  const badges = ctx ? <SectionBadges ids={props.badgeIds} ctx={ctx} /> : null;
  return (
    <SectionFrame {...props} badges={props.badgeIds.length ? badges : undefined}>
      {children}
    </SectionFrame>
  );
}

const builtin = <T extends SectionType>(render: (props: Props<T>) => ReactNode) => ({
  // Puck types render props loosely; the data was parsed by layoutSchema before reaching Render.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render: (raw: any) => frame(raw as Props<T>, render(raw as Props<T>)),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const serverConfig: Config<any> = {
  components: {
    Hero: builtin<"Hero">((p) => <Hero announcements={p.announcements} />),
    LegacyBlackFridayVideo: builtin(() => <BlackFridayHeroVideo />),
    LegacyBlackFriday: builtin(() => <BlackFridayBanner />),
    FeaturedProducts: builtin(() => (
      <Suspense fallback={<HomeRailSkeleton />}>
        <FeaturedProductsSection />
      </Suspense>
    )),
    BrandFilm: builtin(() => <BrandFilm />),
    DiscountedProducts: builtin(() => (
      <Suspense fallback={null}>
        <DiscountedProductsSection />
      </Suspense>
    )),
    CategoryHub: builtin(() => (
      <Suspense fallback={null}>
        <CategoryHubSection />
      </Suspense>
    )),
    BrandShowcase: builtin(() => (
      <Suspense fallback={null}>
        <BrandShowcaseSection />
      </Suspense>
    )),
    AssemblyBand: builtin(() => <AssemblyBand />),
    Banners: builtin<"Banners">((p) => <BannersSection section={p} ctx={p.puck?.metadata} />),
    Image: builtin<"Image">((p) => <ImageSection section={p} />),
    Code: builtin<"Code">((p) => <CodeSection id={p.id} label={p.label} height={p.height} maxHeight={p.maxHeight} draft={!!p.puck?.metadata?.draft} />),
  },
};
