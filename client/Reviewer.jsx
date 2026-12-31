import React, { useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MessageSquareText,
  RefreshCw,
} from "lucide-react";

// A reviewer never mounts the workspace, editor, upload or scheduling controls.
export default function Reviewer({ initial, request, Media, channel, mark }) {
  const [queue, setQueue] = useState(initial);
  const [index, setIndex] = useState(0);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [closed, setClosed] = useState(false);
  const [stale, setStale] = useState(false);
  const heading = useRef(null);
  const warning = useRef(null);
  const { posts, id, name, zone, expires } = queue;
  const post = posts[index];
  const [unavailable, setUnavailable] = useState([]);
  const missing = post?.media?.some((src) => unavailable.includes(src));
  const planned = post?.when && DateTime.fromISO(post.when, { zone });
  useEffect(() => {
    if (stale) warning.current?.focus();
  }, [stale]);

  useEffect(() => {
    const timer = setTimeout(
      () => setClosed(true),
      Math.max(0, expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expires]);

  useEffect(() => {
    if (closed || busy) return;
    let active = true;
    async function verify() {
      if (document.hidden) return;
      try {
        const fresh = await request("/api/client/" + id);
        if (!active) return;
        // A focus refresh must not move an in-progress note onto new content.
        if (JSON.stringify(fresh.posts) !== JSON.stringify(posts))
          setStale(true);
      } catch (e) {
        if (!active) return;
        if (e.status === 403) setClosed(true);
        else setError(e.message);
      }
    }
    window.addEventListener("focus", verify);
    document.addEventListener("visibilitychange", verify);
    return () => {
      active = false;
      window.removeEventListener("focus", verify);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [id, posts, closed, busy, request]);

  function show(i, confirmation = "") {
    setIndex(i);
    setNote("");
    setEditing(false);
    setMessage(confirmation);
    setError("");
    heading.current?.focus();
    window.scrollTo(0, 0);
  }
  async function decide(action) {
    if (
      busy ||
      stale ||
      !post ||
      (action === "approve" && (missing || post.needsUpdate))
    )
      return;
    setBusy(true);
    setError("");
    setMessage("");
    const { id: postId, revision, version } = post;
    try {
      const next = await request("/api/change/" + id, {
        action,
        input: {
          id: postId,
          revision,
          version,
          ...(action === "revise" ? { note } : {}),
        },
      });
      setQueue(next);
      show(
        Math.min(index, Math.max(0, next.posts.length - 1)),
        action === "revise" ? "Changes requested." : "Post approved.",
      );
    } catch (e) {
      if (e.status === 403) setClosed(true);
      else if (e.status === 409) setStale(true);
      else setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const refresh = (
    <button
      type="button"
      className="btn"
      disabled={busy}
      onClick={() => location.reload()}
    >
      <RefreshCw />
      Refresh
    </button>
  );
  return (
    <div className="reviewPage">
      <div className="reviewWrap">
        <div className="brand">
          <img src={mark} alt="" />
          SDM Social
        </div>
        {closed ? (
          <section className="reviewPaper">
            <h1>Review link no longer active</h1>
            <p>Ask the agency for a new link.</p>
          </section>
        ) : (
          <>
            <div className="reviewHeading">
              <div>
                <h1 ref={heading} tabIndex={-1}>
                  {name}
                </h1>
                <p>
                  Post approvals{!stale && " · " + posts.length + " waiting"}
                </p>
              </div>
              {!stale && posts.length > 1 && (
                <div className="reviewNav">
                  <button
                    className="btn"
                    aria-label="Previous post"
                    disabled={busy || editing || !index}
                    onClick={() => show(index - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  <span>
                    {index + 1} of {posts.length}
                  </span>
                  <button
                    className="btn"
                    aria-label="Next post"
                    disabled={busy || editing || index === posts.length - 1}
                    onClick={() => show(index + 1)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              )}
            </div>
            <div role="status" className="decisionStatus">
              {message}
            </div>
            {stale && (
              <div
                className="reviewNotice"
                ref={warning}
                tabIndex={-1}
                role="alert"
              >
                <span>
                  The review queue changed.{" "}
                  {note ? "Copy your note before refreshing. " : ""}Refresh to
                  see the latest posts.
                </span>
                {note && (
                  <textarea
                    readOnly
                    aria-label="Unsent feedback"
                    rows={4}
                    value={note}
                  />
                )}
                {refresh}
              </div>
            )}
            {stale ? null : post ? (
              <section
                className="reviewPaper"
                key={post.id + ":" + post.revision}
              >
                <div className="reviewChannels">
                  {post.channels.length
                    ? post.channels.map((a, i) => (
                        <span key={i}>{channel(a)}</span>
                      ))
                    : "No accounts selected"}
                </div>
                <div className="reviewWhen">
                  <Clock3 size={15} />
                  {planned?.isValid &&
                  planned.toFormat("yyyy-MM-dd'T'HH:mm") === post.when
                    ? "Planned for " +
                      planned.toFormat("MMM d, yyyy · h:mm a ZZZZ")
                    : post.when
                      ? "Check planned time with the agency"
                      : "No date planned"}
                </div>
                <div className="reviewCaption" dir="auto">
                  {post.caption}
                </div>
                {!!post.media.length && (
                  <div className="reviewMedia">
                    {post.media.map((src, i) => (
                      <Media
                        src={src}
                        controls
                        enlarge
                        alt={"Attachment " + (i + 1)}
                        key={post.id + ":" + i + ":" + src}
                        onUnavailable={(src) =>
                          setUnavailable((prev) =>
                            prev.includes(src) ? prev : [...prev, src],
                          )
                        }
                      />
                    ))}
                  </div>
                )}
                {(missing || post.needsUpdate) && (
                  <p className="reviewWarning">
                    The agency needs to update this post before you can approve
                    it. You can still request changes.
                  </p>
                )}
                {error && (
                  <div role="alert" className="reviewWarning">
                    {error}
                  </div>
                )}
                {editing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (note.trim() && note.length <= 1500) decide("revise");
                    }}
                  >
                    <label>
                      What should change?
                      <textarea
                        rows={4}
                        value={note}
                        disabled={busy}
                        onChange={(e) => setNote(e.target.value)}
                        required
                        placeholder="Tell the agency what to update."
                      />
                    </label>
                    <small
                      className={note.length > 1500 ? "reviewWarning" : ""}
                    >
                      {note.length} / 1,500 characters
                    </small>
                    <div className="decisionButtons">
                      <button
                        className="btn"
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setEditing(false);
                          setNote("");
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        className="btn primary"
                        type="submit"
                        disabled={
                          busy || stale || !note.trim() || note.length > 1500
                        }
                      >
                        Send feedback
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="decisionButtons">
                    <button
                      className="btn"
                      disabled={busy || stale}
                      onClick={() => setEditing(true)}
                    >
                      <MessageSquareText />
                      Request changes
                    </button>
                    <button
                      className="btn primary"
                      disabled={busy || stale || post.needsUpdate || missing}
                      onClick={(e) => {
                        if (e.detail <= 1) decide("approve");
                      }}
                    >
                      <Check />
                      Approve post
                    </button>
                  </div>
                )}
              </section>
            ) : (
              <section className="reviewPaper">
                <h2>Nothing left to review</h2>
                <p>
                  New posts will appear here when the agency sends them for
                  review.
                </p>
                {refresh}
              </section>
            )}
            <small className="reviewPrivacy">
              Approval does not publish or schedule a post. Only the agency can
              do that.
              <br />
              Private link · Expires {new Date(expires).toLocaleString()}
            </small>
          </>
        )}
      </div>
    </div>
  );
}
