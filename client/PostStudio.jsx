import React, { useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  X,
} from "lucide-react";
import {
  captionLength,
  captionMax,
  captionTargets,
  destinations,
  moveMedia,
} from "./post-tools.js";
import { localSlot } from "./planning.js";
import { movie } from "./network-rules.js";
import { hiddenMedia } from "./calendar-recovery.js";

export function CaptionMeter({ text, groups, name }) {
  const count = captionLength(text);
  return (
    <div className="captionMeter">
      <small className={text.length > captionMax ? "meterOver" : ""}>
        {count.toLocaleString()} characters
        {text.length > captionMax
          ? " · " +
            text.length.toLocaleString() +
            " / 15,000 storage units. Shorten before saving."
          : ""}
      </small>
      {groups
        .filter((g) => captionTargets[g.platform])
        .map(({ platform }) => (
          <small
            key={platform}
            className={count > captionTargets[platform] ? "meterOver" : ""}
          >
            {name(platform)} ·{" "}
            {count > captionTargets[platform]
              ? (count - captionTargets[platform]).toLocaleString() +
                " over guide"
              : captionTargets[platform].toLocaleString() + " guide"}
          </small>
        ))}
    </div>
  );
}

export function MediaStack({
  media,
  update,
  Media,
  readOnly,
  replace,
  prepare = false,
}) {
  return media.map((src, i) => (
    <div key={i + ":" + src.slice(-60)} className="stackItem">
      <Media controls enlarge src={src} alt={"Post attachment " + (i + 1)} />
      {(!readOnly || prepare) && (
        <div className="stackButtons">
          <small>
            {i + 1} of {media.length}
          </small>
          {replace && (
            <button
              type="button"
              className="btn changeImage"
              aria-label={
                (movie(src) ? "Change video " : "Change image ") + (i + 1)
              }
              onClick={() => replace(i)}
            >
              <RefreshCw /> {movie(src) ? "Change video" : "Change image"}
            </button>
          )}
          {!readOnly && media.length > 1 && (
            <>
              <button
                className="icon"
                aria-label={"Move attachment " + (i + 1) + " earlier"}
                disabled={!i}
                onClick={() => update({ media: moveMedia(media, i, -1) })}
              >
                <ChevronLeft />
              </button>
              <button
                className="icon"
                aria-label={"Move attachment " + (i + 1) + " later"}
                disabled={i === media.length - 1}
                onClick={() => update({ media: moveMedia(media, i, 1) })}
              >
                <ChevronRight />
              </button>
            </>
          )}
          {!readOnly && (
            <button
              className="icon red"
              aria-label={"Remove attachment " + (i + 1)}
              onClick={() => update({ media: media.filter((_, j) => i !== j) })}
            >
              <X />
            </button>
          )}
        </div>
      )}
    </div>
  ));
}

export function Feed({
  c,
  p,
  group,
  caption,
  name,
  Logo,
  Media,
  saved = false,
  onRevoked,
}) {
  const { platform, accounts } = group;
  const mediaFirst = ["instagram", "pinterest", "tiktok"].includes(platform);
  const text = (
    <div dir="auto" className="feedCaption">
      {platform === "instagram" && (
        <strong>{accounts[0]?.displayName || c.name} </strong>
      )}
      {caption || <small>No caption yet</small>}
    </div>
  );
  const planned = localSlot(p.when, c.zone);
  return (
    <article className="feedPreview">
      <div className="feedMeta">
        {platform && <Logo platform={platform} size={26} />}
        <div>
          <strong>
            {accounts
              .map((a) => a.displayName)
              .filter(Boolean)
              .join(", ") || c.name}
          </strong>
          <small>
            {name(platform)} ·{" "}
            {planned
              ? planned.toFormat("MMM d, yyyy · h:mm a ZZZZ")
              : p.when
                ? "Check planned time"
                : "No date planned"}
          </small>
        </div>
      </div>
      {!mediaFirst && text}
      {!!p.media.length && (
        <div className="feedFiles">
          {p.media.map((src, i) => (
            <Media
              key={src + ":" + i}
              {...(saved ? { onRevoked } : { enlarge: true })}
              controls
              src={src}
              alt={"Post attachment " + (i + 1)}
            />
          ))}
        </div>
      )}
      {saved && p.unavailable > 0 && (
        <small className="heldAttachments">
          {hiddenMedia(p.unavailable, p.unverifiedLinks)}
        </small>
      )}
      {mediaFirst && text}
      {!saved && mediaFirst && !p.media.length && (
        <small className="meterOver">
          Check media requirements before publishing.
        </small>
      )}
    </article>
  );
}

export function PostStudio({ c, p, back, Logo, Media, name }) {
  const [index, setIndex] = useState(0);
  const groups = destinations(c, p);
  const group = groups[index] || { platform: "", accounts: [] };
  return (
    <>
      <button className="text studioBack" onClick={back}>
        <ArrowLeft /> Return to post
      </button>
      <div className="feedTabs" aria-label="Preview network">
        {groups.map((g, i) => (
          <button
            className="choice"
            key={g.platform}
            aria-pressed={index === i}
            onClick={() => setIndex(i)}
          >
            <Logo platform={g.platform} />
            {name(g.platform)}
          </button>
        ))}
      </div>
      <Feed {...{ c, p, group, caption: p.caption, name, Logo, Media }} />
      <small>
        Approximate preview. Cropping, links and character counting may differ
        by network.
        {!groups.length
          ? " Choose accounts in the editor for network previews."
          : ""}
      </small>
    </>
  );
}
