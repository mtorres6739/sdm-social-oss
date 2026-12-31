import React, { useState, useRef } from "react";
import { ArrowLeft, ImagePlus, Sparkles, Images } from "lucide-react";
import ImageBank from "./ImageBank.jsx";
import { imageList, imageLimit } from "./image-actions.js";
import { localAsset, movie } from "./network-rules.js";
import ImageGenerator from "./ImageGenerator.jsx";

export function ImageActions({ media, open, ai, busy, scheduled = false }) {
  return (
    <div className="imageActions">
      {media.length < 10 && (
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => open(-1)}
        >
          <ImagePlus />
          Add image
        </button>
      )}
      {ai && (
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => open(media.length ? 0 : -1, true)}
        >
          <Sparkles />
          Generate with AI
        </button>
      )}
      {scheduled && (
        <small>
          Preview first. Your schedule won’t change until you confirm.
        </small>
      )}
    </div>
  );
}

export function ImagePicker(props) {
  const {
    p,
    c,
    busy,
    back,
    Media,
    Original,
    UploadButton,
    options,
    ai,
    attach,
    saveScheduled,
    canUnschedule,
    copy,
    when,
    channels,
    notify,
  } = props;
  const scheduled = p.status === "Scheduled";
  const [index, target] = useState(options.index),
    [generate, showAI] = useState(options.ai),
    [candidate, choose] = useState("");
  const [uncertain, stop] = useState(false),
    [decoded, ready] = useState("");
  const sent = useRef(false),
    bank = useRef(null);
  const title = index === -1 ? "Add image" : "Change image " + (index + 1);
  function select(src) {
    let media;
    try {
      media = imageList(p.media, index, src);
    } catch (e) {
      return notify(e.message);
    }
    if (!scheduled) return attach(media);
    const issue = imageLimit(c, p, media);
    if (issue) return notify(issue);
    ready("");
    choose(src);
  }
  const remaining =
    candidate &&
    !c.demo &&
    imageList(p.media, index, candidate).some((s) => !localAsset(s));
  const original = index >= 0 ? p.media[index] : null;
  return (
    <>
      <button
        type="button"
        className="text studioBack"
        disabled={busy}
        onClick={back}
      >
        <ArrowLeft />
        Return to post
      </button>
      {scheduled && (
        <div className="notice">
          <strong>
            {c.name} · {when} · {c.zone}
          </strong>
          <div>{channels}</div>
          {!candidate && (
            <div>
              Choose a new image to preview. The original stays scheduled.
            </div>
          )}
        </div>
      )}
      {!candidate ? (
        <div className="imagePicker" ref={bank}>
          {p.media.length > 0 && (
            <label>
              Where should this go?
              <select
                disabled={busy}
                value={index}
                onChange={(e) => target(Number(e.target.value))}
              >
                {p.media.map((s, i) => (
                  <option key={i} value={i}>
                    Replace {movie(s) ? "video" : "image"} {i + 1}
                  </option>
                ))}
                {p.media.length < 10 && (
                  <option value={-1}>Add after existing media</option>
                )}
              </select>
            </label>
          )}
          <div className="imageSources">
            <button
              className="btn"
              type="button"
              disabled={busy}
              aria-pressed={!generate}
              onClick={() => {
                showAI(false);
                requestAnimationFrame(() =>
                  bank.current?.querySelector?.(".imageBank")?.focus(),
                );
              }}
            >
              <Images />
              Client image bank
            </button>
            <UploadButton
              {...props}
              video={!scheduled && props.video}
              label={
                !scheduled && props.video
                  ? "Upload image or video"
                  : "Upload image"
              }
              onUpload={select}
            />
            {ai && (
              <button
                type="button"
                className="btn"
                disabled={busy}
                aria-pressed={generate}
                onClick={() => showAI(!generate)}
              >
                <Sparkles /> Generate with AI
              </button>
            )}
          </div>
          <small>Uploads stay in {c.name}’s library even if you cancel.</small>
          {generate && ai ? (
            <ImageGenerator {...props} attach={select} />
          ) : (
            <ImageBank
              {...{ c, Media, busy, select }}
              embedded={props.embedded}
              attached={p.media}
              photosOnly={scheduled}
            />
          )}
        </div>
      ) : (
        <>
          <div className="imageComparison">
            {original && (
              <div className="picture">
                <strong>Current · {index + 1}</strong>
                <Original
                  src={original}
                  controls
                  enlarge
                  alt="Current attachment"
                />
              </div>
            )}
            <div className="picture">
              <strong>{index < 0 ? "Added image" : "Replacement"}</strong>
              <Media
                key={candidate}
                enlarge
                src={candidate}
                alt="Proposed image"
                onLoad={(e) => {
                  if (e.currentTarget.naturalWidth > 0) ready(candidate);
                }}
                onUnavailable={() => ready("failed")}
              />
              {decoded !== candidate && (
                <small role="status">
                  {decoded === "failed"
                    ? "Preview unavailable. Choose another image."
                    : "Loading preview…"}
                </small>
              )}
            </div>
          </div>
          {uncertain ? (
            <div className="notice" role="alert">
              Couldn’t confirm the change. Check the schedule in Zernio and
              refresh SDM before trying again. Your image is in the library.
            </div>
          ) : (
            <>
              <button
                type="button"
                className="text"
                disabled={busy}
                onClick={() => choose("")}
              >
                Choose another image
              </button>
              {remaining && (
                <div className="notice">
                  Other imported images are kept in the draft. Replace them with
                  verified library files before review or scheduling.
                </div>
              )}
              {canUnschedule ? (
                <p>
                  Unscheduling removes the {when} slot
                  {p.remote ? " in Zernio" : ""} for all destinations shown
                  above. The new image will be saved in an SDM draft. You’ll
                  need to approve and schedule it again.
                </p>
              ) : (
                <small>
                  Keep the original scheduled. To change it, reconnect Zernio
                  and verify the latest post first.
                </small>
              )}
              <div className="imageDecisions">
                <button
                  type="button"
                  className="btn"
                  disabled={busy || decoded !== candidate}
                  onClick={() => copy(imageList(p.media, index, candidate))}
                >
                  Keep scheduled &amp; edit a copy
                </button>
                {canUnschedule && (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy || decoded !== candidate}
                    onClick={async () => {
                      if (busy || sent.current || decoded !== candidate) return;
                      sent.current = true;
                      const reply = await saveScheduled({
                        index,
                        src: candidate,
                      });
                      if (reply === "invalid") {
                        sent.current = false;
                        choose("");
                      } else if (!reply) stop(true);
                    }}
                  >
                    Unschedule &amp; save draft
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
