import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, Megaphone, Phone } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { TextMorph } from "@/components/ui/text-morph";
import { cn } from "@/lib/utils";
import storePhoto from "@/public/store/shop-ai-relight.png";
import type { Announcement } from "@/lib/site-layout/schema";
import { styleVars } from "@/lib/site-layout/style-vars";

/* The marquee loops by translating exactly half the track, so one half must
   always cover the widest viewport — otherwise the bar empties out on desktop
   (2 copies = 712px against a 1466px window). Six copies = 2136px covers every
   width the ticker is allowed to take, desktop pill included. */
const TICKER_TEXT_COPIES = Array.from({ length: 6 }, (_, i) => i);

/* The hero's second title line used to be a fixed "تلفن همراه و لوازم جانبی".
   Cycling it through the shop's real category groups states the same breadth
   of range without a longer, more crowded headline. */
const HERO_CATEGORY_WORDS = [
  "تلفن همراه",
  "ساعت هوشمند",
  "هدفون و ایرپاد",
  "شارژر و کابل",
  "پاوربانک",
];

function TelegramGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
    </svg>
  );
}

/* lucide-react ships no brand marks, so the Instagram glyph is drawn here like Telegram's. */
function InstagramGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.75" fill="currentColor" />
    </svg>
  );
}

const ICONS: Record<Announcement["icon"], (() => React.ReactNode) | null> = {
  telegram: TelegramGlyph,
  instagram: InstagramGlyph,
  phone: () => <Phone aria-hidden="true" />,
  megaphone: () => <Megaphone aria-hidden="true" />,
  none: null,
};

/** The announcement bar (spec 049 FR-008). The caller passes only live announcements; the first one shows. */
function Ticker({ announcement }: { announcement: Announcement }) {
  const Icon = ICONS[announcement.icon];
  const external = !!announcement.href && !announcement.href.startsWith("/");
  const body = (
    <>
      {Icon ? <span className="hero-ticker__icon" aria-hidden="true"><Icon /></span> : null}
      <span className="hero-ticker__viewport" aria-hidden="true">
        <span className="hero-ticker__track">
          {TICKER_TEXT_COPIES.map((i) => (
            <span key={i} className="hero-ticker__copy">
              {announcement.text}
            </span>
          ))}
        </span>
      </span>
      {announcement.href ? <ArrowLeft className="hero-ticker__arrow" aria-hidden="true" /> : null}
    </>
  );
  const style = styleVars(announcement.style);
  if (!announcement.href) {
    return <p className="hero-ticker" style={style} aria-label={announcement.text}>{body}</p>;
  }
  return external ? (
    <a href={announcement.href} target="_blank" rel="noopener noreferrer" className="hero-ticker" style={style} aria-label={announcement.text}>
      {body}
    </a>
  ) : (
    <Link href={announcement.href} className="hero-ticker" style={style} aria-label={announcement.text}>
      {body}
    </Link>
  );
}

export function Hero({ announcements }: { announcements: Announcement[] }) {
  const announcement = announcements[0];
  return (
    <section id="top" className="band-paper homepage-hero relative" aria-labelledby="hero-title" data-ground="paper">
      <picture className="homepage-hero__art absolute inset-0 block h-full w-full" aria-hidden="true">
        <source
          media="(max-width: 1023px)"
          srcSet="/images/hero/home-mobile-640.webp 640w, /images/hero/home-mobile-960.webp 941w"
          sizes="100vw"
        />
        <Image
          src="/images/hero/home-desktop.webp"
          alt=""
          fill
          loading="eager"
          fetchPriority="high"
          sizes="100vw"
          className="homepage-hero__image"
        />
      </picture>
      {announcement ? <Ticker announcement={announcement} /> : null}
      <div className="wrap container homepage-hero__inner">
        <div className="homepage-hero__scene" aria-hidden="true" />

        {/* The real shop, not a render (spec 044 US2): the approved interior
            photograph occupies the left column on phones, bleeding to the
            screen edge per the mockup. Desktop keeps its approved artwork. */}
        <figure className="homepage-hero__photo">
          <Image
            src={storePhoto}
            alt="نمای داخل فروشگاه حامی همراه در مشهد"
            fill
            priority
            fetchPriority="high"
            sizes="(max-width: 767px) 100vw, 0px"
            className="homepage-hero__photo-image"
          />
        </figure>

        <div className="homepage-hero__content">
          <span className="eyebrow homepage-hero__eyebrow">
            <span className="homepage-hero__eyebrow-dot" aria-hidden="true" />
            ۲۰ سال اعتماد
          </span>

          <h1 id="hero-title" className="homepage-hero__title">
            <span className="homepage-hero__title-line">حامی همراه،</span>
            <span className="homepage-hero__title-emphasis">
              فروش عمده و تکی
              <br />
              <TextMorph words={HERO_CATEGORY_WORDS} interval={2200} />
            </span>
          </h1>

          <nav className="homepage-hero__actions" aria-label="مسیرهای اصلی">
            <Link
              href="/shop"
              className={cn(buttonVariants({ variant: "oxblood", size: "lg" }), "homepage-hero__action homepage-hero__action--primary")}
            >
              مشاهده محصولات
              <ArrowLeft aria-hidden="true" />
            </Link>
            <Link href="/partners" className="homepage-hero__action homepage-hero__action--secondary lightbeam-cta">
              <span>شروع همکاری</span>
              <ArrowLeft aria-hidden="true" />
            </Link>
          </nav>
        </div>
      </div>
    </section>
  );
}
