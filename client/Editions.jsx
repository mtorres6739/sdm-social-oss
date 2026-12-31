import React, { useState, useEffect } from "react";
import ImageBank from "./ImageBank.jsx";
import { pickerMedia } from "./image-actions.js";
import {
  networkPeers,
  referenceEvidence,
  extensionChecks,
} from "./network-additions.js";
import { sourcePhotos } from "./fit-images.js";
import { formats, adaptCaption } from "./platform-copy.js";
import { useFittedMedia } from "./use-fitted-media.js";
import { ArrowLeft, Check, Plus } from "lucide-react";
import {
  blank,
  canEdit,
  identity,
  sameContent,
  startEditions,
} from "./editions.js";
import {
  assetInfo,
  familyIssues,
  networkNames,
  movie,
  ruleFor,
  contentParts,
  captionSize,
} from "./network-rules.js";
import { captionIssue } from "./brand.js";
import { hasPlaceholder, localSlot } from "./planning.js";
import { Feed, MediaStack } from "./PostStudio.jsx";
import { captionMax } from "./post-tools.js";
import ImageGenerator from "./ImageGenerator.jsx";
import "./editions.css";

export function NetworkGuide({ platform, caption, media = [] }) {
  const rule = ruleFor(platform);
  if (!rule)
    return <small>No supported publishing profile for this network.</small>;
  const { tags } = contentParts(caption);
  const { target, style, size } = formats[platform];
  return (
    <div className="edGuide">
      <strong>
        {rule.name} · {captionSize(caption, platform).toLocaleString()} /{" "}
        {(platform === "snapchat" && media.length && !media.some(movie)
          ? 45
          : rule.limit
        ).toLocaleString()}{" "}
        {platform === "twitter" ? "weighted units (estimate)" : "characters"}
      </strong>
      <small>
        {rule.photos
          ? "Up to " +
            rule.photos +
            " photo" +
            (rule.photos === 1 ? "" : "s") +
            " · " +
            rule.mb +
            " MB each"
          : "Video required"}
        {rule.clip ? " · Video " + rule.clip.join("–") + "s" : ""}
        {rule.tags
          ? " · " + rule.tags + " tag" + (rule.tags !== 1 ? "s" : "") + " max"
          : ""}
      </small>
      <span>
        {style}. {size && "Aim for " + size.join(" × ") + " px."}
      </span>
      <small>
        {captionSize(caption, platform) > target
          ? "Longer than the editorial target"
          : "Editorial target"}{" "}
        · about {target}{" "}
        {platform === "twitter" ? "weighted units" : "characters"} or fewer.
        This is a guide, not a hard limit.
      </small>
      <span>{rule.tip}</span>
      <small>
        SDM limits · Confirm placement and account settings on the platform.
      </small>
      {!!tags.length && (
        <small className="edTags">{tags.map((t) => "#" + t).join(" ")}</small>
      )}
    </div>
  );
}

