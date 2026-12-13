import { cn } from "cn";
import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Carousel,
  type CarouselApi,
  CarouselContent,
  CarouselDots,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  CarouselThumbnail,
  CarouselThumbnails,
} from "@/components/ui/carousel";

const SLIDES = [
  { title: "Front", tone: "bg-primary-soft text-primary-soft-foreground" },
  { title: "Side", tone: "bg-success-soft text-success-soft-foreground" },
  { title: "Back", tone: "bg-warning-soft text-warning-soft-foreground" },
  { title: "Top", tone: "bg-danger-soft text-danger-soft-foreground" },
  { title: "Detail", tone: "bg-default text-default-foreground" },
  { title: "Sole", tone: "bg-surface-tertiary text-foreground" },
] as const;

const CARDS = [1, 2, 3, 4, 5, 6] as const;

function Slide({ index, className }: { index: number; className?: string }) {
  const slide = SLIDES[index % SLIDES.length];
  return (
    <div
      className={cn(
        "flex aspect-square items-center justify-center rounded-3xl text-2xl font-semibold",
        slide?.tone,
        className,
      )}
    >
      {slide?.title}
    </div>
  );
}

function NumberCard({ n }: { n: number }) {
  return (
    <div className="flex aspect-square items-center justify-center rounded-3xl bg-surface text-2xl font-semibold shadow-surface">
      {n}
    </div>
  );
}

function ApiAccess() {
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!api) {
      return;
    }
    const update = () => {
      setCount(api.scrollSnapList().length);
      setCurrent(api.selectedScrollSnap() + 1);
    };
    update();
    api.on("select", update);
    api.on("reInit", update);
    return () => {
      api.off("select", update);
      api.off("reInit", update);
    };
  }, [api]);

  return (
    <div className="flex w-full max-w-xs flex-col items-center gap-4">
      <Carousel setApi={setApi} className="w-full">
        <CarouselContent>
          {SLIDES.map((slide, index) => (
            <CarouselItem key={slide.title}>
              <NumberCard n={index + 1} />
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
      <p className="text-muted-foreground text-sm tabular-nums">
        Slide {current} of {count}
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="tertiary" onClick={() => api?.scrollTo(0)}>
          First
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          onClick={() => api?.scrollTo(count - 1)}
        >
          Last
        </Button>
      </div>
    </div>
  );
}

function Autoplay() {
  const [api, setApi] = useState<CarouselApi>();

  useEffect(() => {
    if (!api) {
      return;
    }
    const id = window.setInterval(() => api.scrollNext(), 2000);
    return () => window.clearInterval(id);
  }, [api]);

  return (
    <Carousel setApi={setApi} opts={{ loop: true }} className="w-full max-w-xs">
      <CarouselContent>
        {SLIDES.map((slide, index) => (
          <CarouselItem key={slide.title}>
            <Slide index={index} />
          </CarouselItem>
        ))}
      </CarouselContent>
      <CarouselDots />
    </Carousel>
  );
}

export const stories: StoryFile = {
  description:
    "Browse a collection of slides with arrows, dots, and thumbnails. Built on Embla.",
  stories: [
    {
      name: "Default",
      description: "Arrows inside the slide, dots, and thumbnails.",
      render: () => (
        <Carousel className="w-full max-w-sm">
          <CarouselContent>
            {SLIDES.map((slide, index) => (
              <CarouselItem key={slide.title}>
                <Slide index={index} />
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious />
          <CarouselNext />
          <CarouselDots />
          <CarouselThumbnails>
            {SLIDES.map((slide, index) => (
              <CarouselThumbnail key={slide.title} index={index}>
                <Slide index={index} className="rounded-none text-xs" />
              </CarouselThumbnail>
            ))}
          </CarouselThumbnails>
        </Carousel>
      ),
    },
    {
      name: "Modal type",
      description: "Arrows sit outside the content, for focused viewing.",
      render: () => (
        <Carousel type="modal" className="w-full max-w-64">
          <CarouselContent>
            {SLIDES.map((slide, index) => (
              <CarouselItem key={slide.title}>
                <Slide index={index} className="aspect-4/3" />
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious />
          <CarouselNext />
          <CarouselThumbnails className="w-max max-w-[calc(100vw-4rem)] justify-self-center">
            {SLIDES.map((slide, index) => (
              <CarouselThumbnail key={slide.title} index={index}>
                <Slide index={index} className="rounded-none text-xs" />
              </CarouselThumbnail>
            ))}
          </CarouselThumbnails>
        </Carousel>
      ),
    },
    {
      name: "Multiple slides",
      description: "Use `basis-*` on the items to show several per view.",
      render: () => (
        <Carousel className="w-full max-w-sm">
          <CarouselContent className="-ml-2">
            {CARDS.map((n) => (
              <CarouselItem key={n} className="basis-1/3 pl-2">
                <NumberCard n={n} />
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious />
          <CarouselNext />
        </Carousel>
      ),
    },
    {
      name: "Infinite loop",
      description: "`opts={{ loop: true }}` keeps the arrows enabled.",
      render: () => (
        <Carousel opts={{ loop: true }} className="w-full max-w-xs">
          <CarouselContent>
            {SLIDES.map((slide, index) => (
              <CarouselItem key={slide.title}>
                <Slide index={index} />
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious />
          <CarouselNext />
          <CarouselDots />
        </Carousel>
      ),
    },
    {
      name: "Autoplay",
      description: "Advances every two seconds through the Embla API.",
      render: Autoplay,
    },
    {
      name: "API access",
      description: "`setApi` gives you the Embla instance.",
      render: ApiAccess,
    },
    {
      name: "Vertical",
      render: () => (
        <Carousel orientation="vertical" className="w-full max-w-xs">
          <CarouselContent className="-mt-2 h-56">
            {SLIDES.map((slide, index) => (
              <CarouselItem key={slide.title} className="basis-1/2 pt-2">
                <Slide index={index} className="aspect-auto h-full" />
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious />
          <CarouselNext />
        </Carousel>
      ),
    },
  ],
};
