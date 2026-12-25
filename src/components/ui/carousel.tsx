"use client";

import { cn } from "cn";
import useEmblaCarousel, {
  type UseEmblaCarouselType,
} from "embla-carousel-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import { Button } from "@/components/ui/button";

type CarouselApi = UseEmblaCarouselType[1];
type UseCarouselParameters = Parameters<typeof useEmblaCarousel>;
type CarouselOptions = UseCarouselParameters[0];
type CarouselPlugin = UseCarouselParameters[1];

type CarouselProps = {
  opts?: CarouselOptions;
  plugins?: CarouselPlugin;
  orientation?: "horizontal" | "vertical";
  /**
   * HeroUI layout: `in-place` puts the arrows inside the slide, `modal` puts
   * them outside it (for focused, overlay-style viewing).
   */
  type?: "in-place" | "modal";
  setApi?: (api: CarouselApi) => void;
};

type CarouselContextProps = {
  carouselRef: ReturnType<typeof useEmblaCarousel>[0];
  api: ReturnType<typeof useEmblaCarousel>[1];
  scrollPrev: () => void;
  scrollNext: () => void;
  canScrollPrev: boolean;
  canScrollNext: boolean;
  selectedIndex: number;
  scrollSnapCount: number;
  scrollTo: (index: number) => void;
} & CarouselProps;

const CarouselContext = React.createContext<CarouselContextProps | null>(null);

function useCarousel() {
  const context = React.useContext(CarouselContext);

  if (!context) {
    throw new Error("useCarousel must be used within a <Carousel />");
  }

  return context;
}

function Carousel({
  orientation = "horizontal",
  type = "in-place",
  opts,
  setApi,
  plugins,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & CarouselProps) {
  const [carouselRef, api] = useEmblaCarousel(
    {
      ...opts,
      axis: orientation === "horizontal" ? "x" : "y",
    },
    plugins,
  );
  const [canScrollPrev, setCanScrollPrev] = React.useState(false);
  const [canScrollNext, setCanScrollNext] = React.useState(false);
  const [selectedIndex, setSelectedIndex] = React.useState(0);
  const [scrollSnapCount, setScrollSnapCount] = React.useState(0);

  const onSelect = React.useCallback((api: CarouselApi) => {
    if (!api) return;
    setCanScrollPrev(api.canScrollPrev());
    setCanScrollNext(api.canScrollNext());
    setSelectedIndex(api.selectedScrollSnap());
    setScrollSnapCount(api.scrollSnapList().length);
  }, []);

  const scrollPrev = React.useCallback(() => {
    api?.scrollPrev();
  }, [api]);

  const scrollNext = React.useCallback(() => {
    api?.scrollNext();
  }, [api]);

  const scrollTo = React.useCallback(
    (index: number) => {
      api?.scrollTo(index);
    },
    [api],
  );

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        scrollPrev();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        scrollNext();
      }
    },
    [scrollPrev, scrollNext],
  );

  React.useEffect(() => {
    if (!api || !setApi) return;
    setApi(api);
  }, [api, setApi]);

  React.useEffect(() => {
    if (!api) return;
    onSelect(api);
    api.on("reInit", onSelect);
    api.on("select", onSelect);

    return () => {
      api?.off("reInit", onSelect);
      api?.off("select", onSelect);
    };
  }, [api, onSelect]);

  const t = useTranslations("ui.carousel");

  return (
    <CarouselContext.Provider
      value={{
        carouselRef,
        api: api,
        opts,
        orientation:
          orientation || (opts?.axis === "y" ? "vertical" : "horizontal"),
        type,
        scrollPrev,
        scrollNext,
        scrollTo,
        canScrollPrev,
        canScrollNext,
        selectedIndex,
        scrollSnapCount,
      }}
    >
      {/*
       * A one-column grid: the viewport and both arrows share the first cell,
       * so the arrows center on the slides even when dots or thumbnails follow.
       */}
      <div
        onKeyDownCapture={handleKeyDown}
        className={cn(
          "relative grid grid-cols-1 outline-none focus-visible:focus-ring",
          className,
        )}
        role="region"
        aria-roledescription={t("carousel")}
        data-slot="carousel"
        data-type={type}
        tabIndex={0}
        {...props}
      >
        {children}
      </div>
    </CarouselContext.Provider>
  );
}

function CarouselContent({ className, ...props }: React.ComponentProps<"div">) {
  const { carouselRef, orientation } = useCarousel();

  return (
    <div
      ref={carouselRef}
      className="col-start-1 row-start-1 min-w-0 overflow-hidden"
      data-slot="carousel-content"
    >
      <div
        className={cn(
          "flex",
          orientation === "horizontal" ? "-ml-4" : "-mt-4 flex-col",
          className,
        )}
        {...props}
      />
    </div>
  );
}

function CarouselItem({ className, ...props }: React.ComponentProps<"div">) {
  const { orientation } = useCarousel();
  const t = useTranslations("ui.carousel");

  return (
    <div
      role="group"
      aria-roledescription={t("slide")}
      data-slot="carousel-item"
      className={cn(
        "relative min-w-0 shrink-0 grow-0 basis-full",
        orientation === "horizontal" ? "pl-4" : "pt-4",
        className,
      )}
      {...props}
    />
  );
}

// HeroUI: tertiary, small, icon-only arrows. In place they sit 20px inside
// the slide edge; in the modal type they sit 60px outside it.
const carouselArrowClassName =
  "z-10 col-start-1 row-start-1 touch-manipulation rtl:[&_svg]:-scale-x-100";