export function Editions(props) {
  const {
    c,
    p,
    changedVersions,
    back,
    Logo,
    Media,
    UploadButton,
    name,
    save,
    close,
    go,
    busy,
    checkAsset,
    extend = false,
    embedded = false,
  } = props;
  const [peers] = useState(() => (extend ? networkPeers(c, p) : []));
  const [evidence] = useState(() => (extend ? referenceEvidence(c, p) : null));
  const [recheck, hold] = useState("");
  useEffect(() => {
    if (!extend || !props.workingVersions) return;
    props.workingVersions.current = (reason, next) =>
      hold(
        reason ||
          (JSON.stringify(referenceEvidence(next, p)) !==
          JSON.stringify(evidence)
            ? "changed"
            : ""),
      );
    return () => {
      props.workingVersions.current = null;
    };
  }, [extend]);
  const basis = (r) => JSON.stringify([r.caption, r.media]);
  function adapt(row, previous, source) {
    const text = adaptCaption(c, source.caption, row.platform, [
      ...previous,
      ...peers,
    ]);
    const photos = sourcePhotos(c, source, row.platform, embedded);
    return {
      ...row,
      adapted: true,
      basis: basis(source),
      caption: text.caption,
      copyNote: text.note,
      media: photos.media,
      mediaNote: photos.note,
    };
  }
  const [rows, setRows] = useState(() => {
      const initial = extend ? [] : startEditions(c, p),
        a = props.initialAccount;
      if (a && !initial.some((r) => r.platform === a.platform))
        initial.push(blank(a.platform, [a.id]));
      return initial.reduce((out, row, i) => {
        out.push(i && !row.id ? adapt(row, out, p) : row);
        return out;
      }, []);
    }),
    [selected, select] = useState(
      () => props.initialAccount?.platform || rows[0]?.platform,
    ),
    [picker, pick] = useState(null);
  useEffect(() => {
    if (rows.some((r) => r.adapted)) changedVersions.current = true;
  }, [rows]);
  const current = rows.find((r) => r.platform === selected) || rows[0];
  const {
    workspace,
    previews,
    files,
    errors: fitErrors,
    materialize,
  } = useFittedMedia(c, rows, props.fitOptions);
  const source = extend ? p : rows[0] || p;
  const available = c.accounts.filter(
    (a) => a.status === "connected" && ruleFor(a.platform),
  );
  const others = [...new Set(available.map((a) => a.platform))].filter(
    (k) =>
      !rows.some((r) => r.platform === k) &&
      !peers.some(
        (r) => r.editionPlatform === k || networkNames(c, r).includes(k),
      ) &&
      !c.posts.some(
        (r) =>
          p.sourcePost &&
          r.id === p.sourcePost &&
          networkNames(c, r).includes(k),
      ),
  );
  const errors = extend
    ? extensionChecks(workspace, p, previews)
    : familyIssues(workspace, previews, p.sourcePost);
  const minimum = extend ? 1 : 2;
  rows.forEach((r, i) => {
    if (!canEdit(r)) {
      errors[i] = [];
      return;
    }
    if (fitErrors[i]) errors[i].unshift(fitErrors[i]);
    if (r.adapted && r.basis !== basis(source))
      errors[i].push(
        "Original changed. Refresh this version or confirm your edits.",
      );
    if (
      !r.accounts.length ||
      r.accounts.some(
        (id) =>
          !available.some((a) => a.id === id && a.platform === r.platform),
      )
    )
      errors[i].push("Choose connected accounts.");
    if (r.caption.length > captionMax || hasPlaceholder(r.caption))
      errors[i].push("Finish the caption.");
    if (r.when && !localSlot(r.when, c.zone))
      errors[i].push("Check the planned time.");
  });
  const invalid = errors.findIndex((e) => e.length);
  const index = rows.indexOf(current);
  const preview = previews[index];
  const pending = rows.filter(
    (r) =>
      !r.id ||
      !sameContent(
        c.posts.find((o) => o.id === r.id),
        r,
      ),
  ).length;
  const library = pickerMedia(c, embedded);
  function change(next) {
    changedVersions.current = true;
    setRows(next);
  }
  function update(fields) {
    change(rows.map((r) => (r === current ? { ...r, ...fields } : r)));
  }
  function activate(platform) {
    select(platform);
    pick(null);
  }
  function add(platform) {
    const choices = available.filter((a) => a.platform === platform);
    const accounts = choices.length === 1 ? [choices[0].id] : [];
    change(
      rows.length || extend
        ? [...rows, adapt(blank(platform, accounts), rows, source)]
        : startEditions(c, {
            ...p,
            accounts: accounts.length ? accounts : [choices[0].id],
          }).map((r) => ({ ...r, accounts })),
    );
    activate(platform);
  }
  function attach(src) {
    const list = [...current.media];
    if (picker !== null && picker >= 0) {
      if (!Number.isInteger(picker) || picker >= list.length) {
        pick(null);
        return props.notify("Select the replacement position again.");
      }
      list[picker] = src;
    } else list.push(src);
    update({ media: list });
    pick(null);
    checkAsset(src);
  }
  const blocked = current && !canEdit(current);
  const problem = captionIssue(c, current?.caption || "");
  const group = current && {
    platform: current.platform,
    accounts: available.filter((a) => current.accounts.includes(a.id)),
  };
  const safePreview = current && {
    ...current,
    media: preview.media.filter((s) => library.includes(s) || files.has(s)),
  };
  return (
    <>
      {!!recheck && (
        <div className="editionEditor">
          <div role="alert" className="notice">
            {recheck === "checking"
              ? "Rechecking the original…"
              : recheck === "changed"
                ? "The original or its versions changed. Copy your edits before reopening."
                : "Couldn’t confirm the original. Your edits are still here. Check again before saving."}
          </div>
          {rows.map((r) => (
            <label key={r.platform}>
              {name(r.platform)} · unsaved caption
              <textarea readOnly rows={4} value={r.caption} />
            </label>
          ))}
          <button
            className="btn"
            disabled={busy}
            onClick={() => window.dispatchEvent(new Event("focus"))}
          >
            Check again
          </button>
        </div>
      )}
      <div
        className="editionEditor"
        inert={!!recheck}
        style={recheck ? { display: "none" } : undefined}
      >
        <button className="text studioBack" onClick={back} disabled={busy}>
          <ArrowLeft />
          Return to post
        </button>
        <div>
          {extend
            ? "The original stays " +
              p.status.toLowerCase() +
              ". Only new drafts will be saved. "
            : ""}
          Choose a network for a tailored draft. Check its caption, destination
          and fitted images before saving.
          {extend && (
            <details>
              <summary>
                Original post ·{" "}
                {networkNames(c, p)
                  .map((k) => name(k))
                  .join(", ")}
              </summary>
              <p dir="auto">{p.caption}</p>
            </details>
          )}
        </div>
        <div className="feedTabs" aria-label="Platform versions">
          {rows.map((r, i) => (
            <button
              key={r.platform}
              className="choice"
              disabled={busy}
              aria-pressed={r === current}
              onClick={() => activate(r.platform)}
            >
              <Logo platform={r.platform} />
              {name(r.platform)}
              {errors[i].length ? (
                <span className="meterOver"> · {errors[i].length} to fix</span>
              ) : (
                <Check size={14} />
              )}
            </button>
          ))}
        </div>
        {!!others.length && (
          <div className="edAdd">
            <strong>Add platform</strong>
            {others.map((k) => (
              <button
                disabled={busy}
                className="btn"
                key={k}
                onClick={() => add(k)}
              >
                <Plus size={14} />
                {name(k)}
              </button>
            ))}
          </div>
        )}
        {!current ? (
          <small>Choose a connected platform.</small>
        ) : (
          <>
            <div className="splitPreview">
              <div className="edFields">
                <strong role="status">
                  {!current.id
                    ? "New draft"
                    : sameContent(
                          c.posts.find((o) => o.id === current.id),
                          current,
                        )
                      ? current.status
                      : "Unsaved · needs approval"}
                </strong>
                <div className="choices">
                  {c.accounts
                    .filter((a) => a.platform === current.platform)
                    .map((a) => (
                      <button
                        key={a.id}
                        className={
                          "choice" +
                          (current.accounts.includes(a.id) ? " chosen" : "")
                        }
                        aria-pressed={current.accounts.includes(a.id)}
                        disabled={
                          busy ||
                          blocked ||
                          (a.status !== "connected" &&
                            !current.accounts.includes(a.id))
                        }
                        onClick={() =>
                          update({
                            accounts: current.accounts.includes(a.id)
                              ? current.accounts.filter((id) => id !== a.id)
                              : [...current.accounts, a.id],
                          })
                        }
                      >
                        {a.displayName || name(a.platform)}
                        {current.accounts.includes(a.id) && <Check size={14} />}
                      </button>
                    ))}
                </div>
                {current.adapted && current.basis !== basis(source) && (
                  <div className="notice">
                    <p>
                      Original changed. Compare your caption and photos with{" "}
                      {name(source.platform)}.
                    </p>
                    <div className="edAdd">
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "Replace this version’s caption and photos with a fresh adaptation?",
                            )
                          ) {
                            pick(null);
                            update({
                              ...adapt(
                                current,
                                rows.filter((r) => r !== current),
                                source,
                              ),
                              edited: false,
                              alternate: false,
                            });
                          }
                        }}
                      >
                        Refresh from original
                      </button>
                      <button
                        type="button"
                        className="text"
                        disabled={busy}
                        onClick={() => update({ basis: basis(source) })}
                      >
                        Keep my edits
                      </button>
                    </div>
                  </div>
                )}
                <label>
                  {name(current.platform)} caption & hashtags
                  <textarea
                    readOnly={busy || blocked}
                    rows={5}
                    placeholder="Write an original caption for this audience…"
                    value={current.caption}
                    onChange={(e) =>
                      update({ caption: e.target.value, edited: true })
                    }
                  />
                </label>
                {current.adapted && (
                  <>
                    <div className="edAdd">
                      <button
                        className="text"
                        type="button"
                        disabled={busy || !source.caption}
                        onClick={() => {
                          const next = adaptCaption(
                            c,
                            source.caption,
                            current.platform,
                            [...peers, ...rows],
                            !current.alternate,
                          );
                          if (!next.caption) {
                            props.notify(
                              "No other safe version fits. Edit the caption directly.",
                            );
                            return;
                          }
                          if (
                            current.caption &&
                            current.edited &&
                            !confirm(
                              "Replace your edited caption with another suggestion?",
                            )
                          )
                            return;
                          update({
                            caption: next.caption,
                            copyNote: next.note,
                            alternate: !current.alternate,
                            edited: false,
                          });
                        }}
                      >
                        Try another angle
                      </button>
                      {!extend && (
                        <small>
                          Based on {name(source.platform)} · edits stay separate
                        </small>
                      )}
                    </div>
                    {current.copyNote && !current.edited && (
                      <small role="status">{current.copyNote}</small>
                    )}
                    {current.mediaNote && <small>{current.mediaNote}</small>}
                  </>
                )}
                <NetworkGuide
                  platform={current.platform}
                  caption={current.caption}
                  media={current.media}
                />
                <label>
                  Planned time · {c.zone}
                  <input
                    type="datetime-local"
                    disabled={busy || blocked}
                    value={current.when}
                    onChange={(e) => update({ when: e.target.value })}
                  />
                </label>
                {blocked ? (
                  <small>
                    Locked · {current.status}. No live changes here.
                  </small>
                ) : (
                  <>
                    {preview.media.some((src) => files.has(src)) && (
                      <small>
                        Originals · check the fitted images in the feed preview.
                      </small>
                    )}
                    <div className="picture edMedia">
                      <MediaStack
                        media={current.media}
                        Media={props.SafeMedia}
                        update={update}
                        replace={pick}
                        readOnly={busy || picker !== null}
                      />
                    </div>
                    {preview.media.map((src, i) => {
                      const m = assetInfo(workspace, src);
                      return m?.width ? (
                        <small key={i}>
                          {i + 1}. {files.has(src) ? "Fitted · " : ""}
                          {m.width} × {m.height} · {(m.bytes / 1e6).toFixed(2)}{" "}
                          MB
                          {m.duration
                            ? " · " + m.duration.toFixed(1) + "s · " + m.codec
                            : ""}
                        </small>
                      ) : null;
                    })}
                    {picker === null ? (
                      <div className="edAdd">
                        {current.media.length < 10 && (
                          <>
                            <UploadButton
                              {...props}
                              label={
                                props.video
                                  ? "Upload photo or video"
                                  : "Upload photo"
                              }
                              onUpload={attach}
                            />
                            <button
                              className="btn"
                              disabled={busy}
                              onClick={() => pick(-1)}
                            >
                              Client image bank
                            </button>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="edPicker">
                        <div className="between">
                          <strong>
                            {picker < 0
                              ? "Choose media"
                              : "Replace attachment " + (picker + 1)}
                          </strong>
                          <button
                            className="text"
                            disabled={busy}
                            onClick={() => pick(null)}
                          >
                            Cancel
                          </button>
                        </div>
                        <UploadButton
                          {...props}
                          label="Upload replacement"
                          onUpload={attach}
                        />
                        {props.ai && (
                          <details key={selected + ":" + picker}>
                            <summary>Generate with AI</summary>
                            <ImageGenerator
                              {...props}
                              p={current}
                              attach={attach}
                            />
                          </details>
                        )}
                        <ImageBank
                          {...{ c, Media, busy, embedded }}
                          select={attach}
                          attached={current.media}
                          photosOnly={!ruleFor(current.platform).clip}
                        />
                      </div>
                    )}
                    <small>
                      {props.video
                        ? "JPG, PNG, WebP or H.264 MP4 up to 4 MB. Clips are for editing and review only."
                        : "JPG, PNG or WebP. Upload clips in the signed-in agency editor."}{" "}
                      Uploads stay in this client’s library even if you cancel.
                    </small>
                    {!current.id && (extend || current !== rows[0]) && (
                      <button
                        className="text"
                        disabled={busy}
                        onClick={() => {
                          if (
                            (current.caption ||
                              current.when ||
                              current.media.length) &&
                            !confirm("Remove this unsaved version?")
                          )
                            return;
                          change(rows.filter((r) => r !== current));
                          activate(rows.find((r) => r !== current)?.platform);
                        }}
                      >
                        Remove {name(current.platform)} version
                      </button>
                    )}
                  </>
                )}
              </div>
              <div className="edProof">
                {preview.media.some((src) => files.has(src)) && (
                  <strong>{name(current.platform)} · Fitted preview</strong>
                )}
                <Feed
                  {...{
                    c,
                    p: safePreview,
                    caption: current.caption,
                    group,
                    Logo,
                    Media,
                    name,
                  }}
                />
                <small>
                  Approximate preview · Verify crop and account-specific limits.
                </small>
                <div role="status">
                  {errors[index].map((err) => (
                    <p className="meterOver" key={err}>
                      {err}
                    </p>
                  ))}
                  {problem && <p>{problem} Save as a draft only.</p>}
                </div>
              </div>
            </div>
          </>
        )}
        <div className="edFoot">
          <small>
            {rows.length < minimum
              ? extend
                ? "Choose a new network."
                : "Choose at least two platforms."
              : invalid >= 0
                ? "Check " + name(rows[invalid].platform) + " before saving."
                : pending +
                  " new or changed versions will be drafts. Unchanged approvals stay intact."}{" "}
            Nothing is scheduled.{" "}
            {files.size > 0 &&
              "Saving adds fitted images to this client’s image bank. They stay there even if a later step fails."}
          </small>
          <button
            className="btn primary"
            disabled={busy || invalid >= 0 || rows.length < minimum || !pending}
            onClick={() =>
              save(
                extend ? "add-networks" : "editions",
                {
                  source: identity(p),
                  ...(extend ? { evidence } : {}),
                  rows: previews.map((r) => ({
                    ...identity(r),
                    caption: r.caption,
                    accounts: r.accounts,
                    platform: r.platform,
                    when: r.when,
                    media: r.media,
                  })),
                },
                "Platform versions saved · review each draft",
                () => {
                  changedVersions.current = false;
                  close();
                  go("All posts");
                },
                files.size ? materialize : undefined,
              )
            }
          >
            Save platform versions
          </button>
        </div>
      </div>
    </>
  );
}
