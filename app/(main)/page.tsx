import { Render } from "@puckeditor/core";
import { pageMetadata } from "@/lib/seo-metadata";
import { serverConfig } from "@/lib/site-layout/puck-config.server";
import { loadPageRender } from "@/lib/site-layout/page-data";
import { PreviewBar } from "@/components/sections/PreviewBar";
import "./home.css";

export const metadata = pageMetadata({
  title: "فروشگاه موبایل و لوازم جانبی در مشهد",
  description: "خرید موبایل، ساعت هوشمند و لوازم جانبی از حامی همراه در مشهد؛ فروش حضوری و آنلاین، پشتیبانی خرید خرد و همکاری عمده با فروشگاه‌ها.",
  path: "/",
});

// Keep the homepage fast and statically served while refreshing catalogue-backed
// sections shortly after an import or an inventory change. Publishing a layout
// (spec 049) revalidates "/" immediately; schedules are picked up within this window.
export const revalidate = 60;

/** The homepage is the owner's managed layout (spec 049): sections come from data, not from this file. */
export default async function HomePage() {
  const { data, ctx, fontCss, draft } = await loadPageRender("home");
  return (
    <>
      {fontCss ? <style>{fontCss}</style> : null}
      <Render config={serverConfig} data={data} metadata={ctx} />
      {draft ? <PreviewBar /> : null}
    </>
  );
}
