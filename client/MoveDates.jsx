import React, { useState } from "react";
import { ArrowLeft, CalendarDays } from "lucide-react";
import {
  moveDates,
  changedMoves,
  moveLimit,
  proposeMove,
  shiftDay,
} from "./calendar-moves.js";
import { localNow } from "./planning.js";

export default function MoveDates({
  c,
  plan,
  Modal,
  close,
  save,
  busy,
  onSaved,
}) {
  const { posts, day } = plan;
  const [rows, setRows] = useState(() =>
    day ? [proposeMove(posts[0], day)] : [],
  );
  const [confirm, setConfirm] = useState(!!day);
  const [query, setQuery] = useState("");
  const titles = new Map(posts.map((p) => [p.id, p]));
  const selected = new Set(rows.map((row) => row.id));
  const visible = posts.filter((p) =>
    [p.caption, p.when, p.status].some((x) =>
      x?.toLowerCase().includes(query.toLowerCase()),
    ),
  );
  const changed = changedMoves(titles, rows);
  const affected = changed.filter((r) =>
    ["Approved", "In review"].includes(titles.get(r.id).status),
  ).length;
  function toggle(post) {
    setRows(
      selected.has(post.id)
        ? rows.filter((row) => row.id !== post.id)
        : [...rows, proposeMove(post)],
    );
  }
  function shift(days) {
    setRows(rows.map((row) => ({ ...row, when: shiftDay(row.when, days) })));
  }
  function spread() {
    const start = localNow(c).plus({ days: 1 }).toISODate();
    setRows(
      rows.map((row, i) => ({
        ...row,
        when: shiftDay(start + "T" + (row.when?.slice(11, 16) || "09:00"), i),
      })),
    );
  }
  let error = "";
  if (confirm) {
    try {
      if (!changed.length)
        error = "Choose a new date or time for at least one post.";
      else moveDates(c, changed);
    } catch (e) {
      error = e.message;
    }
  }
  const total = confirm ? changed.length : rows.length;
  const label = total === 1 ? "1 post" : total + " posts";
  return (
    <Modal
      wide
      title={confirm ? "Confirm new dates" : "Move dates"}
      close={close}
    >
      {!confirm ? (
        <>
          <p>
            Choose up to {moveLimit} posts from this calendar view or its
            unscheduled posts. Imported, scheduled and archived posts can’t be
            moved here.
          </p>
          <input
            type="search"
            placeholder="Find a caption, status or date…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Find posts to move"
          />
          <div className="planHeading">
            <strong>{rows.length} selected</strong>
            <button
              className="text"
              onClick={() => setRows([])}
              disabled={!rows.length}
            >
              Clear
            </button>
            <button
              className="text"
              onClick={() =>
                setRows(
                  [
                    ...rows,
                    ...visible
                      .filter((p) => !selected.has(p.id))
                      .map((p) => proposeMove(p)),
                  ].slice(0, moveLimit),
                )
              }
              disabled={!visible.length || rows.length === moveLimit}
            >
              Select visible
              {visible.length > moveLimit ? " (up to " + moveLimit + ")" : ""}
            </button>
          </div>
          <div className="moveList">
            {!visible.length && <p>No matching posts.</p>}
            {visible.map((post) => (
              <label key={post.id} className="moveOption">
                <input
                  type="checkbox"
                  checked={selected.has(post.id)}
                  disabled={rows.length >= moveLimit && !selected.has(post.id)}
                  onChange={() => toggle(post)}
                />
                <span>
                  <span className="excerpt">{post.caption}</span>
                  <small>
                    {post.status} · {post.when?.replace("T", " ") || "No date"}
                  </small>
                </span>
              </label>
            ))}
          </div>
          <div className="end">
            <button className="btn" onClick={close}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={!rows.length}
              onClick={() => setConfirm(true)}
            >
              Set dates for {label}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            Times are local to {c.zone}. Saving returns every moved post to
            Draft. Unchanged posts keep their status. Nothing will be scheduled.
          </p>
          {affected > 0 && (
            <div className="notice">
              {affected}{" "}
              {affected === 1 ? "post will lose its" : "posts will lose their"}{" "}
              current approval or review request. Send for review again after
              moving.
            </div>
          )}
          {!day && (
            <div className="planHeading">
              <button className="btn" onClick={() => shift(-7)}>
                −7 days
              </button>
              <button className="btn" onClick={() => shift(7)}>
                +7 days
              </button>
              <button className="btn" onClick={spread}>
                One per day from tomorrow
              </button>
            </div>
          )}
          <div className="moveList">
            {rows.map((row, i) => {
              const post = titles.get(row.id);
              return (
                <label className="moveOption" key={row.id}>
                  <span>
                    <span className="excerpt">
                      {i + 1}. {post.caption}
                    </span>
                    <small>
                      {post.status} ·{" "}
                      {post.when?.replace("T", " ") || "No date"}
                    </small>
                  </span>
                  <input
                    type="datetime-local"
                    aria-label={"New date and time for post " + (i + 1)}
                    value={row.when}
                    onChange={(e) =>
                      setRows(
                        rows.map((r, j) =>
                          i === j ? { ...r, when: e.target.value } : r,
                        ),
                      )
                    }
                  />
                </label>
              );
            })}
          </div>
          {error && (
            <small className="meterOver" role="status">
              {error}
            </small>
          )}
          <div className="end">
            {!day && (
              <button className="text" onClick={() => setConfirm(false)}>
                <ArrowLeft />
                Selection
              </button>
            )}
            <button className="btn" onClick={close}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={busy || !!error}
              onClick={() =>
                save(
                  "move-dates",
                  { rows: changed },
                  label + " moved to drafts",
                  () => onSaved(changed[0].when),
                )
              }
            >
              <CalendarDays />
              {total ? "Move " + label + " to drafts" : "Move to drafts"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
