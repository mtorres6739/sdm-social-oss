import React, { useState, useLayoutEffect, useRef } from "react";
import { briefIntent, readBriefAction } from "./brief.js";
import { ArrowRight, RefreshCw } from "lucide-react";
import { queueDestination } from "./dashboard.js";
import "./brief.css";

// Scoped to a single modal instance. Don't carry a previous client's data
// into a new selection, and re-check the evidence before any navigation.
export default function ClientBrief({
  target,
  Modal,
  close,
  request,
  revision,
  onRevoked,
  open,
  offline,
  readOnly,
}) {
  const { id, name, horizon } = target;
  const [data, setData] = useState(null);
  const [message, tell] = useState("");
  const [busy, setBusy] = useState(true);
  const generation = useRef(0);
  const panel = useRef(null);
  const url = "/api/agency/brief/" + encodeURIComponent(id) + "/" + horizon;
  async function load(chosen) {
    const seq = ++generation.current;
    setBusy(true);
    tell("");
    try {
      const navigating = chosen !== undefined;
      const result = navigating
        ? await readBriefAction(
            () =>
              request(
                "/api/client/" +
                  encodeURIComponent(id) +
                  "?briefDays=" +
                  horizon,
              ),
            revision,
            () => seq === generation.current,
          )
        : await request(url);
      if (seq !== generation.current) return;
      const fresh = navigating ? result.brief : result;
      if (fresh.id !== id || fresh.name !== name || fresh.horizon !== horizon)
        throw Error(
          "The workspace changed. Close the brief and refresh the client list.",
        );
      setData(fresh);
      if (navigating) {
        const intent = briefIntent(data, result, chosen);
        if (!intent) {
          tell(
            "The saved records changed. Review the updated brief before continuing.",
          );
          panel.current?.focus();
          return;
        }
        await open(intent, result.client);
      }
    } catch (e) {
      // A newer selection supersedes stale work, not loss of agency access.
      if (e.status === 401 || e.status === 403) return onRevoked();
      if (seq !== generation.current) return;
      setData(null);
      tell(e.message || "Could not load this brief.");
    } finally {
      if (seq === generation.current) setBusy(false);
    }
  }
  useLayoutEffect(() => {
    load();
    const refresh = () => {
      if (document.hidden) ++generation.current;
      else load();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      ++generation.current;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [url]);
  const h = data?.history;
  return (
    <Modal title="Client brief" close={close} wide>
      <div className="clientBrief" ref={panel} tabIndex={-1} aria-busy={busy}>
        <div className="briefHead">
          <div>
            <h3>{data?.label || name}</h3>
            <p>
              {offline
                ? "Agency only · Offline snapshot"
                : "Agency only · Saved records"}
              {data?.zone && " · " + data.zone}
            </p>
          </div>
          <button
            className="btn"
            aria-label="Refresh client brief"
            disabled={busy}
            onClick={() => load()}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
        {!!message && (
          <p role="alert" className="briefNotice">
            {message}
          </p>
        )}
        {busy && !data && <p role="status">Checking saved records…</p>}
        {data?.blocked && <p className="briefNotice">{data.reason}</p>}
        {data && !data.blocked && (
          <>
            <div className="briefCoverage">
              <strong>Next {horizon} days</strong>
              <span>
                {data.coverage
                  ? data.coverage.posts +
                    " scheduled " +
                    (data.coverage.posts === 1 ? "post" : "posts") +
                    " across " +
                    data.coverage.days +
                    (data.coverage.days === 1 ? " day" : " days")
                  : "Coverage unverified"}
              </span>
            </div>
            <section>
              <h4>Recommended next steps</h4>
              {!data.items.length && (
                <p>
                  No immediate issues in the saved queue. Check the calendar
                  against the client’s goals.
                </p>
              )}
              <ol>
                {data.items.map(
                  ({ title, evidence, detail, intent, cta }, i) => (
                    <li key={intent.key}>
                      <span className="briefIndex" aria-hidden="true">
                        {i + 1}
                      </span>
                      <div>
                        <h5>{title}</h5>
                        <strong>{evidence}</strong>
                        <p>{detail}</p>
                      </div>
                      <button
                        disabled={busy}
                        className="btn"
                        onClick={() => load(i)}
                      >
                        {
                          queueDestination(
                            { modal: intent.modal, cta },
                            readOnly,
                          ).cta
                        }
                        <ArrowRight size={15} />
                      </button>
                    </li>
                  ),
                )}
              </ol>
            </section>
            <section className="briefHistory">
              <h4>Publishing activity{data.zone && " · " + h.label}</h4>
              {h.available && (
                <strong>
                  {h.published} marked Published
                  {h.days > 0 &&
                    " on " + h.days + (h.days === 1 ? " day" : " days")}{" "}
                  · {h.previous} in {h.prior}
                </strong>
              )}
              <p>{h.detail}</p>
              <small>
                Based on local scheduled dates and saved statuses, not confirmed
                delivery or engagement.
              </small>
            </section>
          </>
        )}
      </div>
    </Modal>
  );
}
