import React, { useState, useRef, useEffect, useMemo } from "react";
import { CalendarDays, Sparkles } from "lucide-react";
import {
  campaignGoals,
  localNow,
  monthPlan,
  sampleCaptions,
  generateMonth,
  themes,
  rotateTopics,
  monthlyFocus,
} from "./planning.js";

export default function MonthBuilder({
  Modal,
  Planner,
  Channels,
  request,
  ...props
}) {
  const { c, meta, work, close, agency } = props;
  const now = localNow(c);
  const [month, setMonth] = useState(
    () => props.initialMonth || now.plus({ months: 1 }).toFormat("yyyy-MM"),
  );
  const [hour, setHour] = useState("09:00");
  const [weekdays, setWeekdays] = useState([1, 3, 5]);
  const [goal, setGoal] = useState(campaignGoals[0]);
  const [target, setTarget] = useState("12");
  const [topic, setTopic] = useState("");
  const [accounts, setAccounts] = useState([]);
  const [result, setResult] = useState(null);
  const [progress, setProgress] = useState(0);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const settings = { month, hour, weekdays, target: Number(target) };
  const plan = monthPlan(c, settings);
  const slotKey = plan?.dates.join(",") || "";
  const topics = useMemo(
    () => rotateTopics(c, slotKey ? slotKey.split(",") : [], topic),
    [c, slotKey, topic],
  );
  if (!now.isValid)
    return (
      <Modal title="Plan month" close={close}>
        <p>
          Check this client’s timezone in the source workspace and sync before
          planning.
        </p>
      </Modal>
    );
  const live = agency && !c.demo && meta.connected.zuops && c.workspace;
  const count = plan?.dates.length || 0;
  const topicCount = new Set(topics).size;
  const calls = Math.ceil(count / 7);
  function build(ai) {
    if (!count || props.busy) return;
    const dates = plan.dates;
    const draft = { dates, settings, accounts, topics, local: !ai };
    if (!ai) {
      setResult({
        ...draft,
        captions: sampleCaptions(c, topic, dates, goal, topics),
      });
      return;
    }
    const channels = c.accounts
      .filter((a) => accounts.includes(a.id))
      .map((a) => a.platform);
    work(async () => {
      const output = await generateMonth(
        dates,
        async (part, offset) => {
          if (!active.current) throw Error("Closed");
          const brief = monthlyFocus(
            { goal, topic, channels, topics },
            part,
            offset,
          );
          const response = await request("/api/change/" + c.id, {
            action: "month-captions",
            input: { topic: brief, count: part.length },
          });
          return response.ideas;
        },
        (offset) => setProgress(Math.floor(offset / 7) + 1),
      );
      if (active.current) {
        setProgress(0);
        setResult({ ...draft, ...output });
      }
    });
  }
  if (result)
    return (
      <Planner
        {...props}
        monthly={result}
        local={result.local}
        ideas={result.captions}
        back={() => {
          if (
            window.confirm(
              "Discard this plan and return to setup? Unsaved captions and edits will be lost.",
            )
          )
            setResult(null);
        }}
      />
    );
  return (
    <Modal title="Plan month" wide close={progress ? () => {} : close}>
      <div className="between monthContext">
        <strong>{c.name}</strong>
        <small>{c.zone.replaceAll("_", " ")}</small>
      </div>
      <fieldset className="monthInputs" disabled={!!progress}>
        <div className="planDays">
          <label>
            Month
            <input
              type="month"
              value={month}
              min={now.toFormat("yyyy-MM")}
              onChange={(e) => setMonth(e.target.value)}
            />
          </label>
          <label>
            Monthly target
            <input
              type="number"
              min="1"
              max="31"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          </label>
          <label>
            Local time
            <input
              type="time"
              value={hour}
              onChange={(e) => setHour(e.target.value)}
            />
          </label>
        </div>
        <div className="weekdays" role="group" aria-label="Posting days">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, i) => {
            const day = i + 1,
              on = weekdays.includes(day);
            return (
              <button
                type="button"
                key={day}
                aria-pressed={on}
                onClick={() =>
                  setWeekdays(
                    on ? weekdays.filter((x) => x !== day) : [...weekdays, day],
                  )
                }
              >
                {name}
              </button>
            );
          })}
        </div>
        <section className="monthPreview" aria-live="polite">
          {!plan ? (
            <p>
              Choose this month or later, 1–31 posts, a time and at least one
              weekday.
            </p>
          ) : (
            <>
              <strong>
                {plan.existing} already planned · {count} new{" "}
                {count === 1 ? "post" : "posts"}
              </strong>
              <small>
                Dated drafts through published posts count toward the target. We
                skip occupied days, past times and clock changes.
              </small>
              {!!count && (
                <div className="dateChips">
                  {plan.dates.map((d) => (
                    <span key={d}>
                      {new Date(
                        d.slice(0, 10) + "T12:00:00Z",
                      ).toLocaleDateString("en-US", {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        timeZone: "UTC",
                      })}
                    </span>
                  ))}
                </div>
              )}
              {plan.shortfall > 0 ? (
                <p>
                  {plan.shortfall} short of target. Select more weekdays or
                  change the time.
                </p>
              ) : (
                !count && (
                  <p>Target met. Choose another month or raise the target.</p>
                )
              )}
            </>
          )}
        </section>
        <div className="monthBrief">
          <label>
            Campaign goal
            <select value={goal} onChange={(e) => setGoal(e.target.value)}>
              {campaignGoals.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Topic or service
            <input
              value={topic}
              placeholder="Rotate core services"
              maxLength={240}
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
        </div>
        {!!count && (
          <details className="topicMix">
            <summary>
              Topic plan ·{" "}
              {topicCount
                ? `${topicCount} ${topicCount === 1 ? "topic" : "topics"}`
                : "No saved services"}
            </summary>
            {!topicCount && (
              <small>
                Add core services to the brand profile or enter a topic above.
                Templates use the industry or business name as a fallback.
              </small>
            )}
            {!topic.trim() && !!topicCount && (
              <small>
                Least mentioned services come first, based on the prior 90 days
                and posts already in this month.
              </small>
            )}
            {plan.dates.map((date, i) => (
              <div key={date}>
                <time dateTime={date}>{date.slice(5, 10)}</time>
                <span>{themes[i % themes.length]}</span>
                <strong>{topics[i] || c.industry || c.name}</strong>
              </div>
            ))}
          </details>
        )}
        <Channels c={c} accounts={accounts} setAccounts={setAccounts} />
      </fieldset>
      <div className="monthActions">
        <small role="status">
          {progress
            ? `Writing batch ${progress} of ${calls}…`
            : live
              ? `Up to ${calls} ZUOPS caption ${calls === 1 ? "request" : "requests"}. Brand lookups may be extra. Templates are free and local.`
              : "Local templates only. Connect a ZUOPS workspace for AI."}{" "}
          Nothing is scheduled.
        </small>
        <div className="actions">
          <button
            className={"btn" + (live ? "" : " primary")}
            disabled={!count || !!progress}
            onClick={() => build(false)}
          >
            <CalendarDays />
            Use templates
          </button>
          {!!live && (
            <button
              className="btn primary"
              disabled={!count || !!progress}
              onClick={() => build(true)}
            >
              <Sparkles />
              Generate {count} captions
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
