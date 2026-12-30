import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Carousel as Root, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, CarouselViewport } from "@ui-sdk/react/carousel";
import { Children, type CSSProperties, type ReactNode } from "react";
import { cx } from "./cx";
import { Glass } from "./glass";
import { Icon } from "./icons";
import { Tip } from "./tip";
import "./glass-bar.css";
import "./carousel.css";

/**
 * Its children side by side, `show` of them at a time, with a button at each side for the rest. A swipe and the arrow keys move it too.
 * One at a time on a narrow page, as on a phone, is narrower than its row and has no buttons: the next one shows at the edge, for a finger to swipe to.
 * `start`: which child it opens at, by its place (0 is the first), such as the one picked. `large`: one big card at a time, as wide as the column, with the buttons on glass over its edges.
 * `at` and `onAt`: which one it is at, where that is kept outside, as for their names under it.
 */
export function Carousel({ label, show = 1, start = 0, at, onAt, large, children }: { label: string; show?: number; start?: number; at?: number; onAt?: (at: number) => void; large?: boolean; children: ReactNode }) {
  const many = large ? 1 : show;
  const step = (name: string, Part: typeof CarouselNext, icon: typeof ArrowLeft01Icon) => {
    const button = (
      <Tip label={name}>
        <Part className={large ? undefined : "ib"} aria-label={name}>
          <Icon name={icon} size={large ? 20 : 16} />
        </Part>
      </Tip>
    );
    return large ? (
      <Glass live className="glass-btn is-round">
        {button}
      </Glass>
    ) : (
      button
    );
  };
  return (
    <Root className={cx("carousel", large && "is-large", !large && show === 1 && "is-one")} aria-label={label} slidesPerPage={many} defaultPage={Math.floor(start / many) + 1} page={at === undefined ? undefined : Math.floor(at / many) + 1} onPageChange={(page) => onAt?.((page - 1) * many)} style={large ? undefined : ({ "--show": show } as CSSProperties)}>
      {step("Previous", CarouselPrevious, ArrowLeft01Icon)}
      <CarouselViewport className="carousel-view">
        <CarouselContent className="carousel-row">
          {Children.toArray(children).map((child, i) => (
            <CarouselItem key={(child as { key?: string }).key ?? i} className="carousel-item">
              {child}
            </CarouselItem>
          ))}
        </CarouselContent>
      </CarouselViewport>
      {step("Next", CarouselNext, ArrowRight01Icon)}
    </Root>
  );
}
