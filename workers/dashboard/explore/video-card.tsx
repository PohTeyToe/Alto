// Alto's video at the foot of Explore: its words at the side and the video beside them, which plays in its place. The kit's
// styles are kept inside .explore-video, as the page around it is drawn in another design system's, and named
// here one by one, as the shell takes none by itself.
import "alto-ui/kit/shared.css?scoped=explore-video";
import "alto-ui/kit.css?scoped=explore-video";
import "alto-ui/kit/controls.css?scoped=explore-video";
import "alto-ui/kit/motion.css?scoped=explore-video";
import "alto-ui/kit/glass.css?scoped=explore-video";
import { bgColors, bgGradient } from "alto-ui/kit/bg-colors";
import { Glass } from "alto-ui/kit/glass";
import { useState } from "react";
import { ALTO_VIDEO, ALTO_VIDEO_LENGTH, ALTO_VIDEO_POSTER } from "../src/name";
import { Film, PlayGlass } from "./film";
import "./video-card.css";

/** The one Welcome has. `site`: a page of Alto's, whose files these are: the Explore app is on another address. In English, as the video is. */
export function VideoCard({ site }: { site: string }) {
  const [open, setOpen] = useState(false);
  const file = (path: string) => new URL(path, new URL(site, location.href)).href;
  return (
    <div className="explore-video" lang="en">
      {/* The wallpaper's dark colors in both themes, for the white words on it. */}
      <article className="story" style={{ background: bgGradient(bgColors("slate", true)) }}>
        {!open && <button type="button" className="story-open" aria-label={`Play the video about Alto, ${ALTO_VIDEO_LENGTH}`} onClick={() => setOpen(true)} />}
        <div className="story-words">
          <span>Watch the video</span>
          <h2>Meet Alto</h2>
          <p>Apps you can send like files. See how it works in under three minutes.</p>
        </div>
        <div className="story-video">
          {open ? (
            <Film src={file(ALTO_VIDEO)} poster={file(ALTO_VIDEO_POSTER)} label="The video about Alto" name="Meet Alto.mp4" />
          ) : (
            <>
              <img src={file(ALTO_VIDEO_POSTER)} alt="" loading="lazy" draggable={false} />
              <div className="film-over film-play">
                <Glass className="film-glass film-round">
                  <span className="film-face">
                    <PlayGlass />
                  </span>
                </Glass>
              </div>
              <span className="story-length">{ALTO_VIDEO_LENGTH}</span>
            </>
          )}
        </div>
      </article>
    </div>
  );
}