function carouselArrowPosition(
  orientation: CarouselProps["orientation"],
  type: CarouselProps["type"],
  edge: "start" | "end",
) {
  if (orientation === "vertical") {
    if (type === "modal") {
      return edge === "start"
        ? "-mt-15 rotate-90 self-start justify-self-center"
        : "-mb-15 rotate-90 self-end justify-self-center";
    }
    return edge === "start"
      ? "mt-5 rotate-90 self-start justify-self-center"
      : "mb-5 rotate-90 self-end justify-self-center";
  }
  if (edge === "start") {
    return type === "modal"
      ? "self-center justify-self-start -ms-15"
      : "self-center justify-self-start ms-5";
  }
  return type === "modal"
    ? "self-center justify-self-end -me-15"
    : "self-center justify-self-end me-5";
}

function CarouselPrevious({
  className,
  variant = "tertiary",
  size = "icon-sm",
  ...props
}: React.ComponentProps<typeof Button>) {
  const { orientation, type, scrollPrev, canScrollPrev } = useCarousel();
  const t = useTranslations("ui.carousel");

  return (
    <Button
      data-slot="carousel-previous"
      variant={variant}
      size={size}
      className={cn(
        carouselArrowClassName,
        carouselArrowPosition(orientation, type, "start"),
        className,
      )}
      disabled={!canScrollPrev}
      onClick={scrollPrev}
      {...props}
    >
      <ChevronLeftIcon />
      <span className="sr-only">{t("previous")}</span>
    </Button>
  );
}

function CarouselNext({
  className,
  variant = "tertiary",
  size = "icon-sm",
  ...props
}: React.ComponentProps<typeof Button>) {
  const { orientation, type, scrollNext, canScrollNext } = useCarousel();
  const t = useTranslations("ui.carousel");

  return (
    <Button
      data-slot="carousel-next"
      variant={variant}
      size={size}
      className={cn(
        carouselArrowClassName,
        carouselArrowPosition(orientation, type, "end"),
        className,
      )}
      disabled={!canScrollNext}
      onClick={scrollNext}
      {...props}
    >
      <ChevronRightIcon />
      <span className="sr-only">{t("next")}</span>
    </Button>
  );
}

// HeroUI dots: 8px, default fill, primary when selected. Hidden with one snap.
function CarouselDots({ className, ...props }: React.ComponentProps<"div">) {
  const { scrollSnapCount, selectedIndex, scrollTo } = useCarousel();
  const t = useTranslations("ui.carousel");

  if (scrollSnapCount <= 1) {
    return null;
  }

  return (
    <div
      role="tablist"
      aria-label={t("indicators")}
      data-slot="carousel-dots"
      className={cn("mt-4 flex items-center justify-center gap-2", className)}
      {...props}
    >
      {Array.from({ length: scrollSnapCount }, (_, index) => (
        <button
          // Snap points have no identity beyond their position.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          key={index}
          type="button"
          role="tab"
          aria-selected={index === selectedIndex}
          aria-label={t("goTo", { slide: index + 1 })}
          data-slot="carousel-dot"
          data-selected={index === selectedIndex ? "true" : undefined}
          className="size-2 rounded-full bg-default outline-none no-highlight [transition:background-color_200ms] hover:bg-default-hover focus-visible:focus-ring data-selected:bg-primary motion-reduce:transition-none"
          onClick={() => scrollTo(index)}
        />
      ))}
    </div>
  );
}

function CarouselThumbnails({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const t = useTranslations("ui.carousel");
  return (
    <div
      role="tablist"
      aria-label={t("thumbnails")}
      data-slot="carousel-thumbnails"
      className={cn(
        "-mx-1 mt-4 flex items-center gap-3 overflow-x-auto p-1 scrollbar-none",
        className,
      )}
      {...props}
    />
  );
}

// HeroUI thumbnail: 64px, 16px radius, a 2px primary ring when selected (no
// layout shift), 0.85 opacity on hover, 0.95 scale on press.
function CarouselThumbnail({
  index,
  src,
  alt = "",
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  index: number;
  src?: string;
  alt?: string;
}) {
  const { selectedIndex, scrollTo } = useCarousel();
  const t = useTranslations("ui.carousel");
  const selected = index === selectedIndex;

  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      data-slot="carousel-thumbnail"
      data-selected={selected ? "true" : undefined}
      className={cn(
        "relative size-16 shrink-0 overflow-hidden rounded-2xl outline-none no-highlight [transition:box-shadow_150ms,opacity_150ms,scale_150ms] hover:opacity-85 focus-visible:focus-ring active:scale-95 data-selected:shadow-[0_0_0_2px_var(--primary)] motion-reduce:transition-none",
        className,
      )}
      onClick={() => scrollTo(index)}
      {...props}
    >
      <span className="sr-only">{t("goTo", { slide: index + 1 })}</span>
      {src ? (
        // biome-ignore lint/performance/noImgElement: thumbnails take any URL; next/image needs configured hosts.
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="pointer-events-none absolute inset-0 size-full rounded-2xl object-cover select-none"
        />
      ) : (
        children
      )}
    </button>
  );
}

export {
  Carousel,
  type CarouselApi,
  CarouselContent,
  CarouselDots,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  CarouselThumbnail,
  CarouselThumbnails,
  useCarousel,
};
