import { useEffect, useRef, useState, type CSSProperties } from "react";
import { IconButton } from "./Button";
import { Dialog } from "./Dialog";
import { Icon, IconSwap } from "./Icon";
import { Skeleton, SkeletonReveal } from "./SkeletonReveal";

/** Alto in under a minute (public/static/alto.mp4; the worker answers it by the byte range, worker.ts `ranged`). */
const VIDEO = "/static/alto.mp4";
/** How long the pointer rests on a playing video before its bar leaves. A mouse that goes off the video takes it at once. */
const REST_MS = 1200;

/** Seconds as m:ss. */
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Alto's video (Help's Video, components/Help.tsx) alone in a dialog, playing as it opens: the press that opened it lets it play with its sound. Its controls
 * are Alto's own, glass over the picture (styles.css .video-bar, .video-play). Playing, one bar floats at its foot, there
 * while the pointer moved a moment ago or the keyboard is in it. Paused, the bar is gone and one round Play is in the
 * middle.
 */
export function VideoDialog({ onClose }: { onClose: () => void }) {
  const player = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const play = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  // Playing until it says otherwise, so Play never shows for a moment before the video starts.
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [full, setFull] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);
  const [resting, setResting] = useState(false);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);

  const stir = () => {
    setResting(false);
    clearTimeout(rest.current);
    rest.current = setTimeout(() => setResting(true), REST_MS);
  };
  const leave = () => {
    clearTimeout(rest.current);
    setResting(true);
  };
  useEffect(() => () => clearTimeout(rest.current), []);

  // It starts by itself; where the browser won't let it, it waits under Play.
  useEffect(() => void video.current?.play().catch(() => setPlaying(false)), []);

  // Of the bar and Play only one is there (the other is inert), and the keyboard goes with it: to Play as the video
  // pauses, to the bar's Pause as it plays.
  useEffect(() => {
    const shown = playing ? bar.current : play.current;
    if (!shown?.contains(document.activeElement)) (playing ? bar.current?.querySelector("button") : play.current)?.focus({ preventScroll: true });
  }, [playing]);

  // While it plays the scrubber moves with the picture, a frame at a time (timeupdate comes four times a second).
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() {
      setAt(video.current?.currentTime ?? 0);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === player.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  const toggle = () => {
    const v = video.current;
    if (v?.paused) void v.play().catch(() => {});
    else v?.pause();
  };
  const seek = (t: number) => {
    if (video.current) video.current.currentTime = t;
    setAt(t);
  };
  const fullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (player.current?.requestFullscreen) void player.current.requestFullscreen().catch(() => {});
    // An iPhone fills its screen with a video alone, in its own player.
    else (video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen?.();
  };

  return (
    <Dialog className="video-dialog" aria-label="Alto, the video" dismissOnBackdrop onClose={onClose}>
      <SkeletonReveal loading={!ready} skeleton={<Skeleton width="100%" height="100%" radius={0} />}>
        <div ref={player} className="video-player" data-playing={playing || undefined} data-resting={resting || undefined} onPointerMove={stir} onPointerLeave={(e) => e.pointerType === "mouse" && leave()}>
          <video
            ref={video}
            src={VIDEO}
            playsInline
            onClick={toggle}
            onLoadedData={() => setReady(true)}
            onError={() => setReady(true)}
            onPlay={() => {
              setPlaying(true);
              stir();
            }}
            onPause={() => setPlaying(false)}
            onDurationChange={(e) => setLength(e.currentTarget.duration)}
            onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
            onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
          />
          <button ref={play} type="button" className="video-play" aria-label="Play" inert={playing} onClick={toggle}>
            <Icon name="play" size={24} />
          </button>
          <div ref={bar} className="float-bar flex-none h-8 flex items-center gap-0.5 py-0 px-0.5 rounded-full bg-(color:--bar-surface) [box-shadow:var(--bar-shadow)] data-badge:relative data-badge:after:content-[''] data-badge:after:absolute data-badge:after:top-px data-badge:after:right-px data-badge:after:w-2 data-badge:after:h-2 data-badge:after:rounded-[50%] data-badge:after:bg-badge data-badge:after:[box-shadow:0_0_0_2px_var(--bar-surface)] data-badge:after:pointer-events-none video-bar" inert={!playing}>
            <IconButton label="Pause" tip="Pause" icon="pause" onClick={toggle} />
            <span className="video-time">{clock(at)}</span>
            <input
              className="video-seek"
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
            <span className="video-time video-length">{clock(length)}</span>
            <IconButton
              label={muted ? "Unmute" : "Mute"}
              tip={muted ? "Unmute" : "Mute"}
              onClick={() => {
                if (video.current) video.current.muted = !muted;
              }}
            >
              <IconSwap name={muted ? "volume-mute-02" : "volume-high"} />
            </IconButton>
            <IconButton label={full ? "Exit full screen" : "Full screen"} tip={full ? "Exit full screen" : "Full screen"} onClick={fullScreen}>
              <IconSwap name={full ? "arrow-shrink-01" : "arrow-expand-01"} />
            </IconButton>
          </div>
        </div>
      </SkeletonReveal>
    </Dialog>
  );
}
