import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Carousel as Root, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, CarouselViewport } from "@ui-sdk/react/carousel";
import { Children, type CSSProperties, type ReactNode } from "react";
import { Icon } from "./icons";
import { Tip } from "./index";
import "./carousel.css";

/** Its children side by side, `show` of them at a time, with a button at each side for the rest. A swipe and the arrow keys move it too. */
export function Carousel({ label, show = 1, children }: { label: string; show?: number; children: ReactNode }) {
  return (
    <Root className="carousel" aria-label={label} slidesPerPage={show} style={{ "--show": show } as CSSProperties}>
      <Tip label="Previous">
        <CarouselPrevious className="ib" aria-label="Previous">
          <Icon name={ArrowLeft01Icon} size={16} />
        </CarouselPrevious>
      </Tip>
      <CarouselViewport className="carousel-view">
        <CarouselContent className="carousel-row">
          {Children.toArray(children).map((child, i) => (
            <CarouselItem key={(child as { key?: string }).key ?? i} className="carousel-item">
              {child}
            </CarouselItem>
          ))}
        </CarouselContent>
      </CarouselViewport>
      <Tip label="Next">
        <CarouselNext className="ib" aria-label="Next">
          <Icon name={ArrowRight01Icon} size={16} />
        </CarouselNext>
      </Tip>
    </Root>
  );
}
