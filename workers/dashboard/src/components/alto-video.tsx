import { useState, type CSSProperties } from "react";
import { IconButton } from "./button";
import { Dialog } from "./dialog";
import { Icon, IconSwap } from "./icon";
import { Skeleton, SkeletonReveal } from "./skeleton-reveal";
import { floatBar } from "./looks";
import { clock, useFilm } from "./use-film";
import { ALTO_VIDEO } from "../name";

/**
 * Alto's video (Help's Video, components/help.tsx) alone in a dialog, playing as it opens: the press that opened it lets it play with its sound. Its controls
 * are Alto's own, glass over the picture. Playing, one bar floats at its foot, there
 * while the pointer moved a moment ago or the keyboard is in it. Paused, the bar is gone and one round Play is in the
 * middle.
 */
export function VideoDialog({ onClose }: { onClose: () => void }) {
  const { playing, muted, full, small, at, length, bar, play, toggle, seek, mute, fullScreen, smallWindow, playerProps, videoProps } = useFilm();
  const [ready, setReady] = useState(false);

  return (
    // Alto's video (components/alto-video.tsx, from Help's Video): the video alone, to the dialog's edges, as wide as
    // the window and its height let 16:9 be.
    <Dialog className="video-dialog [&.dialog]:w-[min(960px,100vw_-_32px,(var(--vv-height,100dvh)_-_32px_-_var(--safe-top)_-_var(--safe-bottom))_*_16_/_9)] [&.dialog]:p-0 overflow-hidden" aria-label="Alto, the video" dismissOnBackdrop onClose={onClose}>
      <SkeletonReveal loading={!ready} skeleton={<Skeleton width="100%" height="100%" radius={0} />}>
        <div className="video-player [--video-glass:color-mix(in_srgb,var(--kit-surface)_40%,transparent)] relative grid bg-black [&_video]:block [&_video]:w-full [&_video]:aspect-[16/9] [&:fullscreen_video]:h-full [&:fullscreen_video]:aspect-[auto] [&[data-playing][data-resting]:not(:has(.video-bar:hover,_.video-bar_:focus-visible))]:cursor-none" {...playerProps}>
          <video
            src={ALTO_VIDEO}
            onLoadedData={() => setReady(true)}
            onError={() => setReady(true)}
            {...videoProps}
          />
          {/* Its controls are glass, as the assistant's panel is (.chat-float) and clearer: the picture shows through the bar's
             surface, blurred. Of the two only one is there, and each comes in 150ms and leaves in 80. Paused: the bar
             is gone and Play is in the middle, round, the bar's glass and shadow, its ground the bar's under the
             pointer or the keyboard. */}
          <button ref={play} type="button" className="video-play absolute [-webkit-backdrop-filter:blur(28px)_saturate(1.8)] [backdrop-filter:blur(28px)_saturate(1.8)] [transition:opacity_150ms_ease-out,scale_150ms_ease-out] inset-0 w-16 h-16 m-auto p-0 grid place-items-center border-0 rounded-[50%] outline-none bg-(color:--video-glass) [box-shadow:var(--bar-shadow)] text-foreground cursor-pointer [&:is(:hover,_:focus-visible)]:[background:linear-gradient(var(--bar-hover),var(--bar-hover)),var(--video-glass)] [&&.video-play]:active:[background:linear-gradient(var(--bar-press),var(--bar-press)),var(--video-glass)] [&[inert]]:[scale:0.9] [&[inert]]:opacity-0 [&[inert]]:pointer-events-none [&[inert]]:[transition-duration:80ms] motion-reduce:[transition:none]!" aria-label="Play" inert={playing} onClick={toggle}>
            <Icon name="play" size={24} />
          </button>
          {/* Its controls are glass, as the assistant's panel is (.chat-float) and clearer: the picture shows through the bar's
             surface, blurred. Of the two only one is there, and each comes in 150ms and leaves in 80. Playing: one bar
             floating over the picture's foot as the header's bars float over Home, 8px from its edges. It leaves once
             the pointer has rested or gone off the video (data-resting), with the pointer, unless the pointer is on
             the bar or the keyboard is in it. */}
          <div ref={bar} className={`${floatBar} video-bar absolute [-webkit-backdrop-filter:blur(28px)_saturate(1.8)] [backdrop-filter:blur(28px)_saturate(1.8)] [transition:opacity_150ms_ease-out,scale_150ms_ease-out] [--bar-surface:var(--video-glass)] top-auto right-2 bottom-2 left-2 max-w-180 mx-auto [&[inert]]:opacity-0 [&[inert]]:pointer-events-none [&[inert]]:[transition-duration:80ms] [.video-player[data-resting]:not(:has(.video-bar:hover,_.video-bar_:focus-visible))_&]:opacity-0 [.video-player[data-resting]:not(:has(.video-bar:hover,_.video-bar_:focus-visible))_&]:pointer-events-none [.video-player[data-resting]:not(:has(.video-bar:hover,_.video-bar_:focus-visible))_&]:[transition-duration:80ms] motion-reduce:[transition:none]!`} inert={!playing}>
            <IconButton label="Pause" tip="Pause" icon="pause" onClick={toggle} />
            {/* Where it is and how long it is, either side of the scrubber: the one in ink, the other in the second
               ink. */}
            <span className="video-time flex-none py-0 px-1.5 text-foreground text-ui tabular-nums">{clock(at)}</span>
            {/* The video's scrubber is this slider, its track inked up to where the video is (--at). */}
            <input
              className="video-seek flex-1 min-w-0 h-5 p-0 border-0 appearance-none [background:none] cursor-pointer [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&&.video-seek]:[&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:-mt-1.5 [&&.video-seek]:[&::-webkit-slider-thumb]:rounded-[50%] [&&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:[box-shadow:0_0_0_1px_#0000001a,0_2px_4px_#0000001a] [&&.video-seek.video-seek]:[&::-moz-range-track]:h-1 [&&.video-seek.video-seek]:[&::-moz-range-track]:rounded-full [&&.video-seek]:[&::-moz-range-track]:bg-input-line [&&.video-seek]:[&::-moz-range-thumb]:w-4 [&&.video-seek.video-seek.video-seek]:[&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:border-0 [&&.video-seek.video-seek.video-seek]:[&::-moz-range-thumb]:rounded-[50%] [&&.video-seek.video-seek]:[&::-moz-range-thumb]:bg-white [&&.video-seek]:[&::-moz-range-thumb]:[box-shadow:0_0_0_1px_#0000001a,0_2px_4px_#0000001a] focus-visible:outline-none [&:focus-visible::-webkit-slider-thumb]:[outline:2px_solid_var(--ring)] [&:focus-visible::-webkit-slider-thumb]:outline-offset-2 [&&.video-seek]:[&:focus-visible::-moz-range-thumb]:[outline:2px_solid_var(--ring)] [&&.video-seek]:[&:focus-visible::-moz-range-thumb]:outline-offset-2 my-0 mx-1.5 [&&.video-seek.video-seek.video-seek]:[&::-webkit-slider-runnable-track]:[background:linear-gradient(to_right,var(--fg)_var(--at),var(--input)_var(--at))] [&&.video-seek.video-seek.video-seek.video-seek]:[&::-moz-range-progress]:h-1 [&&.video-seek.video-seek.video-seek.video-seek]:[&::-moz-range-progress]:rounded-full [&&.video-seek.video-seek.video-seek.video-seek]:[&::-moz-range-progress]:bg-foreground"
              type="range"
              aria-label="Seek"
              aria-valuetext={`${clock(at)} of ${clock(length)}`}
              min={0}
              max={length || 1}
              step="any"
              value={at}
              style={{ "--at": `${length ? (at / length) * 100 : 0}%` } as CSSProperties}
              onChange={(e) => seek(Number(e.target.value))}
            />
            <span className="video-time flex-none py-0 px-1.5 text-ui tabular-nums video-length text-muted-foreground">{clock(length)}</span>
            <IconButton
              label={muted ? "Unmute" : "Mute"}
              tip={muted ? "Unmute" : "Mute"}
              onClick={mute}
            >
              <IconSwap name={muted ? "volume-mute-02" : "volume-high"} />
            </IconButton>
            {smallWindow && (
              <IconButton label={small ? "Exit picture in picture" : "Picture in picture"} tip={small ? "Exit picture in picture" : "Picture in picture"} onClick={smallWindow}>
                <IconSwap name={small ? "picture-in-picture-exit" : "picture-in-picture-on"} />
              </IconButton>
            )}
            {fullScreen && (
              <IconButton label={full ? "Exit full screen" : "Full screen"} tip={full ? "Exit full screen" : "Full screen"} onClick={fullScreen}>
                <IconSwap name={full ? "arrow-shrink-01" : "arrow-expand-01"} />
              </IconButton>
            )}
          </div>
        </div>
      </SkeletonReveal>
    </Dialog>
  );
}
