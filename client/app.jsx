import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import { parsePostSheet } from "./importer.js";
import {
  currentQueueAction,
  freshQueueAction,
  queueDestination,
} from "./dashboard.js";
import { commandSnapshot } from "./command.js";
import {
  approvedGap,
  canPlanMonth,
  endsWithin,
  horizons,
  nextAction,
  scheduleChecks,
  workspaceTitle,
  priority,
} from "./summary.js";
import {
  calendarPosts,
  duplicateIndexes,
  hasPlaceholder,
  localNow,
  readiness,
  reviewIssue,
  themes,
} from "./planning.js";
import MonthBuilder from "./MonthBuilder.jsx";
import ContentPrep from "./ContentPrep.jsx";
import ApprovalCenter from "./ApprovalCenter.jsx";
import { captionIssue, writingFields } from "./brand.js";
import {
  CalendarDays,
  Clock3,
  CalendarCheck,
  Check,
  Layers,
  ImagePlus,
  ImageOff,
  EyeOff,
  Images,
  Link2,
  ClipboardCheck,
  Brush,
  Settings,
  Plus,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  ChevronDown,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
  Menu,
  Sun,
  Inbox,
  Upload,
  Copy,
  Trash2,
  ArrowLeft,
  RefreshCw,
  Send,
  Globe,
  FileText,
  Share2,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowUpRight,
  LockKeyhole,
  Link,
  UsersRound,
  LayoutDashboard,
  ChartNoAxesColumn,
  MessageSquareText,
} from "lucide-react";
import {
  FaInstagram as Instagram,
  FaFacebook,
  FaLinkedin,
  FaTiktok,
  FaPinterest,
  FaYoutube,
  FaThreads,
  FaXTwitter,
  FaBluesky,
  FaSnapchat,
} from "react-icons/fa6";
import { FcGoogle } from "react-icons/fc";
import "./style.css";
import "./operations.css";
import "./brand.css";
import "./approvals.css";
import "./post-studio.css";
import "./post-images.css";
import PhotoViewer from "./PhotoViewer.jsx";
import { currentSchedule, imageList } from "./image-actions.js";
import { ImagePicker, ImageActions } from "./PostImages.jsx";
import Dashboard from "./Dashboard.jsx";
import AccountHealth from "./AccountHealth.jsx";
import "./dashboard.css";
import Analytics from "./Analytics.jsx";
import { reportDay } from "./analytics.js";
import { exceptionDestination } from "./report-exceptions.js";
import ProfileMatches from "./ProfileMatches.jsx";
import {
  CalendarCheck as CalendarSources,
  EmptyMonth,
  CalendarPreviewList,
  CalendarPhoto,
} from "./CalendarRecovery.jsx";
import { nearestPostMonth } from "./calendar-recovery.js";
import SyncImpact from "./SyncImpact.jsx";
import ClientBrief from "./ClientBrief.jsx";
import "./analytics.css";
import { canMove } from "./calendar-moves.js";
import MoveDates from "./MoveDates.jsx";
import MonthGraphics from "./MonthGraphics.jsx";
import {
  copyDraft,
  destinations,
  photoLink,
  savedPhotoDetails,
  captionMax,
  captionLengthIssue,
} from "./post-tools.js";
import { CaptionMeter, PostStudio, MediaStack } from "./PostStudio.jsx";
import { referencePost, networkPeers } from "./network-additions.js";
import { Editions, NetworkGuide } from "./Editions.jsx";
import {
  editionIssue,
  additionsFor,
  localAsset,
  movie,
  planOnly,
  publishIssue,
  ruleFor,
} from "./network-rules.js";
import Reviewer from "./Reviewer.jsx";
import { CreativeStudio, VisualKit } from "./CreativeStudio.jsx";
import { canDesign, validColor, validCeiling } from "./creative.js";
import {
  ageLabel,
  reviewAges,
  reminderText,
  shareUrl,
  followUpHours,
  followUpFilter,
  needsFollowUp,
  workspaceAccess,
} from "./approvals.js";
import { SetupGuide, AddClient, needsSetup } from "./Onboarding.jsx";
import { portable, portableRequest, downloadCopy, asset } from "./portable.js";
const selectedClient = () => {
  if (portable) return portable.selected;
  try {
    return localStorage.getItem("sdm-client");
  } catch {
    return null;
  }
};
const access = portable ? {} : workspaceAccess(location.hash);
const token = access.client;
let browserDemo;
async function request(path, body) {
  if (portable) return portableRequest(path, body);
  if (
    browserDemo &&
    [
      "/api/client/sunny-side",
      "/api/change/sunny-side",
      "/api/media/sunny-side",
    ].includes(path)
  )
    return portableRequest(path, body, browserDemo);
  const form = body instanceof FormData;
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: {
      "x-sdm": "1",
      ...(token ? { "x-client": token } : {}),
      ...(path.startsWith("/api/client/") ? { "x-sdm-calendar": "1" } : {}),
      ...(!form && body ? { "Content-Type": "application/json" } : {}),
    },
    body: form ? body : JSON.stringify(body),
  });
  const value = await res.json().catch(() => null);
  if (!res.ok || !value) {
    if (res.status === 413)
      throw Error("Choose a file smaller than 4 MB for this deployment.");
    if (
      path === "/api/clients" &&
      !value &&
      res.status !== 401 &&
      res.status !== 403
    )
      throw Error(
        "The SDM server could not be reached. Check the deployment’s API routes and try again.",
      );
    throw Object.assign(
      Error(value?.message || "Unable to load. Try refreshing the page."),
      { status: res.status },
    );
  }
  if (path === "/api/clients" && Array.isArray(value.clients))
    value.clients = value.clients.map((c) => ({
      ...c,
      name: workspaceTitle(c.name),
    }));
  if (path === "/api/clients" && value.agency && !value.hosted)
    browserDemo = undefined;
  if (path === "/api/client/sunny-side" && value.localDemo)
    browserDemo = { clients: [structuredClone(value)] };
  return value;
}
const platforms = {
  instagram: ["Instagram", Instagram, "#e84173"],
  facebook: ["Facebook", FaFacebook, "#147af5"],
  googlebusiness: ["Google Business", FcGoogle],
  linkedin: ["LinkedIn", FaLinkedin, "#0a66c2"],
  twitter: ["X", FaXTwitter, "#101113"],
  pinterest: ["Pinterest", FaPinterest, "#e60023"],
  tiktok: ["TikTok", FaTiktok, "#141414"],
  youtube: ["YouTube", FaYoutube, "#f00"],
  threads: ["Threads", FaThreads],
  bluesky: ["Bluesky", FaBluesky, "#1185fe"],
  snapchat: ["Snapchat", FaSnapchat],
};
const platformName = (key) => platforms[key]?.[0] || key || "Post";
const colors = {
  Published: "#16b881",
  Scheduled: "#4085fa",
  "In review": "#f5aa24",
  Draft: "#9ca3af",
  "Changes requested": "#f56751",
  Approved: "#9067ed",
  Failed: "#d54c42",
  Partial: "#d54c42",
  Cancelled: "#81798b",
  Publishing: "#3777df",
  Connected: "#16b881",
};
const pages = [
  ["Calendar", CalendarDays],
  ["All posts", Layers],
  ["Approvals", ClipboardCheck],
  ["Media library", Images],
  ["Social accounts", Link2],
  ["Brand profile", Brush],
];
const missingDatesFilter = "Published · check date";
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) =>
  d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());

const fmt = (d, opt) => d.toLocaleDateString("en-US", opt);
const time = (s) =>
  s
    ? new Date(s).toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      })
    : "No date";
const niceDate = (s) =>
  s
    ? fmt(new Date(s), { month: "short", day: "numeric", year: "numeric" }) +
      " · " +
      time(s)
    : "Unscheduled";
const toggle = (arr, x) =>
  arr.includes(x) ? arr.filter((v) => v !== x) : [...arr, x];
const mediaOf = (c) => [
  ...new Set([...(c.library || []), ...c.posts.flatMap((p) => p.media)]),
];
function Logo({ platform, size = 16 }) {
  const [name, Icon, color] = platforms[platform] || [platform, Globe];
  return (
    <span
      title={name}
      className={"network " + platform}
      style={{ width: size, height: size, color }}
    >
      <Icon
        size={platform === "instagram" ? size * 0.92 : size}
        strokeWidth={platform === "instagram" ? 2.4 : undefined}
      />
    </span>
  );
}
function Networks({ c, p }) {
  const icons = [
    ...new Set(
      p.accounts.map(
        (id, i) =>
          c.accounts.find((x) => x.id === id)?.platform ||
          p.historicalChannels?.[i],
      ),
    ),
  ].filter(Boolean);
  return (
    <span className="networks">
      {icons.slice(0, 3).map((x) => (
        <Logo key={x} platform={x} />
      ))}
      {icons.length > 3 && <small>+{icons.length - 3}</small>}
    </span>
  );
}
function VideoPreview({ src, controls, alt, onError }) {
  const video = useRef(null);
  const [nearby, setNearby] = useState(!!controls);
  useEffect(() => {
    if (controls) return;
    const observer = new IntersectionObserver(
      ([item]) => setNearby(item.isIntersecting),
      { rootMargin: "240px" },
    );
    observer.observe(video.current);
    return () => observer.disconnect();
  }, [controls]);
  return (
    <video
      ref={video}
      src={nearby ? src : undefined}
      preload="metadata"
      aria-label={alt}
      muted={!controls}
      playsInline
      controls={controls}
      onError={onError}
    />
  );
}
function Media({
  src,
  alt = "",
  onUnavailable,
  retryPhoto = false,
  enlarge = false,
  ...props
}) {
  const [failed, fail] = useState(false),
    [blob, setBlob] = useState("");
  useEffect(() => {
    fail(false);
    if (!token || !src?.startsWith("/media/")) return;
    setBlob("");
    let live = true,
      url;
    fetch(src, { headers: { "x-client": token }, redirect: "error" })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.blob();
      })
      .then((b) => {
        if (live) setBlob((url = URL.createObjectURL(b)));
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [src]);
  useEffect(() => {
    if (src && failed) onUnavailable?.(src);
  }, [src, failed]);
  if (src && failed && retryPhoto)
    return (
      <div className="placeholder failedPhoto">
        <span role="status">{alt} · Photo unavailable</span>
        <button type="button" className="btn" onClick={() => fail(false)}>
          Retry photo
        </button>
      </div>
    );
  if (src && failed)
    return (
      <div
        className="placeholder mediaFailure"
        role="img"
        title="Media unavailable"
        aria-label={alt ? "Media unavailable: " + alt : "Media unavailable"}
      >
        <ImageOff aria-hidden="true" size={16} />
        <span>Media unavailable</span>
      </div>
    );
  if (!src)
    return (
      <div className="placeholder">
        <FileText />
      </div>
    );
  if (movie(src))
    return (
      <VideoPreview
        key={src}
        src={
          token && src.startsWith("/media/") ? blob || undefined : asset(src)
        }
        alt={alt}
        controls={props.controls}
        onError={() => fail(true)}
      />
    );
  const photo = (
    <img
      loading="lazy"
      {...props}
      alt={alt}
      src={token && src.startsWith("/media/") ? blob || undefined : asset(src)}
      onError={() => fail(true)}
    />
  );
  return enlarge && photo.props.src ? (
    <PhotoViewer key={src}>{photo}</PhotoViewer>
  ) : (
    photo
  );
}
function Avatar({ c }) {
  return c.demo ? (
    <span className="avatar sun">
      <Sun size={21} strokeWidth={2.4} />
    </span>
  ) : (
    <span className="avatar">
      {workspaceTitle(c.name)
        .split(" ")
        .slice(0, 2)
        .map((s) => s[0])
        .join("")}
    </span>
  );
}
function Dot({ s }) {
  return <i className="dot" style={{ background: colors[s] || "#a1a1aa" }} />;
}
function Badge({ s }) {
  return (
    <span className="badge">
      <Dot s={s} />
      {s}
    </span>
  );
}
function Empty({ icon: Icon = Inbox, title, children }) {
  return (
    <div className="empty">
      <Icon size={30} />
      <h3>{title}</h3>
      {children}
    </div>
  );
}
function Modal({ title, close, children, wide = false, locked = false }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (!dialog.current.contains(document.activeElement))
      dialog.current.focus();
  }, [title]);
  useEffect(() => {
    // Focus can return to the body after switching editor panels. Escape
    // must still go through this dialog's discard guard.
    const escape = (e) => {
      if (
        e.key === "Escape" &&
        !document.querySelector(".working,dialog.largePhoto[open]")
      )
        close();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [close]);
  return (
    <div
      className="shade"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <section
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={"modal " + (wide ? "wide" : "")}
      >
        <header>
          <h2>{title}</h2>
          <button
            aria-label="Close"
            className="icon"
            disabled={locked}
            onClick={close}
          >
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
function copy(value, notify, what = "link") {
  const manual = () => prompt("Copy this " + what, value);
  navigator.clipboard
    ?.writeText(value)
    .then(() =>
      notify(
        what === "link" ? "Link copied" : "Reminder copied. Nothing sent.",
      ),
    )
    .catch(manual) ?? manual();
}
function watchImagePost(c, p, meta) {
  return (
    savedPhotoDetails(c, p, meta, portable) ||
    (!!c &&
      meta?.agency === true &&
      !meta.preview &&
      !meta.readOnly &&
      !meta.reviewer &&
      !portable &&
      !c.demo &&
      referencePost(c, p))
  );
}
// A fresh posting import (not a cached refocus or brand-only sync) can
// confirm an unchanged provider version after a lost reply.
const imageKey = (c, p) =>
  JSON.stringify([c.id, p.id, p.version, c.postImport]);
function App() {
  const [meta, M] = useState(),
    [c, C] = useState(),
    [page, Page] = useState(
      portable
        ? portable.page || "Calendar"
        : {
            "/connect": "Social accounts",
            "/approvals": "Approvals",
            "/clients": "Clients",
            "/dashboard": "Dashboard",
            "/analytics": "Analytics",
            "/calendar": "Calendar",
            "/posts": "All posts",
            "/settings": "Settings",
          }[location.pathname] || "Calendar",
    ),
    [date, D] = useState(new Date()),
    [view, V] = useState("Month"),
    [calendarSource, chooseSource] = useState(""),
    [calendarError, setCalendarError] = useState(""),
    [recheck, retryCalendar] = useState(0),
    [menu, U] = useState(""),
    [modal, O] = useState(""),
    [initialMonth, setInitialMonth] = useState(""),
    [startCreative, setStartCreative] = useState(false),
    [mobile, H] = useState(false),
    [small, Small] = useState(false),
    [q, Q] = useState(""),
    [search, S] = useState(""),
    [toast, T] = useState(""),
    [fatal, F] = useState(""),
    [busy, B] = useState(false),
    [status, Status] = useState([]),
    [nets, Nets] = useState([]),
    [post, P] = useState(),
    [specific, Specific] = useState(""),
    [movePlan, setMovePlan] = useState(null);
  const [matchId, setMatchId] = useState(null);
  const [brief, setBrief] = useState(null);
  const [savingReport, setSavingReport] = useState(false);
  const [reportReturn, setReportReturn] = useState(null);
  const endingSession = useRef(false);
  const [approvalReturn, setApprovalReturn] = useState(null);
  const syncTrigger = useRef(null);
  const briefTrigger = useRef(null);
  const [matchVersion, setMatchVersion] = useState(0);
  const matchTrigger = useRef();
  const matchRunning = useRef(false);
  const matchOrigin = useRef(null);
  const matchDate = useRef(null);
  const queueGeneration = useRef(0);
  const latestQueue = useRef(null);
  const [health, setHealth] = useState({
    open: false,
    filter: "all",
    query: "",
    limit: 12,
    result: null,
    returnTo: null,
  });
  const [dashboardView, setDashboardView] = useState({
    horizon: 14,
    filter: "priority",
    query: "",
    day: null,
    limit: 10,
    expanded: null,
    returnTo: null,
    reload: 0,
  });
  const timer = useRef(),
    dirtyKit = useRef(false),
    seq = useRef(0);
  // Don't leave the shell inert if access changes while a planner is open.
  useEffect(() => {
    if (modal === "month" && !canPlanMonth(meta, c)) close();
  }, [modal, meta, c]);
  // Recalculate elapsed review hours and link availability even on an idle tab.
  const [, tick] = useState(0);
  const trackAge =
    !meta?.reviewer &&
    (["share", "day", "unscheduled"].includes(modal) ||
      ["Approvals", "All posts"].includes(page));
  useEffect(() => {
    if (!trackAge) return;
    const interval = window.setInterval(() => tick((n) => n + 1), 60_000);
    return () => window.clearInterval(interval);
  }, [trackAge]);
  function notify(m) {
    clearTimeout(timer.current);
    T(m);
    timer.current = setTimeout(() => T(""), 4000);
  }
  function close() {
    O("");
    U("");
    setInitialMonth("");
  }
  function go(p) {
    if (
      dirtyKit.current &&
      !window.confirm("Discard unsaved brand kit and profile edits?")
    )
      return false;
    // Leaving the queue while a workspace loads cancels that navigation.
    ++seq.current;
    if (p !== "Analytics") setReportReturn(null);
    if (p !== page || p !== "Approvals") setApprovalReturn(null);
    Page(p);
    chooseSource("");
    if (p === "Calendar" && c?.calendarCheck) {
      setCalendarError("hidden");
      retryCalendar((n) => n + 1);
    }
    close();
    H(false);
    S("");
    Status([]);
    Nets([]);
    window.scrollTo(0, 0);
    if (portable) {
      portable.page = p;
      return;
    }
    history.replaceState(
      null,
      "",
      ({
        "Social accounts": "/connect",
        Approvals: "/approvals",
        Clients: "/clients",
        Dashboard: "/dashboard",
        Analytics: "/analytics",
        Calendar: "/calendar",
        "All posts": "/posts",
        Settings: "/settings",
      }[p] || "/") + location.hash,
    );
  }
  async function change(
    id,
    first = false,
    destination = "Calendar",
    filter = "",
    openModal = "",
    calendarDate = null,
    queueIntent = null,
    verifiedWorkspace = null,
    fromHealth = false,
    returnOrigin = null,
  ) {
    const n = ++seq.current;
    const generation = queueGeneration.current;
    try {
      // Brief actions already fetched this workspace with the fresh evidence.
      // Commit that validated result synchronously, without another race.
      const ref = queueIntent?.ref;
      const saved =
        verifiedWorkspace ??
        (await request(
          "/api/client/" +
            encodeURIComponent(id) +
            (ref ? "?command=" + ref : ""),
        ));
      if (n !== seq.current) return;
      const next = ref ? saved.client : saved;
      if (fromHealth) {
        if (document.hidden || next.id !== id) return;
        if (
          next.calendarCheck ||
          (next.matchState && next.matchState !== "confirmed")
        )
          destination = "Calendar";
      }
      if (queueIntent) {
        if (generation !== queueGeneration.current || document.hidden) return;
        const current = freshQueueAction(
          next,
          queueIntent,
          new Date(),
          ref ? saved.row : null,
        );
        if (
          !current ||
          (ref &&
            !currentQueueAction(latestQueue.current?.get(id), queueIntent))
        ) {
          notify("This action changed. Check the refreshed queue.");
          setDashboardView((prev) => ({ ...prev, reload: prev.reload + 1 }));
          return;
        }
        destination = current.page;
        filter = current.filter;
        openModal = queueDestination(current, meta.readOnly).modal;
      }
      if (!first) {
        if (
          openModal &&
          (openModal === "matches" ||
            (next.matchState && next.matchState !== "confirmed"))
        ) {
          if (next.matchState && resolveMatch)
            return resolveMatch(next.id, queueIntent);
          openModal = "";
        }
        if (openModal === "month" && !canPlanMonth(meta, next)) openModal = "";
        if (go(destination) === false) return;
        if (fromHealth) setHealth((v) => ({ ...v, returnTo: id }));
        if (queueIntent || dashboardView.returnTo || returnOrigin)
          setDashboardView((prev) => ({
            ...prev,
            returnTo:
              returnOrigin ||
              (queueIntent?.fromBrief
                ? queueIntent.origin
                : queueIntent && {
                    id: queueIntent.id,
                    key: queueIntent.key,
                    index: queueIntent.index,
                  }),
          }));
        if (filter) Status(Array.isArray(filter) ? filter : [filter]);
        if (openModal === "month" && calendarDate)
          setInitialMonth(calendarDate.slice(0, 7));
        if (openModal) O(openModal);
      }
      C(next);
      chooseSource("");
      setCalendarError("");
      const current = today(next.zone);
      const populated =
        (next.calendarCheck ||
          fromHealth ||
          queueIntent?.key === "diagnostics" ||
          (queueIntent?.key === "connections" && destination === "Calendar") ||
          returnOrigin) &&
        nearestPostMonth(
          next.calendarCheck ? next.posts : calendarPosts(next),
          current.slice(0, 7),
        );
      D(
        new Date(
          (calendarDate ||
            (populated && populated !== current.slice(0, 7)
              ? populated + "-01"
              : current)) + "T12:00",
        ),
      );
      Q("");
      V("Month");
      if (portable) portable.selected = id;
      else if (!token && (meta?.agency || !next.demo)) {
        try {
          localStorage.setItem("sdm-client", id);
        } catch {}
      }
      return true;
    } catch (e) {
      if (
        (queueIntent || (meta?.agency && !meta.preview && !portable)) &&
        (e.status === 403 || e.status === 401)
      )
        return agencyEnded();
      if (
        n !== seq.current ||
        (queueIntent && generation !== queueGeneration.current)
      )
        return;
      if (queueIntent?.ref && e.status === 409)
        setDashboardView((v) => ({ ...v, reload: v.reload + 1 }));
      if (first) F(e.message);
      else notify(e.message);
    }
  }
  async function boot(originId) {
    const navigation = seq.current;
    const signed = meta?.agency && !meta.preview && !portable;
    try {
      const v = await request("/api/clients");
      if (signed && (!v.agency || v.preview)) return agencyEnded();
      if (navigation !== seq.current) return;
      M(v);
      if (
        (!v.agency || portable?.demo) &&
        ["Clients", "Dashboard", "Analytics"].includes(page)
      )
        go(token ? "Approvals" : "Calendar");
      await change(
        v.clients.find((x) => x.id === (originId ?? selectedClient()))?.id ||
          (v.agency && v.clients.find((x) => !x.demo)?.id) ||
          v.clients[0].id,
        true,
      );
    } catch (e) {
      if (signed && (e.status === 401 || e.status === 403))
        return agencyEnded();
      if (navigation === seq.current) F(e.message);
    }
  }
  useEffect(() => {
    boot();
    const auth = new URLSearchParams(location.search).get("auth");
    if (auth && !portable) {
      history.replaceState(null, "", location.pathname + location.hash);
      notify(
        auth === "connected"
          ? "Connected. Review sync impact when ready."
          : auth === "cancelled"
            ? "Sign-in cancelled"
            : "Connection failed. Check agency access and try again.",
      );
    }
  }, []);
  useEffect(() => {
    const key = (e) => {
      if (!modal && e.key === "Escape") {
        if (menu) U("");
        else if (!busy) {
          close();
          H(false);
        }
      }
    };
    const click = (e) => {
      if (!e.target.closest(".popwrap")) U("");
    };
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", click);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("mousedown", click);
    };
  }, [menu, busy, modal]);
  useEffect(() => {
    document.body.style.overflow = modal ? "hidden" : "";
  }, [modal]);
  async function work(fn) {
    if (busy) return;
    B(true);
    try {
      return await fn();
    } catch (err) {
      notify(err.message);
    } finally {
      B(false);
    }
  }
  async function save(
    action,
    input = {},
    message = "",
    after = close,
    prepare,
  ) {
    return work(async () => {
      const payload = prepare ? await prepare(input) : input;
      const v = await request("/api/change/" + c.id, {
        action,
        input: payload,
      }).catch(async (error) => {
        // The post may now be on hold. Show that before anything else is tried.
        if (["schedule", "check-delivery"].includes(action) && !portable)
          await request("/api/client/" + c.id).then(
            (next) => C((now) => (now?.id === next.id ? next : now)),
            () => {},
          );
        throw error;
      });
      const { notice, ...next } = v;
      C(next);
      after(next);
      if (notice || message) notify(notice || message);
      return next;
    });
  }
  // Refresh policy and source data without replacing a working post or its revision.
  function applyEditorContext(next) {
    C((current) =>
      current.id === next.id
        ? {
            ...current,
            creativeKit: next.creativeKit,
            library: next.library,
            assetInfo: { ...current.assetInfo, ...next.assetInfo },
            ...Object.fromEntries(
              writingFields.map(([key]) => [key, next[key]]),
            ),
          }
        : current,
    );
  }
  async function openGraphics() {
    const step = ++seq.current;
    await work(async () => {
      const next = await request("/api/client/" + c.id);
      if (step !== seq.current) return;
      if (
        next.id !== c.id ||
        next.localDemo !== c.localDemo ||
        !canDesign(next, agency, meta)
      )
        throw Error("Workspace access changed. Reopen this client.");
      C(next);
      U("");
      O("graphics");
    });
  }
  async function refreshStudio() {
    const next = await request("/api/client/" + c.id);
    if (next.id !== c.id || next.agencyOnly || next.localDemo !== c.localDemo)
      throw Error("Workspace access changed. Reopen this client.");
    applyEditorContext(next);
    return next;
  }
  // Keep the session check alive while inspecting a post or reviewing a
  // match. Do not discard unsaved match choices just for switching tabs.
  const watchingMatch = modal === "matches";
  // A failed read invalidates this cached post list, not the workspace
  // forever. A fresh client response supplies a new list.
  const staleDetails = useRef(new WeakSet());
  const pendingImages = useRef(new Set());
  const workingVersions = useRef(null);
  const detailPost =
    modal === "edit" && watchImagePost(c, post, meta) ? post : null;
  const refreshModal =
    c?.calendarCheck &&
    page === "Calendar" &&
    ["day", "unscheduled", "matches"].includes(modal)
      ? ""
      : modal;
  useEffect(() => {
    if (!c || busy || meta?.reviewer) return;
    if (
      !watchingMatch &&
      (refreshModal
        ? !["edit", "month", "ai", "import", "share"].includes(refreshModal)
        : !["Approvals", "All posts", "Calendar"].includes(page))
    )
      return;
    let active = true,
      waiting = false,
      generation = 0;
    const monitoring =
      (watchingMatch || (page === "Calendar" && !!c.calendarCheck)) &&
      meta.agency &&
      !meta.preview &&
      !portable;
    const refresh = async () => {
      if (document.hidden) {
        if (monitoring) {
          generation++;
          waiting = false;
          ++seq.current;
          O((current) => (current === "matches" ? current : ""));
          setCalendarError("hidden");
        }
        return;
      }
      // A newer detail check supersedes a slow one; don't drop a refocus.
      if (waiting && !detailPost) return;
      waiting = true;
      const run = ++generation;
      const navigation = seq.current;
      if (detailPost) workingVersions.current?.("checking");
      try {
        // A verification result stays protected after the current hold
        // clears, including when a practice client is behind the dialog.
        if (watchingMatch) {
          const roster = await request("/api/clients");
          if (!roster.agency || roster.preview || roster.readOnly)
            return agencyEnded();
          if (!active || run !== generation) return;
        }
        const next = await request("/api/client/" + c.id);
        if (!active || run !== generation || navigation !== seq.current) return;
        if (next.id !== c.id) {
          if (detailPost)
            throw Error("Couldn’t confirm the current workspace.");
          return;
        }
        if (monitoring) {
          if (matchRunning.current) return;
          setCalendarError("");
          // A resolved hold invalidates all preview dialogs, including
          // match choices made against the previous ownership snapshot.
          if (!!c.calendarCheck !== !!next.calendarCheck) {
            O("");
            chooseSource("");
            Status([]);
            Nets([]);
            notify("Profile check updated. Showing the latest calendar.");
          }
        }
        if (detailPost) {
          const changed =
            next.zone !== c.zone || !watchImagePost(next, detailPost, meta);
          // Network drafts are volatile edits, not a read-only detail view.
          // Keep text on a failed recheck, never across a hold or access loss.
          if (
            workingVersions.current &&
            !next.calendarCheck &&
            !next.agencyOnly &&
            (!next.matchState || next.matchState === "confirmed") &&
            !next.posts?.some(
              (row) => row.id === detailPost.id && row.agencyOnly,
            )
          ) {
            workingVersions.current(changed ? "changed" : "", next);
            if (!changed) C(next);
            else staleDetails.current.add(c.posts);
            return;
          }
          if (changed) {
            O("");
            notify(
              "Post details changed. Reopen the post to see the latest version.",
            );
          }
          C(next);
        } else if (!watchingMatch && refreshModal && refreshModal !== "share")
          applyEditorContext(next);
        else C(next);
      } catch (e) {
        if (
          meta.agency &&
          !meta.preview &&
          !portable &&
          (e.status === 401 || e.status === 403)
        )
          return agencyEnded();
        if (!active || run !== generation || navigation !== seq.current) return;
        if (detailPost) {
          staleDetails.current.add(c.posts);
          if (workingVersions.current) {
            workingVersions.current("failed");
            return;
          }
          O("");
          notify(
            "Couldn’t recheck this post. Refresh the workspace before reopening.",
          );
        } else if (monitoring && !matchRunning.current) {
          O((current) => (current === "matches" ? current : ""));
          setCalendarError("Couldn’t recheck the saved calendar.");
        } else notify(e.message);
      } finally {
        if (run === generation) waiting = false;
      }
    };
    window.addEventListener("focus", refresh);
    let interval;
    if (monitoring) {
      document.addEventListener("visibilitychange", refresh);
      interval = setInterval(refresh, 60000);
      if (calendarError || document.hidden) refresh();
    }
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [
    c?.id,
    !!c?.calendarCheck,
    page,
    refreshModal,
    detailPost,
    detailPost && c.posts,
    watchingMatch,
    busy,
    meta?.reviewer,
    recheck,
  ]);
  if (fatal)
    return (
      <Empty title={fatal}>
        <button className="btn" onClick={() => location.reload()}>
          Try again
        </button>
      </Empty>
    );
  if (!c) return <div className="loader">{toast || "Loading calendar…"}</div>;
  if (meta.reviewer)
    return (
      <Reviewer
        initial={c}
        request={request}
        mark={asset("/mark.svg")}
        Media={Media}
        channel={({ platform, displayName }) => (
          <>
            {platform && <Logo platform={platform} size={18} />}
            {displayName || platforms[platform]?.[0] || platform}
          </>
        )}
      />
    );
  const agency = meta.agency;
  const agencyName = meta.branding?.name || "Your agency";
  const operator = meta.branding?.operator || "Agency operator";
  const matchingHold = c.matchState && c.matchState !== "confirmed";
  const previewCalendar = !!(
    matchingHold &&
    c.calendarCheck &&
    agency &&
    !meta.preview &&
    !portable &&
    page === "Calendar"
  );
  const savedPosts = previewCalendar && calendarError ? [] : c.posts;
  const source =
    previewCalendar &&
    savedPosts.some((p) => p.calendarSource === calendarSource)
      ? calendarSource
      : "";
  const posts = source
    ? savedPosts.filter((p) => p.calendarSource === source)
    : savedPosts;
  const review = posts.filter((p) => p.status === "In review" && !p.agencyOnly);
  const now = Date.now();
  const due = review.filter((p) => needsFollowUp(p, now)).length;
  const filtered = posts.filter(
    (p) =>
      (!status.length ||
        status.includes(p.status) ||
        (status.includes(missingDatesFilter) &&
          p.status === "Published" &&
          !p.agencyOnly &&
          !reportDay(p.when)) ||
        (status.includes(followUpFilter) && needsFollowUp(p, now))) &&
      (!nets.length ||
        p.accounts.some((id, i) =>
          nets.includes(
            c.accounts.find((a) => a.id === id)?.platform ||
              p.historicalChannels?.[i],
          ),
        )) &&
      (!search ||
        [p.caption, p.note].some((s) =>
          s?.toLowerCase().includes(search.toLowerCase()),
        )),
  );
  const unscheduled = filtered.filter((p) => !p.when);
  const approvalStates = ["In review", "Changes requested", "Approved"];
  const approvalList = filtered
    .filter((p) => !p.agencyOnly && approvalStates.includes(p.status))
    .sort(
      (a, b) =>
        approvalStates.indexOf(a.status) - approvalStates.indexOf(b.status),
    );
  const filterCount = status.length + nets.length;
  const changeMenu = (m) => {
    Q("");
    U(menu === m ? "" : m);
  };
  const edit = (p, when = "", creative = false) => {
    if (staleDetails.current.has(c.posts) && watchImagePost(c, p, meta))
      return notify("Refresh the workspace before reopening this post.");
    setStartCreative(creative);
    P(
      plainPost(p) || {
        caption: "",
        media: [],
        accounts: [],
        when: when ? when + "T09:00" : "",
        status: "Draft",
      },
    );
    O("edit");
    U("");
  };
  const openDay = (d) => {
    if (previewCalendar) ++seq.current;
    Specific(d);
    O("day");
  };
  const canSync =
    agency &&
    !meta.preview &&
    !meta.readOnly &&
    !portable &&
    (meta.connected.zuops || meta.connected.zernio);
  function closeSync() {
    close();
    const trigger = syncTrigger.current;
    requestAnimationFrame(() => trigger?.isConnected && trigger.focus());
  }
  const shared = {
    previewSync: canSync
      ? (event) => {
          if (busy || modal) return;
          ++seq.current;
          syncTrigger.current = event.currentTarget;
          O("sync");
        }
      : null,
    c,
    meta,
    agency,
    now,
    save,
    notify,
    work,
    busy,
    openGraphics,
    edit,
    close,
    go,
    O,
    C,
    posts,
  };
  const counts = (s) => posts.filter((p) => p.status === s).length;
  const nav = ([name, Icon]) => (
    <button
      key={name}
      title={name}
      aria-current={page === name ? "page" : undefined}
      className={"nav " + (page === name ? "active" : "")}
      onClick={() => go(name)}
    >
      <Icon />
      <span>{name}</span>
      {name === "Approvals" && review.length > 0 && <b>{review.length}</b>}
    </button>
  );
  const filters = (
    <div className="popwrap">
      <button
        className={"btn " + (filterCount ? "tinted" : "")}
        onClick={() => changeMenu("filters")}
      >
        <SlidersHorizontal />
        Filters{filterCount > 0 && <b>{filterCount}</b>}
      </button>
      {menu === "filters" && (
        <div className="pop right filters">
          <div className="between">
            <strong>Status</strong>
            <button
              className="text"
              onClick={() => {
                Status([]);
                Nets([]);
              }}
            >
              Reset
            </button>
          </div>
          {Object.keys(colors)
            .filter((s) => counts(s))
            .map((s) => (
              <button
                key={s}
                onClick={() =>
                  Status(
                    toggle(
                      status.filter(
                        (x) => x !== followUpFilter && x !== missingDatesFilter,
                      ),
                      s,
                    ),
                  )
                }
              >
                <Dot s={s} />
                {s}
                {status.includes(s) && <Check />}
              </button>
            ))}
          <strong>Networks</strong>
          {[
            ...new Set(
              [
                ...c.accounts.map((a) => a.platform),
                ...posts.flatMap((p) => p.historicalChannels || []),
              ].filter(Boolean),
            ),
          ].map((x) => (
            <button key={x} onClick={() => Nets(toggle(nets, x))}>
              <Logo platform={x} />
              {platforms[x]?.[0] || x}
              {nets.includes(x) && <Check />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const cal = page === "Calendar";
  const agencyNavigation = agency && !portable?.demo;
  const resolveMatch =
    agencyNavigation && !portable && !meta.preview && !meta.readOnly
      ? (id, origin = null) => {
          ++seq.current;
          matchOrigin.current = origin;
          matchDate.current =
            page === "Calendar" && c.id === id
              ? modal === "day"
                ? specific
                : iso(date)
              : null;
          matchTrigger.current = document.activeElement;
          setMatchId(id);
          O("matches");
        }
      : null;
  const dashboard = agencyNavigation && page === "Dashboard";
  const settingUp = dashboard && !portable && !token && needsSetup(meta);
  const healthOpen = dashboard && !!resolveMatch && health.open;
  function verifyGroups(event) {
    if (busy || modal || !resolveMatch || !dashboard || document.hidden) return;
    ++seq.current;
    clearTimeout(timer.current);
    T("");
    syncTrigger.current = event.currentTarget;
    O("verifyAll");
  }
  function toggleHealth(open) {
    ++seq.current;
    ++queueGeneration.current;
    setHealth((v) => ({ ...v, open, returnTo: null }));
    window.scrollTo(0, 0);
  }
  const analytics = agencyNavigation && page === "Analytics";
  const directory =
    agencyNavigation && (page === "Clients" || dashboard || analytics);
  const showBrief =
    agencyNavigation && (portable || !meta.preview)
      ? (x, index) => {
          ++seq.current;
          briefTrigger.current = document.activeElement;
          setBrief({
            id: x.id,
            name: x.sourceName ?? x.name,
            horizon: dashboardView.horizon,
            origin: dashboard
              ? { id: x.id, key: "brief", index }
              : dashboardView.returnTo,
          });
          O("brief");
        }
      : null;
  const inlineBrief =
    showBrief &&
    !directory &&
    !matchingHold &&
    !c.demo &&
    !c.agencyOnly &&
    ["Calendar", "All posts", "Approvals"].includes(page);
  // The navigation target and workspace come from one authenticated read.
  // Even an obsolete request must clear private state on loss of access.
  async function followException(row, period, view, refresh) {
    if (!analytics || !resolveMatch || !row.review.check) return;
    const n = ++seq.current;
    try {
      const result = await request(
        "/api/agency/report-exceptions/" +
          period +
          "/" +
          encodeURIComponent(row.id) +
          "?check=" +
          encodeURIComponent(row.review.check),
      );
      if (n !== seq.current || document.hidden) return;
      const target = exceptionDestination(row, result);
      if (!target)
        throw Object.assign(Error("The exception changed."), { status: 409 });
      if (target === "matches")
        return resolveMatch(row.id, { exception: true });
      // Agency integrations are global. Don't select a held workspace or
      // attach its posts and links just to offer an explicit sync.
      const opened =
        target === "Settings"
          ? go(target) !== false
          : await change(
              row.id,
              false,
              target,
              missingDatesFilter,
              "",
              null,
              null,
              result.client,
            );
      if (opened)
        setReportReturn({
          period,
          view,
          id: row.id,
          page: target,
          label: row.label,
        });
    } catch (error) {
      if (error.status === 401 || error.status === 403) return agencyEnded();
      if (n !== seq.current) return;
      if (error.status === 409 || error.status === 404) {
        notify("This exception changed. Check the refreshed list.");
        refresh();
      } else notify(error.message);
    }
  }
  const syncOnly = page === "Settings" && reportReturn?.page === "Settings";
  const backToExceptions =
    syncOnly || (reportReturn?.id === c.id && reportReturn?.page === page);
  const backToQueue =
    dashboardView.returnTo?.id === c.id ||
    (page === "Settings" && dashboardView.returnTo?.matching);
  const refreshAfterMatch = () => refreshAgency();
  const refreshAgency = async (current = () => true) => {
    // Refresh the current workspace while this dialog is locked.
    // This is not navigation; Analytics can cancel navigation on refresh.
    ++seq.current;
    try {
      const roster = await request("/api/clients");
      if (!roster.agency || roster.preview || roster.readOnly)
        return agencyEnded();
      if (!current()) return false;
      const latest = await request("/api/client/" + c.id);
      if (latest.id !== c.id) return agencyEnded();
      if (!current()) return false;
      M(roster);
      C(latest);
      chooseSource("");
      Status([]);
      Nets([]);
      S("");
      setCalendarError(document.hidden ? "hidden" : "");
      setMatchVersion((n) => n + 1);
      setDashboardView((prev) => ({
        ...prev,
        reload: prev.reload + 1,
      }));
      return true;
    } catch (e) {
      if (e.status === 401 || e.status === 403) return agencyEnded();
      return false;
    } finally {
      if (current()) {
        ++seq.current;
        matchRunning.current = false;
        retryCalendar((n) => n + 1);
      }
    }
  };
  function advanceGroup() {
    const { batch } = matchOrigin.current;
    const index = batch.index + 1;
    if (index === batch.groups.length) {
      setDashboardView((v) => ({ ...v, reload: v.reload + 1 }));
      setHealth((v) => ({
        ...v,
        open: true,
        returnTo: null,
        focusGroups: true,
      }));
      close();
      notify(
        "Review complete. Saved groups are listed under Profile verification.",
      );
      return;
    }
    matchOrigin.current = { batch: { ...batch, index } };
    setMatchId(batch.groups[index][0]);
  }
  function agencyEnded() {
    endingSession.current = true;
    ++seq.current;
    F("Your agency session ended. Sign in again.");
    C(null);
    M(null);
    location.reload();
  }
  return (
    <div
      style={
        watchingMatch && calendarError && !previewCalendar
          ? { visibility: "hidden" }
          : undefined
      }
      className={
        "app " + (small ? "collapsed " : "") + (mobile ? "showNav" : "")
      }
    >
      {watchingMatch && calendarError && !previewCalendar && (
        <div className="shade" style={{ visibility: "visible" }}>
          <button className="btn" onClick={() => retryCalendar((n) => n + 1)}>
            {calendarError === "hidden"
              ? "Checking access…"
              : "Retry access check"}
          </button>
        </div>
      )}
      {mobile && (
        <button
          type="button"
          aria-label="Close navigation"
          className="veil"
          onClick={() => H(false)}
        />
      )}
      <aside inert={!!modal || savingReport}>
        <div className="brand">
          <img src={asset("/mark.svg")} alt="" /> <span>SDM Social</span>
          <button
            className="icon mobile"
            aria-label="Close navigation"
            onClick={() => H(false)}
          >
            <X />
          </button>
        </div>
        {agencyNavigation && (
          <nav aria-label="Agency" className="agencyNav">
            {nav(["Dashboard", LayoutDashboard])}
            {nav(["Analytics", ChartNoAxesColumn])}
            {nav(["Clients", UsersRound])}
          </nav>
        )}
        {agencyNavigation && (
          <div className="agencyContext">Client workspace</div>
        )}
        <div className="popwrap client">
          <button
            className="clientBtn"
            disabled={meta.clients.length === 1 && (!meta.login || !!token)}
            onClick={() => {
              Small(false);
              changeMenu("clients");
            }}
          >
            <Avatar c={c} />
            <span>{workspaceTitle(c.name)}</span>
            {(meta.clients.length > 1 || (meta.login && !token)) && (
              <ChevronsUpDown size={15} />
            )}
          </button>
          {menu === "clients" && (
            <div className="pop clientList">
              <label className="search">
                <Search />
                <input
                  placeholder="Search clients…"
                  autoFocus
                  value={q}
                  onChange={(e) => Q(e.target.value)}
                />
              </label>
              <small>{meta.clients.length} workspaces</small>
              {meta.clients
                .filter((x) => x.name.toLowerCase().includes(q.toLowerCase()))
                .sort(
                  (a, b) =>
                    Number(!!b.demo) - Number(!!a.demo) ||
                    a.name.localeCompare(b.name),
                )
                .map((x) => (
                  <button key={x.id} onClick={() => change(x.id)}>
                    <Avatar c={x} />
                    <span>
                      {x.name}
                      <small>
                        {x.demo
                          ? "Demo"
                          : x.workspace
                            ? x.zernio
                              ? "ZUOPS · Zernio"
                              : "ZUOPS"
                            : "Zernio"}
                      </small>
                    </span>
                    {x.id === c.id && <Check />}
                  </button>
                ))}
              {!agency && meta.login && !token && (
                <button onClick={() => O("login")}>Agency sign in</button>
              )}
            </div>
          )}
        </div>
        <nav>
          {pages.slice(0, 4).map(nav)}
          <hr />
          {pages.slice(4).map(nav)}
        </nav>
        {!directory && (
          <div className="statusBox">
            <h4>Post status</h4>
            {Object.keys(colors)
              .filter((s, i) => i < 4 || counts(s))
              .map((s) => (
                <button
                  key={s}
                  className={status.includes(s) ? "on" : ""}
                  onClick={() => {
                    if (
                      !cal &&
                      page !== "All posts" &&
                      go("All posts") === false
                    )
                      return;
                    Status(
                      toggle(
                        status.filter(
                          (x) =>
                            x !== followUpFilter && x !== missingDatesFilter,
                        ),
                        s,
                      ),
                    );
                    H(false);
                  }}
                >
                  <Dot s={s} />
                  {s}
                  {status.includes(s) && <Check />}
                </button>
              ))}
          </div>
        )}
        <div className="foot">
          {nav(["Settings", Settings])}
          <div className="user">
            <span className="avatar">
              {(agency ? operator : workspaceTitle(c.name))
                .charAt(0)
                .toUpperCase()}
            </span>
            <span>
              <strong>{agency ? operator : workspaceTitle(c.name)}</strong>
              <small>{agency ? agencyName : "Client workspace"}</small>
            </span>
            <button
              className="icon"
              aria-label="Toggle sidebar"
              onClick={() => Small(!small)}
            >
              {small ? <PanelLeftOpen /> : <PanelLeftClose />}
            </button>
          </div>
        </div>
      </aside>
      <main
        inert={
          !!modal && !(previewCalendar && calendarError && modal === "matches")
        }
      >
        {!token &&
          ((c.localDemo && !directory) || (meta.hosted && meta.readOnly)) && (
            <div className="copybar">
              <span>
                {c.demo && !directory
                  ? "Practice calendar · Changes stay in this tab."
                  : "Read-only · Connect a Postgres database in Vercel to save changes."}
              </span>
              {c.demo && !agency && !meta.login && page !== "Settings" && (
                <button className="btn" onClick={() => go("Settings")}>
                  Agency setup
                </button>
              )}
              {agency && c.demo && !directory && (
                <button className="btn" onClick={() => go("Clients")}>
                  View clients
                </button>
              )}
            </div>
          )}
        {portable && !analytics && (
          <div className="copybar">
            <span>
              <strong>
                {portable.demo ? "Practice workspace" : "Private agency copy"}
              </strong>{" "}
              · Changes stay in this tab until you save a copy.
            </span>
            {!portable.demo && (
              <button className="btn" onClick={downloadCopy}>
                <Copy />
                Save a copy
              </button>
            )}
          </div>
        )}
        {resolveMatch && approvalReturn?.id === c.id && !directory && (
          <div className="dailyReturn">
            <button
              className="text"
              onClick={() => {
                if (
                  busy ||
                  modal ||
                  document.hidden ||
                  go("Dashboard") === false
                )
                  return;
                setApprovalReturn({ view: approvalReturn.view });
                ++queueGeneration.current;
                O("agencyApprovals");
              }}
            >
              <ArrowLeft size={15} />
              {approvalReturn.view?.execution
                ? "Back to work queue"
                : approvalReturn.view?.timing
                  ? "Back to scheduling center"
                  : approvalReturn.view?.daily
                    ? "Back to daily follow-up"
                    : "Back to approval center"}
            </button>
          </div>
        )}
        {agencyNavigation && backToExceptions && (
          <div className="dailyReturn">
            <button className="text" onClick={() => go("Analytics")}>
              <ArrowLeft size={15} />
              Back to exceptions
            </button>
            <span>
              {reportReturn.label}
              {page === "All posts" && status.includes(missingDatesFilter)
                ? " · Published without usable dates · All months"
                : ""}
            </span>
          </div>
        )}
        {agencyNavigation &&
          !directory &&
          !backToExceptions &&
          (backToQueue ||
            inlineBrief ||
            (health.open && health.returnTo === c.id)) && (
            <div className="dailyReturn">
              {health.open && health.returnTo === c.id && (
                <button className="text" onClick={() => go("Dashboard")}>
                  <ArrowLeft size={15} /> Back to account health
                </button>
              )}
              {backToQueue && (
                <button className="text" onClick={() => go("Dashboard")}>
                  <ArrowLeft size={15} /> Back to queue
                </button>
              )}
              <span>
                {backToQueue && dashboardView.returnTo?.matching
                  ? "Profile matching"
                  : workspaceTitle(c.name)}
              </span>
              {inlineBrief && (
                <button className="briefLink" onClick={() => showBrief(c)}>
                  Client brief <ChevronRight size={14} />
                </button>
              )}
            </div>
          )}
        {matchingHold && !previewCalendar && !directory && !syncOnly && (
          <div className="copybar">
            <span>
              Profile ownership unconfirmed. Sharing and publishing are paused.
            </span>
            {resolveMatch && (
              <button className="btn" onClick={() => resolveMatch(c.id)}>
                {c.matchState === "pending"
                  ? "Finish verification"
                  : "Review match"}
              </button>
            )}
          </div>
        )}
        <header className="top" inert={savingReport}>
          <button
            className="icon mobile"
            aria-label="Open navigation"
            onClick={() => H(true)}
          >
            <Menu />
          </button>
          <h1>
            {dashboard
              ? resolveMatch && !healthOpen
                ? "Command center"
                : "Agency dashboard"
              : page}
          </h1>
          <div className="actions">
            {syncOnly ? null : analytics ? (
              <button className="btn" onClick={() => go("Dashboard")}>
                <LayoutDashboard />
                Dashboard
              </button>
            ) : healthOpen ? (
              <button className="btn" onClick={() => toggleHealth(false)}>
                <ArrowLeft size={15} /> Daily queue
              </button>
            ) : dashboard ? (
              <button className="btn primary" onClick={() => go("Clients")}>
                <UsersRound />
                View clients
              </button>
            ) : directory ? (
              <button className="btn" onClick={() => go("Settings")}>
                <Settings />
                Agency settings
              </button>
            ) : (
              <>
                {!agency && !token && meta.login && (
                  <button
                    className="btn"
                    title="Agency sign in"
                    onClick={() => O("login")}
                  >
                    <LockKeyhole />
                    <span>Agency sign in</span>
                  </button>
                )}
                {agency &&
                  !portable &&
                  !c.demo &&
                  !c.agencyOnly &&
                  !matchingHold && (
                    <button
                      title="Share with client"
                      className="btn"
                      onClick={() => O("share")}
                    >
                      <Share2 />
                      <span>Share</span>
                    </button>
                  )}
                {!c.agencyOnly && !matchingHold && (
                  <>
                    {cal && canPlanMonth(meta, c) && (
                      <button
                        className="btn monthButton"
                        aria-label="Plan month"
                        title="Plan month"
                        onClick={() => O("month")}
                      >
                        <CalendarDays />
                        <span>Plan month</span>
                      </button>
                    )}
                    <button
                      className="btn ai"
                      title={
                        portable ? "Plan from templates" : "Generate with AI"
                      }
                      onClick={() => O("ai")}
                    >
                      <Sparkles />{" "}
                      <span>
                        {portable ? "Plan posts" : "Generate with AI"}
                      </span>
                    </button>
                    <button className="btn primary" onClick={() => edit()}>
                      <Plus />
                      Create post
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </header>
        <div className="workspace" key={c.id + page}>
          {analytics && !portable && meta.preview ? (
            <Empty title="Sign in to review monthly reports">
              <button className="btn" onClick={() => go("Settings")}>
                Agency setup
              </button>
            </Empty>
          ) : analytics ? (
            <Analytics
              resume={reportReturn}
              followException={resolveMatch ? followException : null}
              savingReport={savingReport}
              setSavingReport={setSavingReport}
              readOnly={meta.readOnly}
              matchVersion={matchVersion}
              cancelNavigation={() => {
                // The match dialog owns the access check while the report
                // behind it refreshes on focus or visibility changes.
                if (!watchingMatch) ++seq.current;
              }}
              request={request}
              offline={!!portable}
              onRevoked={agencyEnded}
              change={change}
            />
          ) : healthOpen ? (
            <AccountHealth
              key={dashboardView.reload}
              view={health}
              update={setHealth}
              request={request}
              modal={modal}
              onRevoked={agencyEnded}
              invalidate={() => {
                ++seq.current;
              }}
              selected={c.id}
              onRoster={M}
              match={resolveMatch}
              open={(id, target) =>
                change(id, false, target, "", "", null, null, null, true)
              }
              verify={verifyGroups}
              settings={() => go("Settings")}
            />
          ) : directory ? (
            <>
              {settingUp && (
                <SetupGuide
                  meta={meta}
                  go={go}
                  busy={busy}
                  previewSync={shared.previewSync}
                  openAdd={() => O("add-client")}
                  openClient={(id) => change(id, false, "Social accounts")}
                />
              )}
              <ClientDirectory
                setup={settingUp}
                key={dashboard ? "dashboard" : "clients"}
                latestQueue={latestQueue}
                openApprovals={(daily = false) => {
                  if (busy || modal || document.hidden) return;
                  setApprovalReturn(daily ? { view: { daily: true } } : null);
                  ++seq.current;
                  ++queueGeneration.current;
                  O("agencyApprovals");
                }}
                openPrep={() => {
                  if (busy || modal || document.hidden) return;
                  ++seq.current;
                  ++queueGeneration.current;
                  O("prep");
                }}
                verifyGroups={verifyGroups}
                openHealth={resolveMatch ? () => toggleHealth(true) : null}
                showBrief={showBrief}
                resolveMatch={resolveMatch}
                {...shared}
                onRoster={M}
                onRevoked={agencyEnded}
                dashboard={dashboard}
                cancelNavigation={() => {
                  ++queueGeneration.current;
                }}
                dashboardView={dashboardView}
                setDashboardView={setDashboardView}
                change={change}
                modal={modal}
              />
            </>
          ) : previewCalendar && calendarError ? (
            <Empty
              title={
                calendarError === "hidden"
                  ? "Checking saved calendar…"
                  : calendarError
              }
            >
              <button
                className="btn"
                onClick={() => retryCalendar((n) => n + 1)}
              >
                Retry
              </button>
            </Empty>
          ) : matchingHold && !previewCalendar && page !== "Settings" ? (
            <Empty title="Confirm profile ownership first">
              <p>
                {c.calendarCheck
                  ? "You can still inspect saved posts on the agency calendar."
                  : "Local posts and media are kept here. Check the profile match in the signed-in agency workspace."}
              </p>
              {c.calendarCheck ? (
                <button className="btn" onClick={() => go("Calendar")}>
                  View saved calendar
                </button>
              ) : (
                <button className="btn" onClick={() => go("Settings")}>
                  Open Settings
                </button>
              )}
            </Empty>
          ) : cal ? (
            <>
              {previewCalendar && (
                <CalendarSources
                  c={c}
                  posts={savedPosts}
                  source={source}
                  select={(value) => {
                    ++seq.current;
                    chooseSource(value);
                    Status([]);
                    Nets([]);
                    S("");
                    const nearest = nearestPostMonth(
                      savedPosts.filter(
                        (p) => !value || p.calendarSource === value,
                      ),
                      iso(date).slice(0, 7),
                    );
                    if (nearest) D(new Date(nearest + "-01T12:00"));
                    V("Month");
                  }}
                  change={change}
                  review={resolveMatch}
                />
              )}
              {agency &&
                !matchingHold &&
                !c.demo &&
                !c.agencyOnly &&
                !c.posts.some((p) => !p.agencyOnly) && (
                  <SetupSteps {...shared} />
                )}
              <Calendar
                {...shared}
                preview={previewCalendar}
                onRevoked={agencyEnded}
                O={(name) => {
                  if (previewCalendar) ++seq.current;
                  O(name);
                }}
                reset={() => {
                  Status([]);
                  Nets([]);
                  S("");
                  chooseSource("");
                }}
                date={date}
                D={(value) => {
                  if (previewCalendar) ++seq.current;
                  D(value);
                }}
                view={view}
                V={(value) => {
                  if (previewCalendar) ++seq.current;
                  V(value);
                }}
                filtered={filtered}
                filters={filters}
                menu={menu}
                changeMenu={changeMenu}
                U={U}
                unscheduled={unscheduled}
                openDay={openDay}
                openMoves={(posts, day) => {
                  setMovePlan({ posts, day });
                  U("");
                  O("move");
                }}
              />
            </>
          ) : page === "All posts" || page === "Approvals" ? (
            <>
              <div className="toolbar">
                <label className="search">
                  <Search />
                  <input
                    placeholder="Search posts…"
                    value={search}
                    onChange={(e) => S(e.target.value)}
                  />
                </label>
                <div className="actions">
                  {page === "All posts" && canDesign(c, agency, meta) && (
                    <button className="btn csOpen" onClick={openGraphics}>
                      <Brush />
                      Month graphics
                    </button>
                  )}
                  {page === "Approvals" &&
                  !!approvalList.find((p) => p.status === "In review") ? (
                    <button
                      className="btn primary"
                      onClick={() => edit(approvalList[0])}
                    >
                      <ClipboardCheck />
                      Start review
                    </button>
                  ) : (
                    !c.agencyOnly && (
                      <button className="btn" onClick={() => O("import")}>
                        <Upload />
                        Import
                      </button>
                    )
                  )}
                  {filters}
                </div>
              </div>
              {page === "Approvals" && agency && !!review.length && (
                <FollowUp {...shared} />
              )}
              {page === "Approvals" && (
                <div className="reviewStats">
                  {agency && (status.includes(followUpFilter) || due > 0) && (
                    <button
                      aria-pressed={status.includes(followUpFilter)}
                      onClick={() =>
                        Status(
                          status.includes(followUpFilter)
                            ? []
                            : [followUpFilter],
                        )
                      }
                    >
                      {followUpFilter} <strong>{due}</strong>
                    </button>
                  )}
                  {approvalStates.map((label) => (
                    <button
                      key={label}
                      aria-pressed={status.includes(label)}
                      onClick={() =>
                        Status(
                          status.length === 1 && status[0] === label
                            ? []
                            : [label],
                        )
                      }
                    >
                      <Dot s={label} />
                      {label}{" "}
                      <strong>
                        {
                          posts.filter(
                            (p) => p.status === label && !p.agencyOnly,
                          ).length
                        }
                      </strong>
                    </button>
                  ))}
                </div>
              )}
              {(filterCount || search) &&
              !(page === "All posts" ? filtered : approvalList).length ? (
                <Empty title="No matching posts">
                  <button
                    className="text"
                    onClick={() => {
                      S("");
                      Status([]);
                      Nets([]);
                    }}
                  >
                    Clear filters and search
                  </button>
                </Empty>
              ) : (
                <PostList
                  {...shared}
                  textOnly={backToExceptions || !!approvalReturn?.view?.timing}
                  list={page === "All posts" ? filtered : approvalList}
                />
              )}
            </>
          ) : page === "Media library" ? (
            <Library {...shared} />
          ) : page === "Social accounts" ? (
            <Accounts
              key={c.id}
              {...shared}
              onConnected={() =>
                M((prev) => ({
                  ...prev,
                  clients: prev.clients.map((x) =>
                    x.id === c.id ? { ...x, connected: true } : x,
                  ),
                }))
              }
            />
          ) : page === "Brand profile" ? (
            <Brand key={c.id} {...shared} dirtyKit={dirtyKit} />
          ) : (
            <SettingsPage {...shared} boot={boot} syncOnly={syncOnly} />
          )}
        </div>
      </main>
      {modal === "graphics" && canDesign(c, agency, meta) && (
        <MonthGraphics
          key={c.id}
          {...shared}
          Modal={Modal}
          initialMonth={page === "Calendar" ? iso(date).slice(0, 7) : ""}
          refreshStudio={refreshStudio}
          upload={(file, graphic) => uploadPhoto(c, C, file, graphic)}
        />
      )}
      {modal === "move" && (agency || c.demo) && movePlan && (
        <MoveDates
          Modal={Modal}
          plan={movePlan}
          {...shared}
          onSaved={(when) => {
            D(new Date(when.slice(0, 10) + "T12:00"));
            Status([]);
            Nets([]);
            S("");
            close();
            setMovePlan(null);
          }}
        />
      )}
      {modal === "edit" && (
        <Editor
          key={post.id || "new"}
          timingPlan={approvalReturn?.view?.timing}
          startCreative={startCreative}
          detailPost={savedPhotoDetails(c, post, meta, portable) ? post : null}
          pendingImages={pendingImages.current}
          workingVersions={workingVersions}
          agencyEnded={agencyEnded}
          refreshStudio={refreshStudio}
          {...shared}
          p={post}
          P={P}
          queue={
            page === "Approvals"
              ? approvalList.filter((p) => p.status === "In review")
              : []
          }
        />
      )}
      {modal === "ai" && <Generator {...shared} />}
      {modal === "month" && canPlanMonth(meta, c) && (
        <MonthBuilder
          initialMonth={initialMonth}
          Modal={Modal}
          Planner={Planner}
          Channels={PlanChannels}
          request={request}
          key={c.id}
          {...shared}
        />
      )}
      {modal === "import" && <Importer {...shared} />}
      {modal === "brief" && showBrief && brief && (
        <ClientBrief
          key={brief.id}
          target={brief}
          revision={() => queueGeneration.current}
          Modal={Modal}
          request={request}
          offline={!!portable}
          readOnly={meta.readOnly}
          onRevoked={agencyEnded}
          close={() => {
            ++seq.current;
            close();
            requestAnimationFrame(() => {
              (briefTrigger.current?.isConnected
                ? briefTrigger.current
                : document.querySelector(".dashQueue")
              )?.focus();
            });
          }}
          open={async (intent, workspace) => {
            const success = await change(
              brief.id,
              false,
              intent.page,
              "",
              intent.modal,
              intent.date,
              { ...intent, fromBrief: true, origin: brief.origin },
              workspace,
            );
            if (!success)
              throw Error(
                "This action is no longer current. Refresh the brief and try again.",
              );
          }}
        />
      )}
      {modal === "agencyApprovals" && dashboard && resolveMatch && (
        <ApprovalCenter
          Modal={Modal}
          request={request}
          roster={meta.clients}
          onRevoked={agencyEnded}
          refresh={refreshAgency}
          resume={approvalReturn?.view}
          open={(client, page, filter, view, latest, proposal) => {
            if (latest) M(latest);
            change(client.id, false, page, filter, "", null, null, client);
            setApprovalReturn({ id: client.id, view });
            if (proposal) edit(proposal);
          }}
          close={() => {
            close();
            setApprovalReturn(null);
            setDashboardView((v) => ({
              ...v,
              focusApprovals:
                approvalReturn?.view?.daily && !approvalReturn.view.previous
                  ? "daily"
                  : true,
            }));
          }}
        />
      )}
      {modal === "prep" && dashboard && resolveMatch && (
        <ContentPrep
          endingSession={endingSession}
          Modal={Modal}
          request={request}
          roster={meta.clients}
          onRevoked={agencyEnded}
          refresh={refreshAgency}
          resume={dashboardView.prepSelection}
          open={(client, page, prepSelection) => {
            setDashboardView((v) => ({ ...v, prepSelection }));
            if (prepSelection?.selected.length)
              notify("Reopen Content prep to resume this selection.");
            change(
              client.id,
              false,
              page,
              page === "All posts" ? "Draft" : "",
              "",
              null,
              null,
              client,
            );
          }}
          close={() => {
            close();
            setDashboardView((v) => ({
              ...v,
              prepSelection: null,
              focusPrep: true,
            }));
          }}
        />
      )}
      {modal === "verifyReload" && healthOpen && (
        <Modal title="Refresh the workspace" close={() => location.reload()}>
          <AccountHealth
            view={health}
            request={request}
            modal={modal}
            onRevoked={agencyEnded}
            reloadOnly
          />
          <p role="alert">
            The workspace couldn’t refresh. Reloading won’t repeat the sync.
          </p>
          <button className="btn primary" onClick={() => location.reload()}>
            Reload workspace
          </button>
        </Modal>
      )}
      {modal === "verifyAll" && dashboard && resolveMatch && (
        <SyncImpact
          Modal={Modal}
          request={request}
          verifyAll
          onRevoked={agencyEnded}
          close={closeSync}
          onSynced={async (reason, preview) => {
            const refreshed = await refreshAfterMatch();
            setHealth((v) => ({
              ...v,
              open: true,
              returnTo: null,
              focusResult: true,
              result: { groups: preview.pendingGroups, reason },
            }));
            if (!refreshed) {
              O("verifyReload");
              return;
            }
            closeSync();
            window.scrollTo(0, 0);
          }}
        />
      )}
      {modal === "add-client" && (
        <AddClient
          Modal={Modal}
          close={close}
          meta={meta}
          go={go}
          busy={busy}
          add={(input) =>
            work(async () => {
              const { id } = await request("/api/agency/clients", input);
              close();
              await boot(id);
              go("Social accounts");
              notify("Client added. Connect their social accounts next.");
            })
          }
        />
      )}
      {modal === "sync" && (
        <SyncImpact
          Modal={Modal}
          request={request}
          onRevoked={agencyEnded}
          close={closeSync}
          onSynced={async () => {
            await boot(c.id);
            closeSync();
            notify(
              "Agency sync complete. Check Analytics for updated reports.",
            );
          }}
        />
      )}
      {modal === "matches" && resolveMatch && (
        <div hidden={!!(previewCalendar && calendarError)}>
          <ProfileMatches
            key={matchId}
            batch={matchOrigin.current?.batch}
            advance={advanceGroup}
            Modal={Modal}
            id={matchId}
            request={request}
            connected={!!meta.connected.zernio}
            onStart={() => {
              ++seq.current;
              matchRunning.current = true;
            }}
            onFinish={refreshAfterMatch}
            networkName={platformName}
            openCalendar={(id) =>
              change(
                id,
                false,
                "Calendar",
                "",
                "",
                matchDate.current,
                null,
                null,
                healthOpen,
                dashboard &&
                  !healthOpen &&
                  matchOrigin.current?.key === "matches"
                  ? { id, key: "matches", index: matchOrigin.current.index }
                  : null,
              )
            }
            onRevoked={agencyEnded}
            settings={
              matchOrigin.current?.exception
                ? null
                : () => {
                    const origin = matchOrigin.current;
                    if (go("Settings") !== false && origin)
                      setDashboardView((prev) => ({
                        ...prev,
                        returnTo: {
                          id: origin.id,
                          key: origin.key,
                          index: origin.index,
                          matching: true,
                        },
                      }));
                  }
            }
            close={() => {
              // Escape is document-level even while the dialog is hidden.
              if (document.hidden || calendarError) return;
              ++seq.current;
              close();
              if (previewCalendar) {
                setCalendarError("hidden");
                retryCalendar((n) => n + 1);
              }
              requestAnimationFrame(() => {
                if (
                  matchTrigger.current?.isConnected &&
                  !matchTrigger.current.disabled
                )
                  return matchTrigger.current.focus();
                const row = [
                  ...document.querySelectorAll("[data-match-client]"),
                ].find((node) => node.dataset.matchClient === matchId);
                (
                  (row && !row.disabled ? row : null) ||
                  document.querySelector(".reportQuery h2") ||
                  document.querySelector(".nav[aria-current=page]")
                )?.focus();
              });
            }}
          />
        </div>
      )}
      {modal === "share" && <Share {...shared} />}
      {modal === "brands" && agency && <BrandImport {...shared} />}
      {modal === "login" && (
        <Modal title="Agency sign in" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              work(async () => {
                await request("/api/login", {
                  password: e.target.password.value,
                });
                location.reload();
              });
            }}
          >
            <label>
              Agency password
              <input required type="password" name="password" />
            </label>
            <button className="btn primary">Sign in</button>
          </form>
        </Modal>
      )}
      {(modal === "unscheduled" || modal === "day") && (
        <Modal
          wide
          close={close}
          title={
            modal === "day"
              ? fmt(new Date(specific + "T12:00"), {
                  month: "long",
                  day: "numeric",
                })
              : "Unscheduled posts"
          }
        >
          {previewCalendar ? (
            <CalendarPreviewList
              list={
                modal === "day"
                  ? filtered.filter((p) => p.when.startsWith(specific))
                  : unscheduled
              }
              c={c}
              Badge={Badge}
              name={platformName}
              Logo={Logo}
              review={resolveMatch}
              onRevoked={agencyEnded}
            />
          ) : (
            <PostList
              {...shared}
              list={
                modal === "day"
                  ? filtered.filter((p) => p.when.startsWith(specific))
                  : unscheduled
              }
            />
          )}
          {!c.agencyOnly && !matchingHold && (
            <button
              className="btn primary"
              onClick={() => edit(null, modal === "day" ? specific : "")}
            >
              <Plus />
              Create post
            </button>
          )}
        </Modal>
      )}
      {toast && (
        <div role="status">
          <button
            className="toast"
            title="Dismiss notification"
            onClick={() => T("")}
          >
            {toast}
          </button>
        </div>
      )}
      {busy && (
        <div className="working">
          <span>Working…</span>
        </div>
      )}
    </div>
  );
}
function BrandImport({ meta, close, go, c, C }) {
  const [query, search] = useState(""),
    [readSites, setReadSites] = useState(false),
    [queue, setQueue] = useState(null),
    [notice, setNotice] = useState(""),
    [selected, select] = useState([]),
    [results, report] = useState([]),
    [current, running] = useState(""),
    [done, finish] = useState(false),
    [stopping, stop] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    if (meta.connected.zuops)
      request("/api/agency/website-import")
        .then(setQueue)
        .catch(() => {});
  }, [meta.connected.zuops]);
  useEffect(
    () => () => {
      active.current = false;
    },
    [],
  );
  const clients = meta.clients
    .filter((x) => x.workspace)
    .sort((a, b) => a.name.localeCompare(b.name));
  const visible = clients.filter((x) =>
    x.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const all =
    visible.length > 0 && visible.every((x) => selected.includes(x.id));
  const jobs = clients.filter((x) => selected.includes(x.id));
  async function run() {
    const size = readSites ? 4 : 1;
    const deferred = [];
    for (let i = 0; i < jobs.length; i += size) {
      if (!active.current) break;
      const batch = jobs.slice(i, i + size);
      let sites = [];
      if (readSites && deferred.length) {
        sites = batch.map((x) => ({ id: x.id, status: "limit" }));
      } else if (readSites) {
        running("Reading websites · " + batch.map((x) => x.name).join(", "));
        try {
          sites = await request("/api/agency/websites", {
            ids: batch.map((x) => x.id),
          });
        } catch {
          // A website read might still be running. Import without retrying it.
        }
      }
      deferred.push(
        ...sites.filter((x) => x.status === "limit").map((x) => x.id),
      );
      for (const row of batch)
        await importOne(
          row,
          sites.find((x) => x.id === row.id),
        );
    }
    if (deferred.length) {
      setNotice(
        "ZUOPS reached its daily limit. Some websites still need a read.",
      );
      if (queue?.available) {
        try {
          const next = await request("/api/agency/website-import", {
            ids: deferred,
            tomorrow: true,
          });
          setNotice(
            "ZUOPS reached its daily limit. Website reads will resume automatically tomorrow for " +
              next.remaining +
              " clients.",
          );
        } catch {
          setNotice(
            "ZUOPS reached its daily limit. Couldn’t queue the remaining websites.",
          );
        }
      }
    }
    running("");
    finish(true);
  }
  async function importOne(row, site) {
    running(row.name);
    let label;
    try {
      const v = await request("/api/change/" + row.id, { action: "fill" });
      const fields = v.added.map(
        (k) =>
          ({
            about: "summary",
            voice: "writing style",
            google: "Google profile",
          })[k] || k,
      );
      label = fields.length ? "Added " + fields.join(", ") : "No new details";
      if (!v.services) label += " · Check services";
      if (v.partial) label += " · Some sources unavailable";
      if (c.id === row.id) {
        const next = await request("/api/client/" + row.id).catch(() => null);
        if (next) C((prev) => (prev.id === row.id ? next : prev));
      }
    } catch (e) {
      label = e.message;
    }
    if (readSites) {
      const status =
        {
          ready: "Website read",
          queued: "Already queued",
          limit: "Daily limit reached",
          missing: "Needs an HTTPS website",
          reading: "Website still processing",
          failed: "Check website",
          error: "Check website",
        }[site?.status] || "Website read unconfirmed";
      label = (site?.error || status) + " · " + label;
    }
    report((prev) => [{ ...row, label }, ...prev]);
  }
  return (
    <Modal title="Import brand details" close={close}>
      {!meta.connected.zuops ? (
        <>
          <p>
            Connect ZUOPS to fill in missing services, writing style, website
            and Google Business Profile details for multiple clients at once.
            Saved fields will stay as they are.
          </p>
          <button className="btn primary" onClick={() => go("Settings")}>
            <Link2 />
            Connect ZUOPS in Settings
          </button>
        </>
      ) : current || done ? (
        <>
          <div className="between">
            <strong>
              {done
                ? results.length === jobs.length
                  ? "Import complete"
                  : "Import stopped"
                : stopping
                  ? "Finishing this batch…"
                  : "Importing from ZUOPS…"}
            </strong>
            <small>
              {results.length} of {jobs.length}
            </small>
          </div>
          <progress
            className="fillProgress"
            value={results.length}
            max={jobs.length}
          />
          {current && <p>{current}</p>}
          {notice && <p role="status">{notice}</p>}
          <div className="fillList" aria-live="polite">
            {results.map((x) => (
              <div key={x.id}>
                <strong>{x.name}</strong>
                <small>{x.label}</small>
              </div>
            ))}
          </div>
          {done ? (
            <button className="btn primary" onClick={close}>
              Done
            </button>
          ) : (
            <button
              className="btn"
              disabled={stopping}
              onClick={() => {
                active.current = false;
                stop(true);
              }}
            >
              Stop after this batch
            </button>
          )}
        </>
      ) : (
        <>
          <p>
            Choose clients to fill in missing services, website, business
            summary, writing style and Google details from ZUOPS. Saved fields
            stay as they are. This won’t publish posts or enable Autopilot.
          </p>
          {!!queue?.jobs.length && (
            <details>
              <summary style={{ cursor: "pointer" }}>
                Background reads ·{" "}
                {queue.jobs.filter((x) => x.state === "done").length} complete ·{" "}
                {queue.remaining} pending ·{" "}
                {queue.jobs.filter((x) => x.state === "review").length} to
                review
              </summary>
              {!!queue.remaining && (
                <p>
                  Reads continue automatically with this window closed.
                  {queue.resume > Date.now()
                    ? " Next batch on " +
                      new Date(queue.resume).toLocaleString() +
                      "."
                    : ""}
                  {queue.signInBy && queue.signInBy < Date.now() + 604800000
                    ? " Renew the ZUOPS connection in Settings before " +
                      new Date(queue.signInBy).toLocaleString() +
                      " to keep reading websites."
                    : ""}
                </p>
              )}
              <div className="fillList">
                {queue.jobs.map((job) => (
                  <div key={job.id} className="between">
                    <strong>
                      {clients.find((x) => x.id === job.id)?.name ||
                        "Removed workspace"}
                    </strong>
                    <small>
                      {
                        {
                          waiting: "Queued",
                          reading: "Reading…",
                          done: "Imported",
                          review: "Check website",
                        }[job.state]
                      }
                    </small>
                  </div>
                ))}
              </div>
            </details>
          )}
          {!queue?.remaining && (
            <label className="readSites">
              <input
                type="checkbox"
                checked={readSites}
                onChange={(e) => setReadSites(e.target.checked)}
              />
              Read saved websites with ZUOPS before importing
            </label>
          )}
          {readSites && (
            <small>
              Reads up to four sites at a time. Clients without an HTTPS website
              still get a profile import.{" "}
              {queue?.available &&
                "If ZUOPS reaches its daily limit, remaining website reads resume automatically tomorrow."}
            </small>
          )}
          <label className="search">
            <Search />
            <input
              type="search"
              placeholder="Search ZUOPS clients…"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="between">
            <button
              className="text"
              disabled={!visible.length}
              onClick={() =>
                select(
                  all
                    ? selected.filter((id) => !visible.some((x) => id === x.id))
                    : [...new Set([...selected, ...visible.map((x) => x.id)])],
                )
              }
            >
              {all ? "Deselect" : "Select"} all {visible.length}
            </button>
            <small>{selected.length} selected</small>
          </div>
          <div className="fillList">
            {!visible.length && <p>No matching clients</p>}
            {visible.map((x) => (
              <label key={x.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(x.id)}
                  onChange={() => select(toggle(selected, x.id))}
                />
                {x.name}
              </label>
            ))}
          </div>
          <button
            className="btn primary"
            disabled={!selected.length}
            onClick={run}
          >
            <RefreshCw />
            {readSites ? "Read websites and import" : "Import missing details"}
          </button>
          <small>
            Keep this window open. Closing it stops the import after the current
            batch.
          </small>
        </>
      )}
    </Modal>
  );
}

function ClientDirectory({
  setup,
  openApprovals,
  openPrep,
  latestQueue,
  verifyGroups,
  openHealth,
  showBrief,
  resolveMatch,
  c,
  onRoster,
  onRevoked,
  dashboard,
  cancelNavigation,
  dashboardView,
  setDashboardView,
  change,
  meta,
  previewSync,
  busy,
  go,
  O,
  modal,
}) {
  const command = dashboard && !!resolveMatch;
  useEffect(
    () => () => {
      latestQueue.current = null;
    },
    [latestQueue, command],
  );
  const [snapshot, setSnapshot] = useState(null);
  const [items, setItems] = useState(),
    [refreshing, setRefreshing] = useState(false),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [source, setSource] = useState("All sources"),
    [filter, setFilter] = useState("All clients");
  const [reload, setReload] = useState(0);
  const [horizon, setHorizon] = useState(14);
  const [attention, setAttention] = useState("All needs");
  const [order, setOrder] = useState("Priority");
  useEffect(() => {
    let active = true,
      pending = false,
      generation = 0;
    const read = async (path) => {
      try {
        const value = await request(path);
        if (
          path === "/api/clients" &&
          (!value.agency || (command && (value.preview || value.readOnly)))
        )
          throw Object.assign(Error("Session changed."), { status: 403 });
        return value;
      } catch (e) {
        // A second request may already have failed or navigation may have
        // finished. Neither case cancels a late denial.
        if (e.status === 401 || e.status === 403) onRevoked();
        throw e;
      }
    };
    async function refresh() {
      if (document.hidden) {
        ++generation;
        pending = false;
        if (dashboard) cancelNavigation();
        if (command) {
          latestQueue.current = null;
          setSnapshot(null);
          setItems(null);
        }
        return;
      }
      if (pending || (command && modal === "matches")) return;
      const n = ++generation;
      pending = true;
      const authOnly = command && !!modal;
      if (!authOnly) setRefreshing(true);
      try {
        if (authOnly) {
          await read("/api/clients");
          return;
        }
        const [data, roster] = await Promise.all([
          read(command ? "/api/agency/command-center" : "/api/agency/clients"),
          read("/api/clients"),
        ]);
        if (!active || n !== generation || document.hidden) return;
        if (!roster.clients.some((x) => x.id === c.id))
          return location.reload();
        const { items, snapshot } = command
          ? commandSnapshot(data, roster)
          : {
              items: data.map((item) => ({
                ...item,
                name: workspaceTitle(item.name),
              })),
              snapshot: null,
            };
        if (command)
          latestQueue.current = new Map(items.map((item) => [item.id, item]));
        else if (dashboard) cancelNavigation();
        onRoster(roster);
        setSnapshot(snapshot);
        setItems(items.sort((a, b) => a.name.localeCompare(b.name)));
        setError("");
      } catch (e) {
        if (e.status === 401 || e.status === 403) return;
        if (active && n === generation && !authOnly) {
          latestQueue.current = null;
          if (dashboard) cancelNavigation();
          setItems(null);
          setSnapshot(null);
          setError(
            command && e.status !== 409
              ? "Couldn’t check the saved dashboard. Try again."
              : e.message,
          );
        }
      } finally {
        if (active && n === generation) {
          pending = false;
          setRefreshing(false);
        }
      }
    }
    refresh();
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload, meta.syncedAt, modal, dashboardView.reload, command]);
  if (error)
    return (
      <Empty title={error}>
        <button className="btn" onClick={() => setReload(reload + 1)}>
          Retry
        </button>
      </Empty>
    );
  if (!items) return <div className="loader">Loading clients…</div>;
  if (dashboard)
    return (
      <Dashboard
        setup={setup}
        snapshot={snapshot}
        groupProps={{
          busy: busy || refreshing,
          modal,
          match: resolveMatch,
          verify: verifyGroups,
          settings: () => go("Settings"),
        }}
        openPrep={openPrep}
        openApprovals={openApprovals}
        openHealth={openHealth}
        cancelNavigation={cancelNavigation}
        canMatch={!!resolveMatch}
        showBrief={showBrief}
        items={items}
        change={change}
        view={dashboardView}
        update={setDashboardView}
        meta={meta}
        Avatar={Avatar}
        Logo={Logo}
        refresh={() => {
          cancelNavigation();
          setReload((r) => r + 1);
        }}
        refreshing={refreshing}
        go={go}
      />
    );
  const fromSource = items.filter(
    (x) =>
      source === "All sources" ||
      (source === "ZUOPS"
        ? x.workspace
        : source === "Zernio only"
          ? !x.workspace
          : x.zernio),
  );
  const groups = [
    ["All clients", () => true, UsersRound],
    ["Needs connection", (x) => x.reconnect || !x.channels.length, Link2],
    ["In review", (x) => x.counts["In review"], ClipboardCheck],
    ["Revisions", (x) => x.counts["Changes requested"], MessageSquareText],
    ["Approved", (x) => x.counts.Approved, Check],
    ["Scheduled", (x) => x.counts.Scheduled, CalendarCheck],
  ];
  const needs = {
    "All needs": () => true,
    "No scheduled posts": (x) =>
      x.schedule?.coverage[horizon].posts === 0 &&
      !scheduleChecks(x) &&
      (!x.matchState || x.matchState === "confirmed"),
    "Schedule ends": (x) => endsWithin(x, horizon),
    "Failed or partial": (x) => x.counts.Failed || x.counts.Partial,
    "Check schedule": (x) => !x.schedule || scheduleChecks(x),
    "Approved, not ready": (x) => x.unready,
    [`Waiting ${followUpHours}h+ for review`]: (x) => x.approvals?.due,
    "Missing services": (x) => !x.services,
    "No media": (x) => !x.hasMedia,
  };
  const scope = fromSource.filter((x) =>
    x.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const inGroup = scope.filter(groups.find((g) => g[0] === filter)[1]);
  const matched = inGroup.filter(needs[attention]);
  if (order === "Priority")
    matched.sort((a, b) => priority(a, horizon) - priority(b, horizon));
  const dayLabel = (day) =>
    fmt(new Date(day + "T12:00"), {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  const sources = items.filter((x) => x.workspace).length;
  return (
    <div className="directory">
      <div className="between">
        <p>
          {sources} ZUOPS {sources === 1 ? "workspace" : "workspaces"} ·{" "}
          {items.length - sources} Zernio only
          {!portable && (
            <small>
              {meta.syncedAt
                ? `Last import or sync: ${new Date(meta.syncedAt).toLocaleString()}`
                : "No sync time available"}
            </small>
          )}
        </p>
        {portable ? (
          <small>Saved {new Date(meta.syncedAt).toLocaleDateString()}</small>
        ) : (
          <div className="actions">
            {!meta.readOnly && (
              <button className="btn" onClick={() => O("add-client")}>
                <Plus />
                Add client
              </button>
            )}
            {(meta.connected.zuops || sources > 0) && (
              <button className="btn" onClick={() => O("brands")}>
                <Brush />
                Import brand details
              </button>
            )}
            {previewSync ? (
              <button className="btn" disabled={busy} onClick={previewSync}>
                <RefreshCw />
                Review sync impact
              </button>
            ) : (
              !meta.readOnly && (
                <button className="text" onClick={() => go("Settings")}>
                  <Link2 />
                  Set up live sync
                </button>
              )
            )}
          </div>
        )}
      </div>
      <div className="coverageHead">
        <div>
          <h2>Schedule coverage</h2>
          <small>
            Today and the next {horizon - 1} days in each client’s timezone.
            Only future scheduled posts count.
          </small>
        </div>
        <div className="horizons" role="group" aria-label="Coverage window">
          {horizons.map((d) => (
            <button
              key={d}
              aria-pressed={d === horizon}
              onClick={() => setHorizon(d)}
            >
              {d} days
            </button>
          ))}
        </div>
      </div>
      <div
        className="needList"
        role="group"
        aria-label="Filter clients by need"
      >
        {Object.entries(needs).map(([label, test]) => (
          <button
            key={label}
            aria-pressed={attention === label}
            onClick={() =>
              setAttention(attention === label ? "All needs" : label)
            }
          >
            {label === "Schedule ends" ? `Ends within ${horizon} days` : label}{" "}
            <strong>{inGroup.filter(test).length}</strong>
          </button>
        ))}
      </div>
      <div className="summaryGrid">
        {groups.map(([label, predicate, Icon]) => (
          <button
            key={label}
            aria-pressed={filter === label}
            onClick={() => setFilter(filter === label ? "All clients" : label)}
          >
            <strong>
              {["All clients", "Needs connection"].includes(label)
                ? scope.filter(needs[attention]).filter(predicate).length
                : scope
                    .filter(needs[attention])
                    .reduce((sum, x) => sum + (predicate(x) || 0), 0)}
            </strong>
            <Icon />
            <span>
              {label === "Scheduled"
                ? "Scheduled posts"
                : label === "Approved"
                  ? "Approved posts"
                  : label}
            </span>
          </button>
        ))}
      </div>
      <div className="toolbar">
        <label className="search">
          <Search />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search clients…"
          />
        </label>
        <small>
          {matched.length} {matched.length === 1 ? "client" : "clients"}
        </small>
        <select
          aria-label="Sort clients"
          value={order}
          onChange={(e) => setOrder(e.target.value)}
        >
          <option>Priority</option>
          <option>Name</option>
        </select>
        <select
          aria-label="Filter clients by source"
          value={source}
          onChange={(e) => setSource(e.target.value)}
        >
          {["All sources", "ZUOPS", "Zernio", "Zernio only"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {!matched.length ? (
        <Empty title="No clients match" icon={UsersRound}>
          <button
            className="text"
            onClick={() => {
              setQuery("");
              setSource("All sources");
              setFilter("All clients");
              setAttention("All needs");
            }}
          >
            Show all clients
          </button>
        </Empty>
      ) : (
        <div className="postlist">
          <div className="clientRow labels">
            <span>Client</span>
            <span>Accounts</span>
            <span>Next {horizon} days</span>
            <span>Posts</span>
            <span>Next step</span>
          </div>
          {matched.map((x) => {
            const n = x.counts;
            const open = (page, status, modal) =>
              change(x.id, false, page, status, modal);
            const step = nextAction(x, horizon, meta);
            const coverage = x.schedule?.coverage[horizon];
            const states = [
              "Failed",
              "Partial",
              "Changes requested",
              "In review",
              "Approved",
              "Draft",
              "Scheduled",
            ].filter((s) => n[s]);
            return (
              <div className="clientRow" key={x.id}>
                <button
                  className="clientName"
                  onClick={() => open("Calendar")}
                  title={"Open " + x.name + " calendar"}
                >
                  <Avatar c={x} />
                  <span className="grow">
                    {x.name}
                    <small>
                      {[x.workspace ? "ZUOPS" : "", x.zernio ? "Zernio" : ""]
                        .filter(Boolean)
                        .join(" · ") || "Local"}
                    </small>
                  </span>
                </button>
                <button
                  className="channelList"
                  onClick={() => open("Social accounts")}
                  title={"Manage accounts for " + x.name}
                >
                  {x.channels.length ? (
                    x.channels
                      .slice(0, 5)
                      .map((ch) => <Logo key={ch} platform={ch} size={18} />)
                  ) : (
                    <small>No accounts</small>
                  )}
                  {x.channels.length > 5 && (
                    <small>+{x.channels.length - 5}</small>
                  )}
                </button>
                <div className="scheduleCell">
                  {!!x.unready && (
                    <small className="emptySchedule">
                      {x.unready} approved, not ready
                    </small>
                  )}
                  {!coverage ? (
                    <strong>Check timezone</strong>
                  ) : (
                    <>
                      {coverage.posts ? (
                        <strong>
                          {coverage.posts}{" "}
                          {coverage.posts === 1 ? "post" : "posts"} ·{" "}
                          {coverage.days} {coverage.days === 1 ? "day" : "days"}
                        </strong>
                      ) : (
                        <strong className="emptySchedule">
                          {scheduleChecks(x)
                            ? "Schedule unverified"
                            : "None in " + horizon + " days"}
                        </strong>
                      )}
                      {x.schedule.next && (
                        <small>Next: {dayLabel(x.schedule.next)}</small>
                      )}
                      {x.schedule.last &&
                        x.schedule.next !== x.schedule.last && (
                          <small>Last: {dayLabel(x.schedule.last)}</small>
                        )}
                      {!!scheduleChecks(x) && (
                        <small className="emptySchedule">
                          Check {scheduleChecks(x)} unverified
                        </small>
                      )}
                    </>
                  )}
                </div>
                <div className="clientPosts">
                  {states.length ? (
                    states.map((s) => (
                      <button
                        key={s}
                        onClick={() =>
                          open(
                            [
                              "Draft",
                              "Scheduled",
                              "Failed",
                              "Partial",
                            ].includes(s)
                              ? "All posts"
                              : "Approvals",
                            s,
                          )
                        }
                      >
                        <Dot s={s} />
                        {n[s]}{" "}
                        {s === "Changes requested"
                          ? "to revise"
                          : s.toLowerCase() +
                            (s === "Draft" && n[s] > 1 ? "s" : "")}
                      </button>
                    ))
                  ) : (
                    <button onClick={() => open("All posts")}>
                      {n.Published
                        ? n.Published + " published"
                        : !x.schedule || scheduleChecks(x)
                          ? "Check schedule"
                          : "No upcoming posts"}
                    </button>
                  )}
                  {!!x.approvals?.count && (
                    <small
                      className={
                        "waitingAge" + (x.approvals.due ? " emptySchedule" : "")
                      }
                    >
                      {x.approvals.due
                        ? x.approvals.due + " waiting " + followUpHours + "h+"
                        : ageLabel(x.approvals)}
                    </small>
                  )}
                </div>
                {resolveMatch && x.matchState ? (
                  <button
                    className="btn"
                    aria-label={"Review match for " + x.name + " " + x.id}
                    onClick={() => resolveMatch(x.id)}
                  >
                    {x.matchState === "confirmed"
                      ? "View match"
                      : x.matchState === "pending"
                        ? "Finish verification"
                        : "Resolve match"}
                    <ChevronRight />
                  </button>
                ) : (
                  <button
                    className="btn"
                    onClick={() => open(step[1], step[2], step[3])}
                  >
                    {step[0]}
                    <ChevronRight />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
function SetupSteps({ c, go, O }) {
  const steps = [
    ["Add services", "Brand profile", !!c.services?.trim()],
    [
      "Connect accounts",
      "Social accounts",
      c.accounts.some((a) => a.status === "connected"),
    ],
    ["Create posts", "", false],
  ];
  return (
    <section className="setupSteps">
      <strong>Get started</strong>
      {steps.map(([name, page, done], i) => (
        <button key={name} onClick={() => (page ? go(page) : O("ai"))}>
          <span className={done ? "done" : ""}>
            {done ? <Check size={13} /> : i + 1}
          </span>
          {name}
          <ChevronRight size={14} />
        </button>
      ))}
    </section>
  );
}

function MonthPicker({ date, D, filtered, menu, changeMenu, U }) {
  const current = date.getFullYear();
  const [year, setYear] = useState(current);
  const totals = Array(12).fill(0);
  for (const post of filtered) {
    if (post.when.startsWith(year + "-"))
      totals[Number(post.when.slice(5, 7)) - 1]++;
  }
  return (
    <div className="popwrap">
      <h2>
        <button
          className="monthTitle"
          aria-expanded={menu === "month"}
          title="Jump to a month"
          onClick={() => {
            setYear(current);
            changeMenu("month");
          }}
        >
          {fmt(date, { month: "long", year: "numeric" })}
          <ChevronDown size={15} />
        </button>
      </h2>
      {menu === "month" && (
        <div className="pop monthPicker">
          <div className="between">
            <button
              aria-label="Previous year"
              className="icon"
              onClick={() => setYear(year - 1)}
            >
              <ChevronLeft />
            </button>
            <strong>{year}</strong>
            <button
              aria-label="Next year"
              className="icon"
              onClick={() => setYear(year + 1)}
            >
              <ChevronRight />
            </button>
          </div>
          <div className="months">
            {totals.map((count, i) => (
              <button
                key={i}
                aria-pressed={year === current && date.getMonth() === i}
                onClick={() => {
                  D(new Date(year, i, 1));
                  U("");
                }}
              >
                {fmt(new Date(year, i, 1), { month: "short" })}
                <small>
                  {count === 0
                    ? "—"
                    : count + " post" + (count === 1 ? "" : "s")}
                </small>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
function Calendar({
  c,
  preview,
  onRevoked,
  reset,
  posts,
  date,
  D,
  view,
  V,
  filtered,
  filters,
  menu,
  changeMenu,
  U,
  unscheduled,
  openDay,
  edit,
  O,
  agency,
  meta,
  openGraphics,
  openMoves,
}) {
  const drag = useRef(null);
  const [target, highlight] = useState("");
  const allowed = (agency || c.demo) && !c.agencyOnly && !preview;
  const month = view === "Month",
    year = date.getFullYear(),
    m = date.getMonth();
  const currentDay = today(c.zone);
  const first = month ? new Date(year, m, 1) : new Date(date);
  const days = month
    ? Math.ceil((first.getDay() + new Date(year, m + 1, 0).getDate()) / 7) * 7
    : 7;
  first.setDate(first.getDate() - first.getDay());
  const last = new Date(first);
  last.setDate(last.getDate() + days - 1);
  const movable = allowed
    ? filtered
        .filter(
          (p) =>
            canMove(c, p) &&
            (!p.when ||
              (month
                ? p.when.startsWith(iso(date).slice(0, 7))
                : p.when.slice(0, 10) >= iso(first) &&
                  p.when.slice(0, 10) <= iso(last))),
        )
        .sort((a, b) => (a.when || "z").localeCompare(b.when || "z"))
    : [];
  function clearDrag() {
    drag.current = null;
    highlight("");
  }
  function move(n) {
    D(
      month
        ? new Date(year, m + n, 1)
        : new Date(year, m, date.getDate() + 7 * n),
    );
  }
  return (
    <>
      <div className="toolbar calbar">
        <div className="datebar">
          <MonthPicker {...{ date, D, filtered, menu, changeMenu, U }} />
          <div className="arrows">
            <button aria-label="Previous" onClick={() => move(-1)}>
              <ChevronLeft />
            </button>
            <button aria-label="Next" onClick={() => move(1)}>
              <ChevronRight />
            </button>
          </div>
          <button
            className="btn"
            onClick={() => D(new Date(currentDay + "T12:00"))}
          >
            Today
          </button>
        </div>
        <div className="actions">
          <button className="btn tray" onClick={() => O("unscheduled")}>
            <Inbox />
            Unscheduled <b>{unscheduled.length}</b>
          </button>
          {filters}
          <div className="popwrap">
            <button className="btn" onClick={() => changeMenu("view")}>
              <CalendarDays />
              {view}
              <ChevronDown size={14} />
            </button>
            {menu === "view" && (
              <div className="pop right">
                {["Month", "Week"].map((v) => (
                  <button
                    key={v}
                    onClick={() => {
                      V(v);
                      U("");
                    }}
                  >
                    {v}
                    {v === view && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      {month && (
        <EmptyMonth
          month={iso(date).slice(0, 7)}
          filtered={filtered}
          posts={posts}
          openMonth={D}
          reset={reset}
          openUndated={() => O("unscheduled")}
        />
      )}
      {!!movable.length && (
        <div className="moveBar">
          <small>
            Move local posts without scheduling.
            <span> Drag a post to another day or choose dates in bulk.</span>
          </small>
          <div className="csBtns">
            {canDesign(c, agency, meta) && (
              <button className="btn csOpen" onClick={openGraphics}>
                <Brush />
                Month graphics
              </button>
            )}
            <button className="btn" onClick={() => openMoves(movable)}>
              <CalendarDays />
              Move dates
            </button>
          </div>
        </div>
      )}
      <div
        className={
          "calendar " +
          (month ? "month" : "week") +
          (preview ? " savedCalendar" : "")
        }
      >
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
          <div className="dow" key={day}>
            {day}
          </div>
        ))}
        {Array.from({ length: days }, (_, i) => {
          const day = new Date(first);
          day.setDate(first.getDate() + i);
          const key = iso(day),
            isToday = key === currentDay,
            list = filtered
              .filter((p) => p.when?.slice(0, 10) === key)
              .sort((a, b) => a.when.localeCompare(b.when));
          return (
            <div
              key={key}
              className={
                "day " +
                (day.getMonth() !== m && month ? "outside " : "") +
                (isToday ? "today" : "") +
                (target === key ? " dropDay" : "")
              }
              onDragOver={(e) => {
                if (!drag.current) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                highlight(key);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) highlight("");
              }}
              onDrop={(e) => {
                const post = drag.current;
                if (!post) return;
                e.preventDefault();
                clearDrag();
                if (post.when.slice(0, 10) !== key) openMoves([post], key);
              }}
              onClick={() =>
                !preview && !c.agencyOnly && !drag.current && edit(null, key)
              }
            >
              <div className="dayhead">
                <span>{day.getDate()}</span>
                {list.length > 1 && month ? (
                  <button
                    className="more"
                    aria-label={"Show " + list.length + " posts for " + key}
                    onClick={(e) => {
                      e.stopPropagation();
                      openDay(key);
                    }}
                  >
                    +{list.length - 1}
                    <span className="moreWord"> more</span>
                  </button>
                ) : (
                  !preview &&
                  !c.agencyOnly && (
                    <button
                      className="add"
                      aria-label={"Create post for " + key}
                    >
                      <Plus size={16} />
                    </button>
                  )
                )}
              </div>
              {list.slice(0, month ? 1 : undefined).map((p) => (
                <button
                  className="tile"
                  draggable={allowed && canMove(c, p)}
                  onDragStart={(e) => {
                    if (!allowed || !canMove(c, p)) {
                      e.preventDefault();
                      return;
                    }
                    drag.current = p;
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", "Move planned post");
                  }}
                  onDragEnd={clearDrag}
                  key={p.id}
                  title={
                    (preview ? p.calendarSource + " · " : "") +
                    p.status +
                    " · " +
                    p.caption
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    if (preview) openDay(key);
                    else edit(p);
                  }}
                >
                  {preview ? (
                    <div
                      className={
                        "tiletext" + (p.media.length ? " withPhoto" : "")
                      }
                    >
                      <strong>
                        <span>{p.calendarSource}</span>
                        <span aria-hidden="true">
                          {p.calendarSource.startsWith("Profile ")
                            ? p.calendarSource
                                .split(" · ")[0]
                                .replace("Profile ", "P")
                            : "Local"}
                        </span>
                      </strong>
                      {p.media.length ? (
                        <CalendarPhoto
                          key={p.media[0]}
                          thumbnail
                          src={p.media[0]}
                          alt="Post photo"
                          onRevoked={onRevoked}
                        />
                      ) : (
                        <span className="savedCaption">
                          {p.caption || p.status}
                        </span>
                      )}
                    </div>
                  ) : p.media.length ? (
                    <Media
                      draggable={false}
                      src={p.media[0]}
                      alt={p.caption.slice(0, 130)}
                    />
                  ) : (
                    <div className="tiletext">{p.caption}</div>
                  )}
                  {preview && p.unavailable > 0 && (
                    <span
                      className="tileHidden"
                      role="img"
                      title={
                        p.unavailable +
                        (p.unavailable === 1
                          ? " hidden attachment"
                          : " hidden attachments")
                      }
                      aria-label={
                        p.unavailable +
                        (p.unavailable === 1
                          ? " hidden attachment"
                          : " hidden attachments")
                      }
                    >
                      <EyeOff size={12} aria-hidden="true" />
                      {p.unavailable}
                      <span>hidden</span>
                    </span>
                  )}
                  <div className="tilefoot">
                    <Dot s={p.status} />
                    <span>{time(p.when)}</span>
                    <Networks c={c} p={p} />
                  </div>
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <small className="zone">
        <Clock3 size={13} />
        {c.zone?.replaceAll("_", " ") || "Time zone not set"}
        {c.demo ? " · Demo workspace" : ""}
      </small>
    </>
  );
}
function PostList({ list, c, edit, now, textOnly = false }) {
  const [limit, setLimit] = useState(50);
  return !list.length ? (
    <Empty title="No posts here yet">New posts will appear here.</Empty>
  ) : (
    <div className="postlist">
      {list.slice(0, limit).map((p) => (
        <button className="postrow" key={p.id} onClick={() => edit(p)}>
          <Media
            src={textOnly ? "" : p.media[0]}
            alt={p.caption.slice(0, 100)}
          />
          <div className="grow">
            <div className="excerpt">{p.caption}</div>
            <small>
              {p.status === "Published" && !reportDay(p.when)
                ? "Scheduled date missing or invalid"
                : niceDate(p.when)}
            </small>
            {p.status === "In review" && !p.agencyOnly && (
              <small>{ageLabel(reviewAges([p], now))}</small>
            )}
            {p.status === "Approved" && (
              <small className="emptySchedule">
                {approvedGap(c, p) || null}
              </small>
            )}
            {p.note && (
              <small className="revision">
                <MessageSquareText size={14} />
                {p.note}
              </small>
            )}
          </div>
          <Networks c={c} p={p} />
          <Badge s={p.sending ? "Confirming" : p.status} />
          <ChevronRight />
        </button>
      ))}
      {list.length > limit && (
        <button
          className="postrow showMore"
          onClick={() => setLimit(limit + 50)}
        >
          Load more posts · {limit} of {list.length} <ChevronDown />
        </button>
      )}
    </div>
  );
}
function UploadButton({
  c,
  work,
  C,
  onUpload,
  multiple = false,
  video = false,
  busy,
  label = "Upload photo",
}) {
  const input = useRef();
  return (
    <>
      <input
        hidden
        ref={input}
        multiple={multiple}
        type="file"
        accept={"image/png,image/jpeg,image/webp" + (video ? ",video/mp4" : "")}
        onChange={(e) => {
          const files = Array.from(e.target.files);
          e.target.value = "";
          if (!files.length) return;
          work(async () => {
            if (files.length > 100)
              throw Error("Choose up to 100 photos at once.");
            for (const file of files) {
              const url = await uploadPhoto(c, C, file);
              onUpload?.(url);
            }
          });
        }}
      />
      <button
        disabled={busy}
        className="btn"
        onClick={() => input.current.click()}
      >
        <ImagePlus />
        {label}
      </button>
    </>
  );
}
function SafeMedia({ src, ...props }) {
  if (
    !localAsset(src) &&
    !/^\/bakery\/\d+\.webp$|^(blob:|data:image\/)/.test(src)
  )
    return <small>Attachment preview unavailable.</small>;
  return <Media src={src} {...props} />;
}
function SavedDetailMedia({ src, alt, ...props }) {
  return photoLink(src) ? (
    <Media
      src={src}
      alt={alt}
      loading="eager"
      referrerPolicy="no-referrer"
      enlarge={props.enlarge}
      retryPhoto
    />
  ) : (
    <SafeMedia src={src} alt={alt} {...props} />
  );
}
// Delivery state belongs to the saved record, never to the working copy.
function plainPost(post) {
  if (!post?.sending) return post;
  const { sending, ...rest } = post;
  return rest;
}
function Editor(props) {
  const { p, P, c, agency, meta, save, edit, close, O, notify, queue, go } =
    props;
  const creative = canDesign(c, agency, meta, p);
  const [mode, set] = useState(
      props.startCreative && creative ? "creative" : "",
    ),
    [note, noteSet] = useState("");
  const update = (fields) =>
    P((prev) => (prev && prev.id === p.id ? { ...prev, ...fields } : prev));
  const sending = c.posts.find((row) => row.id === p.id)?.sending;
  const canDropCopy =
    !!sending && (sending.found || Date.now() - sending.at > 864e5);
  const locked =
    !!sending ||
    p.agencyOnly ||
    c.agencyOnly ||
    ["Published", "Publishing", "Partial", "Failed", "Cancelled"].includes(
      p.status,
    );
  const scheduled = p.status === "Scheduled";
  const { needsTime, needsChannel } = readiness(c, p);
  const tooLong = p.caption.length > captionMax;
  const issue =
    (tooLong ? captionLengthIssue : "") ||
    captionIssue(c, p.caption) ||
    (p.monthlyPlan ? reviewIssue(c, p) : "");
  const platformIssue = editionIssue(c, p);
  const schedulingIssue = publishIssue(c, p);
  const missingPlan = needsTime || needsChannel || !!issue || !!schedulingIssue;
  const offline = p.remote && (!meta.connected.zernio || !agency);
  const readOnly = locked || scheduled || !!props.busy;
  const live = !c.demo;
  const original = plainPost(c.posts.find((old) => old.id === p.id));
  const ready =
    p.status === "Approved" && JSON.stringify(p) === JSON.stringify(original);
  const groups = destinations(c, p);
  const canCopy = !c.agencyOnly && !p.agencyOnly;
  const additions = additionsFor(c, p);
  const canSplit =
    canCopy &&
    !additions.length &&
    !readOnly &&
    (!!p.edition ||
      new Set(
        c.accounts
          .filter((a) => a.status === "connected" && ruleFor(a.platform))
          .map((a) => a.platform),
      ).size > 1);
  const video = !!(
    agency &&
    !portable &&
    !c.demo &&
    !meta.preview &&
    !meta.readOnly
  );
  const [selection, selectImage] = useState(null);
  const ai = !!(
    agency &&
    !meta.preview &&
    !meta.readOnly &&
    !portable &&
    !c.demo &&
    !locked
  );
  const unresolved = scheduled && props.pendingImages.has(imageKey(c, p));
  const canExtend = !!(
    ((agency && !meta.preview && !meta.readOnly && !portable) ||
      (c.demo && (c.localDemo || portable || (agency && !meta.preview)))) &&
    !unresolved &&
    !props.busy &&
    referencePost(c, p) &&
    c.accounts.some(
      (a) =>
        a.status === "connected" &&
        ruleFor(a.platform) &&
        !networkPeers(c, p).some((r) =>
          destinations(c, r).some((g) => g.platform === a.platform),
        ),
    )
  );
  const prepare = !!(
    ai &&
    !unresolved &&
    scheduled &&
    !props.busy &&
    currentSchedule(c, p)
  );
  const canUnschedule = !!(prepare && !offline && p.remote && p.version);
  const uploadGraphic = (file, graphic) =>
    uploadPhoto(c, props.C, file, graphic);
  const openImage = (index, generate = false) => {
    if (props.busy || (!prepare && readOnly)) return;
    selectImage({ index, ai: generate });
    set("media");
  };
  const returnToPost = () => {
    selectImage(null);
    set("");
  };
  const saveScheduled = async (imageChange) => {
    if (!canUnschedule) return false;
    const expected = imageList(p.media, imageChange.index, imageChange.src);
    const key = imageKey(c, p);
    if (props.pendingImages.has(key)) return false;
    props.pendingImages.add(key);
    return props.work(async () => {
      let v;
      try {
        v = await request("/api/change/" + encodeURIComponent(c.id), {
          action: "unschedule-image",
          input: {
            ...p,
            zone: c.zone,
            postImport: c.postImport ?? null,
            imageChange,
          },
        });
      } catch (e) {
        if (e.status === 401 || e.status === 403) return props.agencyEnded();
        if ([400, 409, 413].includes(e.status)) {
          props.pendingImages.delete(key);
          notify(e.message);
          return "invalid";
        }
        return false;
      }
      const matches = v.posts?.filter((row) => row.id === p.id) || [];
      const [draft] = matches;
      if (
        v.id !== c.id ||
        matches.length !== 1 ||
        draft.status !== "Draft" ||
        draft.when ||
        !draft.localReview ||
        !draft.remote ||
        !draft.version ||
        draft.version === p.version ||
        draft.revision !== (p.revision || 0) + 1 ||
        draft.caption !== p.caption ||
        JSON.stringify(draft.accounts) !== JSON.stringify(p.accounts) ||
        JSON.stringify(draft.media) !== JSON.stringify(expected)
      )
        return false;
      props.pendingImages.delete(key);
      props.C(v);
      P(draft);
      returnToPost();
      notify("Unscheduled · image saved in draft. Review and schedule again.");
      return true;
    });
  };
  const tentative = useRef(null);
  const requested = useRef(new Set());
  const checkAsset = (src) => {
    if (
      portable ||
      c.demo ||
      !localAsset(src) ||
      c.assetInfo?.[src] ||
      requested.current.has(src)
    )
      return;
    requested.current.add(src);
    request(
      "/api/media/" +
        encodeURIComponent(c.id) +
        "/info/" +
        src.split("/").at(-1),
    )
      .then((info) =>
        props.C((prev) =>
          prev?.id === c.id
            ? { ...prev, assetInfo: { ...prev.assetInfo, [src]: info } }
            : prev,
        ),
      )
      .catch((e) => {
        if (e.status === 401 || e.status === 403) props.agencyEnded();
      })
      .finally(() => requested.current.delete(src));
  };
  useEffect(() => {
    for (const row of [
      p,
      ...(p.edition
        ? c.posts.filter(
            (x) => x.edition === p.edition || x.id === p.sourcePost,
          )
        : additions),
    ])
      row.media?.forEach(checkAsset);
  }, [p.media, mode, c.library]);
  const unfinished = p.monthlyPlan && hasPlaceholder(p.caption);
  const changedGraphic = useRef(false);
  const attachedGraphic = useRef(false);
  const dirtyPost = original
    ? JSON.stringify(p) !== JSON.stringify(original)
    : !!(p.caption || p.media.length || p.accounts.length || p.when);
  useEffect(() => {
    const warn = (e) => {
      if (
        dirtyPost ||
        changedGraphic.current ||
        attachedGraphic.current ||
        changedVersions.current
      ) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirtyPost]);
  function dismissPost() {
    if (props.busy) return false;
    if (
      (attachedGraphic.current || dirtyPost || changedVersions.current) &&
      !window.confirm(
        "Discard all unsaved post and platform changes? Uploads and saved graphics stay in the library.",
      )
    )
      return false;
    close();
    return true;
  }
  function leaveGraphic() {
    if (props.busy) return;
    if (
      changedGraphic.current &&
      !window.confirm("Discard your unsaved graphic? Your post will stay open.")
    )
      return;
    changedGraphic.current = false;
    set("");
  }
  const changedVersions = useRef(false);
  function leaveVersions(next) {
    if (props.busy) return;
    if (
      mode === "versions" &&
      changedVersions.current &&
      !window.confirm(
        "Discard your unsaved platform versions? Library uploads will remain.",
      )
    )
      return;
    if (next() !== false) changedVersions.current = false;
  }
  const submit = (a, msg) => save(a, p, msg);
  const index = queue.findIndex((row) => row.id === p.id);
  const hasNext = index >= 0 && queue.length > 1;
  const advance = (v) => {
    if (hasNext) {
      const order = [...queue.slice(index + 1), ...queue.slice(0, index)];
      const pending = new Map(
        v.posts
          .filter((row) => row.status === "In review" && !row.agencyOnly)
          .map((row) => [row.id, row]),
      );
      const next = order.find((row) => pending.has(row.id));
      if (next) return edit(pending.get(next.id));
    }
    if (
      index >= 0 &&
      !v.posts.some((row) => row.status === "In review" && !row.agencyOnly)
    )
      go("Approvals");
    else close();
  };
  return (
    <Modal
      close={
        mode === "creative"
          ? leaveGraphic
          : mode === "media"
            ? () => {
                if (!props.busy) returnToPost();
              }
            : dismissPost
      }
      wide
      locked={!!props.busy}
      title={
        mode === "media"
          ? scheduled
            ? "Prepare image changes"
            : "Choose an image"
          : mode === "creative"
            ? "Creative Studio"
            : mode === "preview"
              ? "Post preview"
              : mode === "versions"
                ? "Platform versions"
                : hasNext
                  ? "Review post · " + queue.length + " left"
                  : p.id
                    ? readOnly
                      ? "Post details"
                      : p.status === "Draft"
                        ? "Edit draft"
                        : "Review post"
                    : "Create post"
      }
    >
      <div className="between">
        {mode === "versions" ? (
          <strong>Platform versions</strong>
        ) : p.status === "Approved" && !ready ? (
          <strong>Unsaved · needs approval</strong>
        ) : (
          <Badge s={sending ? "Confirming" : p.status} />
        )}
        <small>
          {p.remote ? "Zernio · " : ""}
          {c.name}
        </small>
      </div>
      {mode !== "versions" && p.note && (
        <div className="notice">Requested changes · {p.note}</div>
      )}
      {sending && (
        <div role="alert" className="notice">
          <strong>Waiting for Zernio to confirm</strong>
          <p>
            {sending.found
              ? "Zernio has this post, but its profile or account changed. Sync to see it, then delete this copy."
              : "SDM sent this post and didn’t get a clear answer. It may already be scheduled, so it’s locked until you check."}
            {canDropCopy &&
              !sending.found &&
              " After a day without an answer you can delete this copy. Look in Zernio first."}
          </p>
          {agency && !meta.preview && !meta.readOnly && !portable && (
            <div className="end">
              {canDropCopy && (
                <button
                  className="btn"
                  disabled={!!props.busy}
                  onClick={() =>
                    window.confirm(
                      "Delete this copy from SDM? Zernio is not changed.",
                    ) &&
                    save("delete", { ...p }, "Copy deleted. Zernio unchanged.")
                  }
                >
                  Delete this copy
                </button>
              )}
              <button
                className="btn primary"
                disabled={!!props.busy}
                onClick={() => save("check-delivery", { id: p.id })}
              >
                <RefreshCw />
                Check Zernio
              </button>
            </div>
          )}
        </div>
      )}
      {unresolved && mode !== "media" && (
        <div role="alert" className="notice">
          Schedule not confirmed. Check Zernio and sync the latest status before
          making another live change.
        </div>
      )}
      {p.agencyOnly && (
        <div className="notice">
          Agency archive · The original destinations span profiles or are no
          longer connected to this workspace.
        </div>
      )}
      {mode === "creative" && creative ? (
        <CreativeStudio
          {...props}
          changed={changedGraphic}
          back={leaveGraphic}
          onAttached={() => {
            attachedGraphic.current = true;
          }}
          upload={(file, graphic) => uploadPhoto(c, props.C, file, graphic)}
        />
      ) : mode === "versions" ? (
        <Editions
          {...props}
          initialAccount={tentative.current}
          extend={scheduled || p.status === "Published"}
          embedded={!!portable}
          fitOptions={{
            asset,
            embedded: !!portable,
            token,
            metadata: (src) =>
              request(
                "/api/media/" +
                  encodeURIComponent(c.id) +
                  "/info/" +
                  src.split("/").at(-1),
              ),
            upload: (file) => uploadPhoto(c, props.C, file),
            denied: props.agencyEnded,
          }}
          {...{
            SafeMedia,
            Logo,
            Media,
            UploadButton,
            changedVersions,
            video,
            ai,
            uploadGraphic,
            checkAsset,
          }}
          name={platformName}
          back={() =>
            leaveVersions(() => {
              tentative.current = null;
              set("");
            })
          }
        />
      ) : mode === "preview" ? (
        <PostStudio
          {...props}
          Media={Media}
          Logo={Logo}
          name={platformName}
          back={() => leaveVersions(() => set(""))}
        />
      ) : mode === "media" ? (
        <ImagePicker
          {...props}
          {...{
            ai,
            canUnschedule,
            saveScheduled,
            uploadGraphic,
            UploadButton,
            Media,
            video,
          }}
          options={selection}
          embedded={!!portable}
          Original={props.detailPost === p ? SavedDetailMedia : SafeMedia}
          when={niceDate(p.when)}
          channels={groups
            .flatMap((g) =>
              g.accounts.map(
                (a) =>
                  platformName(g.platform) +
                  " · " +
                  (a.displayName || a.username || "Selected account"),
              ),
            )
            .join(" / ")}
          back={returnToPost}
          copy={(media) => {
            returnToPost();
            edit({ ...copyDraft(c, p), media });
          }}
          attach={(media) => {
            update({ media });
            returnToPost();
          }}
        />
      ) : (
        <>
          {!mode && (
            <div className="studioActions" inert={!!props.busy}>
              {creative && (
                <button className="btn csOpen" onClick={() => set("creative")}>
                  <Brush />
                  Create graphic
                </button>
              )}
              <button className="btn" onClick={() => set("preview")}>
                <Layers />
                Preview
              </button>
              {(canSplit || canExtend) && (
                <button className="btn" onClick={() => set("versions")}>
                  <Copy />
                  {canExtend
                    ? "Add platform"
                    : p.edition
                      ? "Edit platform versions"
                      : groups.length > 1
                        ? "Customize by network"
                        : "Add platform"}
                </button>
              )}
              {!!p.id && canCopy && (
                <button
                  className="btn"
                  disabled={unfinished || props.busy}
                  onClick={() => {
                    if (
                      JSON.stringify(p) !== JSON.stringify(original) &&
                      !window.confirm(
                        "Start an undated copy using your current text, media and connected accounts? Your unsaved edits won’t be applied to the original.",
                      )
                    )
                      return;
                    edit(copyDraft(c, p));
                    notify("Unscheduled copy · original unchanged");
                  }}
                >
                  <Copy />
                  Duplicate
                </button>
              )}
            </div>
          )}
          <div className="compose">
            <div className="picture">
              <div className="postStack">
                {p.media.length ? (
                  <MediaStack
                    media={p.media}
                    update={update}
                    replace={openImage}
                    prepare={prepare && !mode}
                    Media={
                      props.detailPost === p ? SavedDetailMedia : SafeMedia
                    }
                    readOnly={readOnly || !!mode}
                  />
                ) : (
                  <div className="placeholder">
                    <ImagePlus />
                    <small>No photo selected</small>
                  </div>
                )}
              </div>
              {!mode && (!readOnly || prepare) && (
                <ImageActions
                  media={p.media}
                  open={openImage}
                  ai={ai}
                  busy={props.busy}
                  scheduled={scheduled}
                />
              )}
            </div>
            <div className="write">
              <label>
                Post text
                <textarea
                  readOnly={readOnly}
                  rows={8}
                  placeholder="What would you like to share?"
                  value={p.caption}
                  onChange={(e) => update({ caption: e.target.value })}
                />
              </label>
              <CaptionMeter
                text={p.caption}
                groups={groups}
                name={platformName}
              />
              {!p.id && !p.caption && !p.media.length && (
                <div className="actions">
                  <button className="text" onClick={() => O("ai")}>
                    <Sparkles />
                    Generate captions
                  </button>
                  <button className="text" onClick={() => O("import")}>
                    <Upload />
                    Import CSV
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="line">
            <strong>Post to</strong>
            <div className="choices">
              {p.agencyOnly ? (
                <Networks c={c} p={p} />
              ) : c.accounts.length ? (
                c.accounts.map((a) => (
                  <button
                    className={
                      "choice " + (p.accounts.includes(a.id) ? "chosen" : "")
                    }
                    disabled={
                      readOnly ||
                      !!mode ||
                      (a.status !== "connected" && !p.accounts.includes(a.id))
                    }
                    key={a.id}
                    title={a.displayName}
                    onClick={() => {
                      if (
                        !mode &&
                        ruleFor(a.platform) &&
                        ((p.edition && a.platform !== p.editionPlatform) ||
                          (groups.length &&
                            !groups.some((g) => g.platform === a.platform) &&
                            !p.accounts.includes(a.id)))
                      ) {
                        if (
                          p.sourcePost &&
                          c.posts.some(
                            (r) =>
                              r.id === p.sourcePost &&
                              destinations(c, r).some(
                                (g) => g.platform === a.platform,
                              ),
                          )
                        )
                          return notify(
                            "This network already has the original post.",
                          );
                        if (additions.length)
                          return notify(
                            "Open an existing platform draft to add more networks.",
                          );
                        tentative.current = a;
                        set("versions");
                        return;
                      }
                      update({ accounts: toggle(p.accounts, a.id) });
                    }}
                  >
                    <Logo platform={a.platform} />
                    {c.demo
                      ? platformName(a.platform)
                      : a.displayName || platformName(a.platform)}
                    {p.accounts.includes(a.id) && <Check size={14} />}
                  </button>
                ))
              ) : (
                <small>Connect a social account before scheduling.</small>
              )}
            </div>
          </div>
          {!readOnly && groups.length === 1 && (
            <NetworkGuide
              platform={groups[0].platform}
              caption={p.caption}
              media={p.media}
            />
          )}
          {!readOnly && schedulingIssue && (
            <div className="notice" role="status">
              {schedulingIssue}{" "}
              {groups.length > 1 && canSplit && (
                <button className="text" onClick={() => set("versions")}>
                  Customize by network
                </button>
              )}
            </div>
          )}
          <div className="line">
            <strong>{readOnly ? "Post time" : "Planned for"}</strong>
            {readOnly ? (
              niceDate(p.when)
            ) : (
              <input
                aria-label="Planned date and time"
                type="datetime-local"
                value={p.when}
                onChange={(e) => update({ when: e.target.value })}
              />
            )}
            <small>{c.zone.replaceAll("_", " ")}</small>
          </div>
          {props.timingPlan &&
            p.status === "Approved" &&
            original?.when !== p.when && (
              <div className="notice">
                This time is not saved or approved. Review the change and obtain
                a new approval before scheduling.
              </div>
            )}
          {!readOnly && issue && (
            <div className="notice" role="status">
              {issue}
            </div>
          )}
          {!readOnly && (needsTime || (needsChannel && !issue)) && (
            <div className="notice" role="status">
              Before scheduling:{" "}
              {[
                needsTime && "choose a valid time more than a minute ahead",
                needsChannel && "select connected accounts",
              ]
                .filter(Boolean)
                .join(" and ")}
              .{" "}
              {ready
                ? "Approve the updated details again."
                : "Changing these details after approval requires another approval."}
            </div>
          )}
          {p.remote && !readOnly && (
            <div className="notice">
              Changes are saved for review here. Only agency scheduling updates
              the Zernio draft.
            </div>
          )}
          {offline && scheduled && (
            <div className="notice">
              {agency
                ? "This is an imported Zernio post. Connect Zernio in Settings to manage the original."
                : "The agency manages this Zernio post."}{" "}
              You can edit a new copy.
            </div>
          )}
          {mode === "revise" ? (
            <>
              <label>
                What should change?
                <textarea
                  rows={3}
                  autoFocus
                  value={note}
                  onChange={(e) => noteSet(e.target.value)}
                  placeholder="Please use a different photo…"
                />
              </label>
              <div className="end">
                <button className="btn" onClick={() => set("")}>
                  Cancel
                </button>
                <button
                  className="btn primary"
                  disabled={!note.trim()}
                  onClick={() =>
                    save(
                      "revise",
                      { ...p, note },
                      "Sent back for revisions",
                      advance,
                    )
                  }
                >
                  {hasNext ? "Send back & next" : "Send back"}
                </button>
              </div>
            </>
          ) : !sending &&
            ["delete", "schedule", "unschedule"].includes(mode) ? (
            <>
              <div className="notice">
                {mode === "delete"
                  ? "Delete this post permanently" +
                    (p.remote ? " from Zernio" : "") +
                    "?" +
                    (additions.length
                      ? " Other platform versions will stay, without their link to this original."
                      : "")
                  : mode === "unschedule"
                    ? "Remove this post from the schedule and move it to drafts?"
                    : (live
                        ? "Schedule this post through Zernio for public posting on "
                        : "Simulate scheduling for ") +
                      niceDate(p.when) +
                      "?"}
              </div>
              <div className="end">
                <button className="btn" onClick={() => set("")}>
                  Cancel
                </button>
                <button
                  className={
                    "btn " + (mode === "delete" ? "danger" : "primary")
                  }
                  disabled={mode === "schedule" && (!ready || missingPlan)}
                  onClick={() =>
                    submit(
                      mode,
                      {
                        delete: "Post deleted",
                        schedule: "Post scheduled",
                        unschedule: "Moved to drafts",
                      }[mode],
                    )
                  }
                >
                  Confirm {mode}
                </button>
              </div>
            </>
          ) : (
            <div className="end">
              {p.id && !locked && !offline && !unresolved && (
                <button
                  title="Delete post"
                  className="icon red"
                  onClick={() => set("delete")}
                >
                  <Trash2 />
                </button>
              )}
              {readOnly ? (
                <>
                  {scheduled && !offline && !locked && !unresolved && (
                    <button className="btn" onClick={() => set("unschedule")}>
                      Unschedule
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    className="btn"
                    disabled={
                      tooLong ||
                      !p.caption.trim() ||
                      (!!p.edition && !!platformIssue)
                    }
                    onClick={() => submit("draft", "Draft saved")}
                  >
                    Save draft
                  </button>
                  {p.id && (
                    <button className="btn" onClick={() => set("revise")}>
                      Request changes
                    </button>
                  )}
                  {(!p.id || (p.status !== "In review" && !ready)) && (
                    <button
                      className={"btn " + (!p.id ? "primary" : "")}
                      disabled={
                        !!issue ||
                        !!platformIssue ||
                        groups.length > 1 ||
                        !p.caption.trim()
                      }
                      onClick={() => submit("review", "Ready for review")}
                    >
                      <Send />
                      Send for review
                    </button>
                  )}
                  {p.id &&
                    (!ready ? (
                      <button
                        className="btn primary"
                        disabled={
                          !!issue ||
                          !!platformIssue ||
                          groups.length > 1 ||
                          !p.caption.trim()
                        }
                        onClick={() =>
                          save(
                            "approve",
                            p,
                            "Post approved · not scheduled",
                            advance,
                          )
                        }
                      >
                        <Check />
                        {hasNext ? "Approve & next" : "Approve"}
                      </button>
                    ) : portable && live ? (
                      <small>Approved in this file</small>
                    ) : agency && live && !meta.connected.zernio ? (
                      <button
                        className="btn primary"
                        onClick={() => go("Settings")}
                      >
                        <Link2 />
                        Connect Zernio to schedule
                      </button>
                    ) : agency || c.demo ? (
                      <button
                        className="btn primary"
                        disabled={missingPlan}
                        onClick={() => set("schedule")}
                      >
                        <CalendarCheck />
                        Schedule
                      </button>
                    ) : null)}
                </>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
function Gallery({ c, pick, localOnly }) {
  const media = mediaOf(c).filter(
    (src) =>
      !localOnly ||
      localAsset(src) ||
      /^\/bakery\/\d+\.webp$|^(blob:|data:image\/)/.test(src),
  );
  return media.length ? (
    <div className="gallery">
      {media.map((src) => (
        <button key={src} onClick={() => pick(src)} title="Use in a post">
          <Media
            src={src}
            alt={
              c.posts
                .find((p) => p.media.includes(src))
                ?.caption.slice(0, 100) || c.name + " media"
            }
          />
        </button>
      ))}
    </div>
  ) : (
    <Empty title="No media yet">Upload a photo to get started.</Empty>
  );
}
function Library(props) {
  return (
    <>
      <div className="toolbar">
        <h2>{props.c.name}</h2>
        <div className="csBtns">
          {canDesign(props.c, props.agency, props.meta) && (
            <button className="btn" onClick={props.openGraphics}>
              <CalendarDays />
              Month graphics
            </button>
          )}
          {canDesign(props.c, props.agency, props.meta) && (
            <button
              className="btn csOpen"
              onClick={() => props.edit(null, "", true)}
            >
              <Brush />
              Create graphic
            </button>
          )}
          {!props.c.agencyOnly && (!props.meta.readOnly || props.c.demo) && (
            <UploadButton {...props} multiple label="Upload photos" />
          )}
        </div>
      </div>
      <Gallery
        c={props.c}
        pick={(url) =>
          props.edit({
            status: "Draft",
            caption: "",
            media: [url],
            when: "",
            accounts: [],
          })
        }
      />
    </>
  );
}
function offsetDay(day, days) {
  if (!day) return "";
  const value = new Date(day + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function today(zone) {
  // Keep navigation usable for an invalid source timezone. Never schedule in the fallback zone.
  return (
    localNow({ zone }).toISODate() || new Date().toISOString().slice(0, 10)
  );
}
function Planner(props) {
  const { c, save, close, ideas, go, back, local, monthly } = props;
  const [rows, update] = useState(() =>
    ideas.map((caption, i) => ({
      key: i,
      caption,
      media: [],
      when: monthly?.dates[i],
    })),
  );
  const [accounts, setAccounts] = useState(monthly?.accounts || []);
  const repeats = monthly
    ? duplicateIndexes(calendarPosts(c), rows)
    : new Set();
  const placeholders =
    monthly && rows.some((row) => hasPlaceholder(row.caption));
  const oversize = rows.map((r) => r.caption.length > captionMax);
  const blocked = rows.map((r) => captionIssue(c, r.caption));
  const hasBlocked = blocked.some(Boolean);
  const nextField = useRef(null);
  const firstError = monthly
    ? rows.findIndex(
        (r, i) => !r.caption.trim() || oversize[i] || repeats.has(i),
      )
    : -1;
  const firstIssue =
    firstError !== -1
      ? firstError
      : monthly
        ? rows.findIndex((r, i) => blocked[i] || hasPlaceholder(r.caption))
        : -1;
  const [start, setStart] = useState(() => offsetDay(today(c.zone), 1));
  const [hour, setHour] = useState("09:00");
  const [gap, setGap] = useState(2);
  const [pick, select] = useState(null);
  const patch = (key, fields) =>
    update(rows.map((r) => (r.key === key ? { ...r, ...fields } : r)));
  function planned(i) {
    if (monthly) return rows[i].when;
    return gap && start && hour ? offsetDay(start, i * gap) + "T" + hour : "";
  }
  function submit(review) {
    const data = rows.map(({ caption, media }, i) => ({
      caption,
      media,
      accounts,
      when: planned(i),
    }));
    save(
      "import",
      { rows: data, review, monthly: monthly?.settings },
      review ? "Ready for review" : "Drafts saved",
      () => go(review ? "Approvals" : "All posts"),
    );
  }
  const ready =
    !repeats.size &&
    (monthly || !gap || !!(start && hour)) &&
    rows.every((p, i) => p.caption.trim() && !oversize[i]);
  if (pick !== null) {
    const choose = (url) => {
      patch(pick, { media: [url] });
      select(null);
    };
    return (
      <Modal title="Choose a photo" wide close={() => select(null)}>
        <div className="between">
          <button className="text" onClick={() => select(null)}>
            <ArrowLeft />
            Return to plan
          </button>
          <UploadButton {...props} onUpload={choose} />
        </div>
        <Gallery c={c} pick={choose} />
      </Modal>
    );
  }
  return (
    <Modal
      title={monthly ? "Review month" : "Plan posts"}
      wide
      close={() => {
        if (
          !monthly ||
          window.confirm(
            "Discard this plan? Unsaved captions and edits will be lost.",
          )
        )
          close();
      }}
    >
      <div className="between">
        <span>
          <strong>{c.name}</strong>
          <small>
            {local ? "Sample templates" : "ZUOPS captions"} ·{" "}
            {c.zone.replaceAll("_", " ")}
          </small>
        </span>
        <button className="text" onClick={back}>
          <ArrowLeft />
          Back
        </button>
      </div>
      {monthly ? (
        <div role="status" className="monthFeedback">
          <strong>
            {rows.length} {rows.length === 1 ? "post" : "posts"} ·{" "}
            {monthly.settings.month}
          </strong>
          {monthly.incomplete && (
            <p>
              Not all captions arrived. We kept the ones received and didn’t
              retry.
            </p>
          )}
          {rows.some((r) => !r.caption.trim()) && (
            <p>Fill or remove blank posts before saving.</p>
          )}
          {oversize.some(Boolean) && (
            <p>Shorten long captions before saving.</p>
          )}
          {!!repeats.size && (
            <p>Edit or remove the repeated captions before saving.</p>
          )}
          {placeholders && (
            <p>
              Replace bracketed text before review, or save drafts to finish
              later.
            </p>
          )}
          {!accounts.length && (
            <p>
              Choose an account for review. Drafts can wait for a connection.
            </p>
          )}
          {hasBlocked && (
            <p>Remove blocked phrases before review, or save drafts.</p>
          )}
          {firstIssue >= 0 && (
            <button
              type="button"
              className="text"
              onClick={() => {
                nextField.current?.focus();
                nextField.current?.scrollIntoView({ block: "center" });
              }}
            >
              Edit post {firstIssue + 1} <ArrowUpRight />
            </button>
          )}
        </div>
      ) : (
        <div className="planDays">
          <label>
            Spacing
            <select value={gap} onChange={(e) => setGap(+e.target.value)}>
              <option value={0}>No dates</option>
              <option value={1}>Every day</option>
              <option value={2}>Every other day</option>
              <option value={3}>Every 3 days</option>
              <option value={7}>Once a week</option>
            </select>
          </label>
          {gap > 0 && (
            <>
              <label>
                First day
                <input
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label>
                Time
                <input
                  type="time"
                  value={hour}
                  onChange={(e) => setHour(e.target.value)}
                />
              </label>
            </>
          )}
        </div>
      )}
      <PlanChannels c={c} accounts={accounts} setAccounts={setAccounts} />

      <div className="planRows">
        {rows.map((row, i) => (
          <section className="planItem" key={row.key}>
            <div className="between">
              <strong>
                {niceDate(planned(i))}
                {monthly && (
                  <small>
                    {themes[row.key % themes.length]}
                    {monthly.topics[row.key] && " · " + monthly.topics[row.key]}
                  </small>
                )}
              </strong>
              {rows.length > 1 && (
                <button
                  className="icon"
                  title="Remove from plan"
                  onClick={() => update(rows.filter((x) => x.key !== row.key))}
                >
                  <X />
                </button>
              )}
            </div>
            <div className="planCompose">
              <button
                className="planPhoto"
                title="Choose photo"
                onClick={() => select(row.key)}
              >
                {row.media.length ? (
                  <Media
                    src={row.media[0]}
                    alt={row.caption.slice(0, 90) || "Post photo"}
                  />
                ) : (
                  <>
                    <ImagePlus size={23} />
                    Add photo
                  </>
                )}
              </button>
              <textarea
                aria-label={"Post " + (i + 1)}
                ref={firstIssue === i ? nextField : null}
                aria-invalid={
                  repeats.has(i) ||
                  !row.caption.trim() ||
                  oversize[i] ||
                  !!blocked[i]
                }
                value={row.caption}
                rows={5}
                onChange={(e) => patch(row.key, { caption: e.target.value })}
              />
            </div>
            {oversize[i] && (
              <small className="emptySchedule" role="status">
                {captionLengthIssue}
              </small>
            )}
            {blocked[i] && (
              <small className="emptySchedule">{blocked[i]}</small>
            )}
            {repeats.has(i) && (
              <small className="emptySchedule">
                Repeated caption · edit this post or remove it.
              </small>
            )}
            {row.media.length > 0 && (
              <button
                className="text"
                onClick={() => patch(row.key, { media: [] })}
              >
                Remove photo
              </button>
            )}
          </section>
        ))}
      </div>
      <div className="planEnd">
        <small>
          Planned dates appear on the calendar. Nothing publishes until the
          agency schedules it.
        </small>
        <div className="end">
          <button
            className="btn"
            disabled={!ready}
            onClick={() => submit(false)}
          >
            Save drafts
          </button>
          <button
            className="btn primary"
            disabled={
              !ready ||
              hasBlocked ||
              !!(monthly && (!accounts.length || placeholders))
            }
            onClick={() => submit(true)}
          >
            <Send />
            Send {rows.length} for review
          </button>
        </div>
      </div>
    </Modal>
  );
}
function PlanChannels({ c, accounts, setAccounts }) {
  if (!c.accounts.length)
    return <small>No connected accounts. You can still save drafts.</small>;
  return (
    <div className="choices" role="group" aria-label="Channels for all posts">
      {c.accounts.map((a) => (
        <button
          key={a.id}
          className={"choice " + (accounts.includes(a.id) ? "chosen" : "")}
          disabled={a.status !== "connected"}
          aria-pressed={accounts.includes(a.id)}
          onClick={() => setAccounts(toggle(accounts, a.id))}
        >
          <Logo platform={a.platform} />
          {c.demo ? platforms[a.platform][0] : a.displayName || a.platform}
          {accounts.includes(a.id) && <Check size={14} />}
        </button>
      ))}
    </div>
  );
}
function Generator(props) {
  const { c, meta, save, close, edit, go } = props;
  const [planning, plan] = useState(false);
  const [topic, A] = useState(""),
    [count, N] = useState(3),
    [ideas, I] = useState(c.ideas || []),
    [local, L] = useState(false);
  const live = meta.connected.zuops && c.workspace;
  function create() {
    if (live)
      return save("generate", { topic, count }, "Captions ready", (v) => {
        I(v.ideas);
        L(false);
        plan(true);
      });
    let services = (c.services || c.industry || "our services")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    let options = Array.from({ length: count }, (_, i) => {
      let s = topic.trim() || services[i % services.length] || c.name;
      if (c.demo)
        return [
          "Good mornings start here. ☀️ Come by Sunny Side Bakery for " +
            s +
            " and a little time to yourself. Who’s joining you?",
          "Behind every batch is a team that loves the little details. Curious about " +
            s +
            "? Drop your questions below and we’ll take you behind the scenes.",
          "Weekend plans? Make a stop at Sunny Side Bakery for " +
            s +
            ". Save this for your next morning out.",
          "The best part of baking is sharing. Tag a friend who would love " +
            s +
            " from Sunny Side Bakery.",
          "What’s your favorite thing about " +
            s +
            "? Tell us what you’d love to see next at the bakery.",
        ][i];
      const suffix = c.preferredCta
        ? " " + c.preferredCta
        : c.website
          ? " " + c.website
          : "";
      return (
        [
          "Curious about " +
            s +
            "? Ask " +
            c.name +
            " how to get started and what to expect.",
          "What’s the first thing you’d like to know about " +
            s +
            "? Leave a question for our team below.",
          "Planning ahead? Talk to " +
            c.name +
            " about your goals for " +
            s +
            " and the next steps.",
          "One simple way to prepare for a conversation about " +
            s +
            " is to write down the outcome you want. Start there with our team.",
          "Get to know " +
            c.name +
            ". Learn more about " +
            s +
            " and reach out with your questions.",
        ][i] + suffix
      );
    });
    I(options);
    L(true);
    plan(true);
  }
  if (planning)
    return (
      <Planner
        {...props}
        local={local}
        ideas={ideas}
        back={() => plan(false)}
      />
    );
  return (
    <Modal
      title={portable ? "Plan from templates" : "Generate with AI"}
      close={close}
    >
      <div className="between">
        <strong>{c.name}</strong>
        <button className="text" onClick={() => go("Brand profile")}>
          Brand profile <ArrowUpRight />
        </button>
      </div>
      {canPlanMonth(props.meta, c) && (
        <button className="btn" onClick={() => props.O("month")}>
          <CalendarDays />
          Plan a full month
        </button>
      )}
      <p>
        {portable
          ? "Choose a service to build a plan using editable templates. Live AI requires the connected app."
          : live
            ? "ZUOPS Social Studio uses your business profile, website details and core services to write captions. No media credits are spent."
            : c.demo
              ? "Try a sample plan for the bakery. Choose a connected ZUOPS client for live AI."
              : "Connect ZUOPS in Settings for AI captions. You can plan posts with service templates now."}
      </p>
      <label>
        Topic or service
        <input
          placeholder="Choose for me"
          list="topics"
          value={topic}
          onChange={(e) => A(e.target.value)}
        />
      </label>
      <datalist id="topics">
        {c.services?.split(",").map((s) => (
          <option key={s} value={s.trim()} />
        ))}
      </datalist>
      <div className="between">
        <label className="inline">
          Posts
          <select value={count} onChange={(e) => N(+e.target.value)}>
            {[1, 2, 3, 4, 5].map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </label>
        <button className="btn primary" onClick={create}>
          <Sparkles />
          {live ? "Generate captions" : "Create sample posts"}
        </button>
      </div>
      {!!ideas.length && (
        <>
          <hr />
          <div className="between">
            <strong>{local ? "Template drafts" : "ZUOPS captions"}</strong>
            <button
              className="text"
              onClick={() =>
                save(
                  "import",
                  { rows: ideas.map((caption) => ({ caption })) },
                  "Saved to unscheduled drafts",
                )
              }
            >
              Save all as drafts
            </button>
          </div>
          <button className="btn" onClick={() => plan(true)}>
            <CalendarDays />
            Plan these posts
          </button>
          {ideas.map((text, i) => (
            <div key={i} className="idea">
              {text}
              <button
                className="text"
                onClick={() =>
                  edit({
                    caption: text,
                    when: "",
                    accounts: [],
                    media: [],
                    status: "Draft",
                  })
                }
              >
                Use this post <ChevronRight />
              </button>
            </div>
          ))}
        </>
      )}
    </Modal>
  );
}
async function uploadPhoto(c, C, file, graphic) {
  const body = new FormData();
  body.append("image", file);
  if (graphic) body.append("graphic", JSON.stringify(graphic));
  const { url, info } = await request("/api/media/" + c.id, body);
  C((prev) =>
    prev.id === c.id && !prev.library?.includes(url)
      ? {
          ...prev,
          assetInfo: { ...prev.assetInfo, [url]: info },
          library: [url, ...(prev.library || [])],
        }
      : prev,
  );
  return url;
}
function Importer({ c, C, work, go, notify, close }) {
  const [rows, setRows] = useState([]),
    [files, setFiles] = useState(new Map()),
    [error, setError] = useState(""),
    [accounts, setAccounts] = useState([]);
  const sheet = useRef(0);
  const uploaded = useRef(new Map());
  const names = [...new Set(rows.map((x) => x.file).filter(Boolean))];
  const missing = names.filter((name) => !files.has(name));
  const ready = rows.length > 0 && !missing.length && !error;
  const blockedIndex = rows.findIndex((row) => captionIssue(c, row.caption));
  async function load(file) {
    const latest = ++sheet.current;
    setError("");
    setRows([]);
    setFiles(new Map());
    if (!file) return;
    if (file.size > 2e6) return setError("Choose a CSV smaller than 2 MB.");
    try {
      const rows = parsePostSheet(await file.text());
      if (latest === sheet.current) setRows(rows);
    } catch (e) {
      if (latest === sheet.current) setError(e.message);
    }
  }
  function choose(images) {
    const picked = new Map(files);
    const unique = new Set();
    for (const image of images) {
      if (!names.includes(image.name)) continue;
      if (unique.has(image.name))
        return setError(
          "More than one file is named " +
            image.name +
            ". Choose a single copy.",
        );
      if (image.size > 12 * 1024 * 1024)
        return setError(image.name + " exceeds 12 MB. Choose a smaller file.");
      picked.set(image.name, image);
      unique.add(image.name);
    }
    setError("");
    setFiles(picked);
  }
  function submit(review) {
    if (!ready) return;
    work(async () => {
      for (const name of names) {
        const file = files.get(name);
        if (uploaded.current.has(file)) continue;
        try {
          uploaded.current.set(file, await uploadPhoto(c, C, file));
        } catch (e) {
          throw Error(name + " · " + e.message);
        }
      }
      const batch = rows.map(({ file, ...row }) => ({
        ...row,
        accounts,
        media: file ? [uploaded.current.get(files.get(file))] : row.media,
      }));
      const v = await request("/api/change/" + c.id, {
        action: "import",
        input: { rows: batch, review },
      });
      C(v);
      go(review ? "Approvals" : "All posts");
      notify(
        rows.length +
          (rows.length === 1 ? " post" : " posts") +
          (review ? " ready for review" : " saved as drafts"),
      );
    });
  }
  return (
    <Modal title="Import posts" close={close}>
      <p>
        Upload up to 100 posts for {c.name}. Add a photo link or a filename for
        each post. Dates and times are optional.
      </p>
      <a
        className="text"
        download="post-template.csv"
        href={
          "data:text/csv;charset=utf-8," +
          encodeURIComponent(
            'caption,image_url,image_file,date,time\n"Your first post",,,' +
              offsetDay(today(c.zone), 1) +
              ",09:30\n",
          )
        }
      >
        <FileText />
        Download CSV template
      </a>
      <label>
        Choose a CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => load(e.target.files[0])}
        />
      </label>
      {!!names.length && (
        <label>
          Choose photos · {names.length - missing.length} of {names.length}{" "}
          matched
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              choose(e.target.files);
              e.target.value = "";
            }}
          />
          {missing.length > 0 && (
            <small>
              Missing {missing.slice(0, 4).join(", ")}
              {missing.length > 4
                ? " and " + (missing.length - 4) + " more"
                : ""}
            </small>
          )}
        </label>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {!!rows.length && (
        <>
          <div>
            <strong>
              {rows.length} {rows.length === 1 ? "post" : "posts"}
            </strong>
            <small>
              {rows.filter((x) => x.when).length} with dates ·{" "}
              {rows.filter((x) => x.file || x.media.length).length} with photos
              · {c.zone}
            </small>
          </div>
          {c.accounts.length > 0 && (
            <>
              <strong>
                Post to <small>Optional for drafts and review</small>
              </strong>
              <div className="choices">
                {c.accounts.map((a) => (
                  <button
                    key={a.id}
                    className={
                      "choice " + (accounts.includes(a.id) ? "chosen" : "")
                    }
                    disabled={a.status !== "connected"}
                    aria-pressed={accounts.includes(a.id)}
                    onClick={() => setAccounts(toggle(accounts, a.id))}
                  >
                    <Logo platform={a.platform} />
                    {c.demo ? platforms[a.platform][0] : a.displayName}
                    {accounts.includes(a.id) && <Check size={14} />}
                  </button>
                ))}
              </div>
            </>
          )}
          <small>
            Dates are for planning. Only the agency can schedule an approved
            post.
          </small>
        </>
      )}
      {blockedIndex >= 0 && (
        <p className="notice" role="status">
          Post {blockedIndex + 1}: {captionIssue(c, rows[blockedIndex].caption)}{" "}
          You can still save drafts.
        </p>
      )}
      <div className="end">
        <button className="btn" disabled={!ready} onClick={() => submit(false)}>
          Save drafts
        </button>
        <button
          className="btn primary"
          disabled={!ready || blockedIndex >= 0}
          onClick={() => submit(true)}
        >
          <Send />
          Send for review
        </button>
      </div>
    </Modal>
  );
}
function FollowUp({ c, O, meta, now }) {
  const ages = reviewAges(c.posts, now);
  return (
    <div className="approvalFollow">
      <div>
        <strong>
          {ages.count} {ages.count === 1 ? "post" : "posts"} awaiting review
        </strong>
        <small>
          {ageLabel(ages)}
          {ages.due > 0 &&
            " · " + ages.due + " waiting " + followUpHours + "h+"}
        </small>
      </div>
      {!portable && !c.demo && !c.agencyOnly && !meta.readOnly && (
        <button className="btn" onClick={() => O("share")}>
          <MessageSquareText />
          Prepare reminder
        </button>
      )}
    </div>
  );
}

function Share({ c, close, save, notify, meta, go, C, work, busy }) {
  const reminder = reminderText(c, location.origin);
  function copyCurrent(displayed, field, connect = false) {
    work(async () => {
      const next = await request("/api/client/" + c.id);
      const current = field
        ? shareUrl(next[field], location.origin, connect)
        : reminderText(next, location.origin);
      C(next);
      if (current !== displayed || !current) {
        notify("The review queue or link changed. Check it before copying.");
        return;
      }
      copy(current, notify, field ? "link" : "reminder");
    });
  }
  if (meta.preview)
    return (
      <Modal title="Client access" close={close}>
        <p>
          Set an agency password to share a private link with {c.name}. Keep
          this preview private until then.
        </p>
        <button className="btn primary" onClick={() => go("Settings")}>
          Go to Settings
        </button>
      </Modal>
    );
  return (
    <Modal title={"Share " + c.name} close={close}>
      {["reviewer", "review", "connect"].map((kind) => {
        const limited = kind === "reviewer";
        const connect = kind === "connect";
        const field = connect
          ? "connectLink"
          : limited
            ? "reviewerLink"
            : "link";
        const link = c[field];
        const url = shareUrl(link, location.origin, connect);
        const hasLinks =
          c.connectUrl ||
          c.invites?.some(
            (i) => !i.expiresAt || Date.parse(i.expiresAt) > Date.now(),
          );
        return (
          <div key={kind} className="shareBlock">
            <h3>
              {connect
                ? "Connect accounts"
                : limited
                  ? "Review only"
                  : "Editor access"}
            </h3>
            <p>
              {connect
                ? "Show social accounts and invitations only. Posts and the calendar stay private."
                : limited
                  ? "Approve or request changes on posts in review, including new submissions while this link is active. No editing or scheduling."
                  : "Editors can create, edit, approve and delete local drafts. Only the agency can schedule live posts."}
            </p>
            {url ? (
              <>
                <LinkRow
                  url={url}
                  onCopy={() => copyCurrent(url, field, connect)}
                  label={
                    connect
                      ? "Open connections ↗"
                      : limited
                        ? "Open review queue ↗"
                        : "Open editor ↗"
                  }
                  notify={notify}
                />
                <div className="between">
                  <small>
                    Expires {new Date(link.expires).toLocaleDateString()}
                  </small>
                  <button
                    className="text red"
                    onClick={() =>
                      save("revoke", { kind }, "Access revoked", () => {})
                    }
                  >
                    Revoke link
                  </button>
                </div>
                {limited && reminder && (
                  <>
                    <div className="reminderCopy">{reminder}</div>
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() => copyCurrent(reminder)}
                    >
                      <Copy />
                      Copy reminder
                    </button>
                    <small>
                      Paste it into your own message. Nothing is sent
                      automatically.
                    </small>
                  </>
                )}
              </>
            ) : !connect || hasLinks ? (
              <button
                className={limited ? "btn primary" : "btn"}
                onClick={() => save("link", { kind }, "Link ready", () => {})}
              >
                <Link2 />
                Create{" "}
                {connect
                  ? "connection"
                  : limited
                    ? "review-only"
                    : "editor"}{" "}
                link
              </button>
            ) : (
              <button className="text" onClick={() => go("Social accounts")}>
                Add a client invitation first <ChevronRight />
              </button>
            )}
          </div>
        );
      })}
      <small>
        Each private link lasts 14 days. Share only with people you trust.
      </small>
    </Modal>
  );
}

function ConnectionsOnly({ access }) {
  const [client, setClient] = useState();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function refresh() {
    setLoading(true);
    try {
      const r = await fetch("/api/connections", {
        headers: { "x-connection": access },
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.message);
      setError("");
      setClient(data);
    } catch (e) {
      setError(e.message);
      setClient(null);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [access]);
  return (
    <div className="connectView">
      <div className="connectBox">
        <div className="brand">
          <img src={asset("/mark.svg")} alt="" />
          SDM Social
        </div>
        <div className="panel">
          {error ? (
            <>
              <h2>Link unavailable</h2>
              <p>{error}</p>
            </>
          ) : !client ? (
            <p>Loading accounts…</p>
          ) : (
            <>
              <small>{client.name}</small>
              <h1>Connect your accounts</h1>
              <p>
                Choose an account below and sign in on the provider’s page. You
                never need to send us a password.
              </p>
              {client.connectUrl && (
                <a
                  target="_blank"
                  rel="noreferrer"
                  className="btn primary"
                  href={client.connectUrl}
                >
                  Open connect page <ArrowUpRight />
                </a>
              )}
              {client.invites.map((i) => (
                <a
                  className="connectAction"
                  href={i.url}
                  key={i.url}
                  rel="noreferrer"
                  target="_blank"
                >
                  <Logo platform={i.platform} size={23} />
                  Connect {platforms[i.platform]?.[0] || i.platform}
                  <ArrowUpRight size={18} />
                </a>
              ))}
              {!client.invites.length && !client.connectUrl && (
                <div className="notice">
                  There are no open invitations. Ask your agency for a new one
                  if you need another account.
                </div>
              )}
              {!!client.accounts.length && (
                <>
                  <h3>Accounts on file</h3>
                  {client.accounts.map((a, index) => (
                    <div className="row" key={index}>
                      <Logo platform={a.platform} size={22} />
                      <div className="grow">
                        {a.displayName}
                        <small>
                          {platforms[a.platform]?.[0] || a.platform}
                        </small>
                      </div>
                      <Badge
                        s={
                          a.status === "connected"
                            ? "Connected"
                            : "Check account"
                        }
                      />
                    </div>
                  ))}
                  <small>
                    New connections appear after your agency syncs accounts.
                  </small>
                </>
              )}
            </>
          )}
          <button className="text" onClick={refresh} disabled={loading}>
            <RefreshCw />
            Refresh
          </button>
        </div>
        <small>{client?.agency || "SDM Social"}</small>
      </div>
    </div>
  );
}
function LinkRow({ url, notify, label, onCopy }) {
  return (
    <div className="row">
      <a className="text grow" target="_blank" rel="noreferrer" href={url}>
        {label || url}
      </a>
      <button className="btn" onClick={onCopy || (() => copy(url, notify))}>
        <Copy />
        Copy link
      </button>
    </div>
  );
}
function Accounts(props) {
  const { c, C, agency, save, work, busy, notify, meta, O, go } = props;
  const [url, A] = useState(c.connectUrl || ""),
    [platform, P] = useState("instagram"),
    [profile, Z] = useState(c.profiles[0]);
  const invitation = {
    profileId: c.profiles.includes(profile) ? profile : c.profiles[0],
    platform,
  };
  async function connectNow() {
    // Open the tab during the click, or the browser blocks it as a pop-up.
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    const v = await save("invite", invitation, "", () => {});
    const link = v?.invites?.[0]?.url;
    if (!link) return tab?.close();
    if (tab) tab.location.replace(link);
    else notify("Your browser blocked the new tab. Open the link below.");
  }
  const checkAccounts = () =>
    work(async () => {
      const v = await request("/api/change/" + c.id, { action: "accounts" });
      const count = v.accounts.length - c.accounts.length;
      C(v);
      if (v.accounts.length) props.onConnected();
      notify(
        count > 0
          ? count +
              (count === 1 ? " new account" : " new accounts") +
              ". You can create a post now."
          : "No new accounts yet. Finish signing in, then check again.",
      );
    });
  return (
    <div className="panels">
      <section className="panel">
        <h2>Connected accounts</h2>
        <p>
          {c.name} ·{" "}
          {c.demo
            ? "Demo"
            : c.agencyOnly
              ? "Agency only"
              : c.profiles.length +
                (c.profiles.length === 1
                  ? " Zernio profile"
                  : " Zernio profiles")}
        </p>
        {c.accounts.length === 0 && <p>No Zernio accounts connected.</p>}
        {[...c.accounts, ...(c.zuAccounts || [])].map((a) => (
          <div className="row" key={a.id}>
            <Logo platform={a.platform} size={23} />
            <div className="grow">
              <strong>{a.displayName}</strong>
              <small>
                {platforms[a.platform]?.[0] || a.platform} ·{" "}
                {a.profileId ? "Zernio" : c.demo ? "Demo" : "ZUOPS"}
              </small>
            </div>
            <Badge s={a.status === "connected" ? "Connected" : a.status} />
          </div>
        ))}
        {agency && !portable && c.workspace && (
          <button className="btn" onClick={() => go("Brand profile")}>
            <RefreshCw />
            Import from ZUOPS
          </button>
        )}
      </section>
      <section className="panel">
        <h2>Connect a social account</h2>
        {portable ? (
          <p>
            This file shows saved account details. Create invitations and
            connect accounts in the live app.
          </p>
        ) : c.demo ? (
          <p>
            The bakery is a practice workspace. Choose a client from the sidebar
            to manage real accounts.
          </p>
        ) : (
          <>
            {c.connectUrl && (
              <LinkRow
                label="Open client connect page ↗"
                url={c.connectUrl}
                notify={notify}
              />
            )}
            {c.invites
              ?.filter(
                (i) => !i.expiresAt || Date.parse(i.expiresAt) > Date.now(),
              )
              .map((i) => (
                <LinkRow
                  key={i.url}
                  url={i.url}
                  label={
                    "Connect " +
                    (platforms[i.platform]?.[0] || i.platform) +
                    " ↗"
                  }
                  notify={notify}
                />
              ))}
            {agency && !c.agencyOnly ? (
              <>
                {!meta.connected.zernio ? (
                  <>
                    <p>
                      Zernio connects social accounts and publishes your posts.
                    </p>
                    <button
                      className="btn primary"
                      onClick={() => go("Settings")}
                    >
                      <Link2 />
                      Connect Zernio in Settings
                    </button>
                  </>
                ) : !c.profiles.length ? (
                  <>
                    <p>This client needs a Zernio profile first. It’s free.</p>
                    <button
                      className="btn primary"
                      onClick={() =>
                        save("profile", {}, "Profile created", () => {})
                      }
                    >
                      Create Zernio profile
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      Choose a network, then sign in yourself or send{" "}
                      {workspaceTitle(c.name)} a private link. Passwords are
                      never shared with SDM Social.
                    </p>
                    {c.profiles.length > 1 && (
                      <label>
                        Profile
                        <select
                          value={profile}
                          onChange={(e) => Z(e.target.value)}
                        >
                          {c.profiles.map((id) => (
                            <option key={id}>{id}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Network
                      <select
                        value={platform}
                        onChange={(e) => P(e.target.value)}
                      >
                        {Object.entries(platforms).map(([key, [name]]) => (
                          <option key={key} value={key}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {planOnly.includes(platform) && (
                      <p>
                        You can plan and approve {platformName(platform)} posts
                        here, but you’ll need to create the final post in
                        Zernio.
                      </p>
                    )}
                    <div className="accountActions">
                      <button
                        className="btn primary"
                        disabled={busy}
                        onClick={connectNow}
                      >
                        <ArrowUpRight />
                        Sign in myself
                      </button>
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          save(
                            "invite",
                            invitation,
                            "Link ready to copy",
                            () => {},
                          )
                        }
                      >
                        <Link2 />
                        Create a link for the client
                      </button>
                    </div>
                    <div className="notice">
                      <strong>Finished signing in?</strong> Bring the new
                      account in. This checks only this client.
                      <div className="accountActions">
                        <button
                          className="btn"
                          disabled={busy}
                          onClick={checkAccounts}
                        >
                          <RefreshCw />
                          Check for new accounts
                        </button>
                      </div>
                    </div>
                    <small>
                      Zernio bills per connected account after the first two.
                    </small>
                  </>
                )}
                <details className="ownPage">
                  <summary>Share a connection page</summary>
                  {!meta.preview && (
                    <button className="text" onClick={() => O("share")}>
                      <Share2 />
                      Get one link with every open invitation
                    </button>
                  )}
                  <p>
                    Already have your own page where this client connects
                    accounts?{" "}
                    {meta.branding?.connectPortal && (
                      <>
                        <a
                          target="_blank"
                          rel="noreferrer"
                          href={meta.branding.connectPortal}
                        >
                          Open your connection portal ↗
                        </a>{" "}
                      </>
                    )}
                    Save its link here and copy it whenever they need it.
                  </p>
                  <label>
                    Client connect page
                    <input
                      type="url"
                      value={url}
                      placeholder="https://example.com/connect/…"
                      onChange={(e) => A(e.target.value)}
                    />
                  </label>
                  <button
                    className="btn"
                    onClick={() =>
                      save("brand", { connectUrl: url }, "Connect link saved")
                    }
                  >
                    Save link
                  </button>
                </details>
              </>
            ) : (
              !c.connectUrl &&
              !c.invites?.length && (
                <p>
                  Ask your agency for a private link to connect your accounts.
                </p>
              )
            )}
          </>
        )}
      </section>
    </div>
  );
}
function Brand({ c, C, work, save, agency, meta, go, notify, busy, dirtyKit }) {
  // Keep unsaved edits separate so a provider import can update untouched fields.
  const [changes, setChanges] = useState({});
  const canEditGuide = agency || c.demo;
  const form = { ...c, ...changes };
  const dirty = Object.keys(changes).length > 0;
  const invalidKit =
    changes.creativeKit &&
    (!validColor(changes.creativeKit.primary) ||
      !validColor(changes.creativeKit.accent) ||
      !validCeiling(changes.creativeKit.limit));
  useEffect(() => {
    if (!changes.creativeKit) return;
    dirtyKit.current = true;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      dirtyKit.current = false;
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirtyKit, changes.creativeKit]);
  const tooLong = writingFields.some(
    ([key, , , limit]) => changes[key]?.length > limit,
  );
  function reconcile(saved) {
    setChanges((old) =>
      Object.fromEntries(
        Object.entries(old).filter(
          ([key, value]) => value !== (saved[key] ?? ""),
        ),
      ),
    );
  }
  function update(key, value) {
    setChanges((old) => {
      const next = { ...old, [key]: value };
      if (value === (c[key] ?? "")) delete next[key];
      return next;
    });
  }
  const fields = [
    ["website", "Website", "https://…"],
    ["industry", "Industry", "What does this business do?"],
    ["services", "Core services", "Separate services with commas"],
    ["google", "Google Business Profile", "Locations, categories and services"],
    ["about", "About the business", "What should people know?"],
    ["voice", "Writing style", "Friendly, clear, helpful…"],
  ];
  function field([key, label, hint, limit = 10000], rows, readOnly = false) {
    const Tag = rows ? "textarea" : "input";
    const length = (form[key] || "").length;
    const guidance = limit !== 10000;
    return (
      <label key={key}>
        {label}
        <Tag
          rows={rows || undefined}
          value={form[key] || ""}
          maxLength={guidance ? undefined : limit}
          aria-invalid={guidance && length > limit}
          readOnly={readOnly || c.agencyOnly}
          disabled={busy}
          onChange={(e) => update(key, e.target.value)}
          placeholder={readOnly ? "Not set" : hint}
        />
        {guidance &&
          !readOnly &&
          (length > limit || key === "avoidPhrases") && (
            <small className={length > limit ? "overLimit" : ""} role="status">
              {length} / {limit} characters
              {length > limit ? " · Shorten before saving." : ""}
            </small>
          )}
        {key === "avoidPhrases" && (
          <small>
            One phrase per line. Matches block review, approval and scheduling,
            not draft saves.
          </small>
        )}
        {key === "guidelines" && (
          <small>
            Writing guidance only. Check compliance before approving.
          </small>
        )}
      </label>
    );
  }
  return (
    <div className="brandProfile">
      <div className="between brandSave">
        <div className="grow">
          <h2>{c.name}</h2>
          {dirty && <small role="status">Unsaved changes</small>}
        </div>
        {!c.agencyOnly && (
          <button
            className="btn primary"
            disabled={!dirty || busy || tooLong || !!invalidKit}
            onClick={() =>
              save("brand", changes, "Profile saved", () => setChanges({}))
            }
          >
            Save profile
          </button>
        )}
      </div>
      <div className="panels">
        <section className="panel">
          <h3>Business details</h3>
          {fields.map((row, i) => field(row, i < 2 ? 0 : 3))}
        </section>
        <section className="panel">
          <h3>Writing guide</h3>
          <p>
            {canEditGuide
              ? "Visible to clients and included in AI caption requests. Keep private notes out."
              : "Your agency manages these instructions for caption writers."}
          </p>
          {writingFields.map((row, i) =>
            field(row, i === 0 ? 2 : i >= 3 ? 3 : 0, !canEditGuide),
          )}
        </section>
      </div>
      {canDesign(c, agency, meta) && (
        <VisualKit
          c={c}
          kit={form.creativeKit}
          update={update}
          busy={busy}
          upload={(onUpload) => (
            <UploadButton
              c={c}
              C={C}
              work={work}
              onUpload={onUpload}
              label="Upload logo"
            />
          )}
        />
      )}
      <section className="panel">
        <h3>Content sources</h3>
        <p>
          Give the writer your services, locations and brand details. Check that
          these match your website and Google listing before generating posts.
        </p>
        <div className="row">
          <FcGoogle size={23} />
          <div className="grow">
            <strong>Google Business Profile</strong>
            {c.googleLocations?.map((location, i) => (
              <small key={i}>
                {location.title}
                {location.address && " · " + location.address}
                {location.reviews > 0 && location.rating != null && (
                  <>
                    {" "}
                    · {location.rating}/5 from {location.reviews}{" "}
                    {location.reviews === 1 ? "review" : "reviews"}
                  </>
                )}
              </small>
            ))}
            {c.googleLocations?.length > 0 && (
              <small>
                {c.googleSynced
                  ? "Imported from ZUOPS"
                  : "Saved details · Refresh unavailable"}
              </small>
            )}
          </div>
        </div>
        <div className="row">
          <Globe size={21} />
          Business website
        </div>
        {agency &&
          !portable &&
          c.workspace &&
          (meta.connected.zuops ? (
            <>
              <p>
                Import updates the summary, services, writing style and linked
                Google details. Your writing guide and unsaved edits stay in
                place.
              </p>
              <button
                className="btn"
                onClick={() =>
                  save("setup", {}, "", (v) => {
                    reconcile(v);
                    notify(
                      v.googleSynced
                        ? "ZUOPS profile imported"
                        : "Business imported. Google details unavailable.",
                    );
                  })
                }
              >
                <RefreshCw />
                Import from ZUOPS
              </button>
              <button
                className="btn"
                onClick={() =>
                  save(
                    "website",
                    { website: form.website },
                    "Website read by ZUOPS",
                    reconcile,
                  )
                }
              >
                <Globe />
                Read website with ZUOPS
              </button>
            </>
          ) : (
            <button className="text" onClick={() => go("Settings")}>
              Connect ZUOPS for automatic import <ArrowUpRight />
            </button>
          ))}
      </section>
    </div>
  );
}
function Integration({ name, meta, work, notify, boot }) {
  const mode = meta.modes?.[name] || "offline";
  const label = name === "zuops" ? "ZUOPS" : "Zernio";
  const [revoke, confirmRevoke] = useState(false);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const refresh = () => {
      setWaiting(false);
      boot();
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [waiting]);
  function start() {
    const popup =
      window.self !== window.top ? window.open("about:blank", "_blank") : null;
    if (popup) popup.opener = null;
    work(async () => {
      try {
        const { url } = await request("/api/auth/" + name + "/start", {});
        if (popup) {
          setWaiting(true);
          popup.location.replace(url);
        } else window.location.assign(url);
      } catch (e) {
        popup?.close();
        throw e;
      }
    });
  }
  return (
    <div className="integrationRow">
      <div className="between">
        <div className="grow">
          <strong>{label}</strong>
          <small>
            {
              {
                key: "API key saved",
                offline: meta.syncedAt ? "Imported data only" : "Not connected",
                oauth: "Signed in",
                expired: "Sign in again",
              }[mode]
            }
          </small>
          <small>
            {name === "zernio" ? (
              <>
                Needed for real posts. Connects social accounts, schedules and
                publishes.{" "}
                {mode === "offline" && (
                  <a href="https://zernio.com" target="_blank" rel="noreferrer">
                    Create a Zernio account ↗
                  </a>
                )}
              </>
            ) : (
              "Optional. Adds client workspaces, brand details and AI captions."
            )}
          </small>
        </div>
        {!meta.preview &&
          (mode === "oauth" ? (
            <button className="text" onClick={() => confirmRevoke(!revoke)}>
              {revoke ? "Cancel" : "Disconnect"}
            </button>
          ) : (
            mode !== "key" && (
              <button className="btn" onClick={start}>
                <Link2 />
                Connect {label}
              </button>
            )
          ))}
      </div>
      {revoke && (
        <>
          <p>
            Remove the {label} sign-in from SDM Social? Imported posts and any
            separately configured API key stay in place.
          </p>
          <button
            className="btn"
            onClick={() =>
              work(async () => {
                await request("/api/auth/" + name + "/disconnect", {});
                confirmRevoke(false);
                await boot();
                notify("Sign-in removed");
              })
            }
          >
            Remove sign-in
          </button>
        </>
      )}
      {waiting && (
        <button
          className="text"
          onClick={() => {
            setWaiting(false);
            boot();
          }}
        >
          Refresh after signing in
        </button>
      )}
    </div>
  );
}

function SettingsPage({
  meta,
  c,
  agency,
  work,
  O,
  boot,
  go,
  notify,
  previewSync,
  busy,
  syncOnly,
}) {
  if (portable)
    return (
      <div className="panels">
        <section className="panel">
          <h2>
            {portable.demo ? "Practice workspace" : "Private agency copy"}
          </h2>
          <p>
            This copy works in your browser. Live posts, connected accounts and
            the agency server stay unchanged.
          </p>
          {!portable.demo && (
            <>
              <p>
                Save a new HTML file to keep your edits. It includes data for
                every client. Keep it private.
              </p>
              <button className="btn primary" onClick={downloadCopy}>
                <Copy />
                Save a copy
              </button>
            </>
          )}
          <button className="btn" onClick={() => go("Calendar")}>
            Open calendar
          </button>
        </section>
      </div>
    );
  return (
    <div className="panels">
      {!syncOnly && (
        <section className="panel">
          <h2>Workspace</h2>
          <div className="row">
            <Avatar c={c} />
            <strong>{c.name}</strong>
          </div>
          <p>
            {c.zone} ·{" "}
            {c.demo
              ? "Demo workspace"
              : agency
                ? "Agency access"
                : "Client access"}
          </p>
          {!localNow(c).isValid && (
            <p className="notice">
              Correct this client’s timezone in the source workspace and sync
              again. Scheduling is unavailable until then.
            </p>
          )}
          <button className="btn" onClick={() => go("Brand profile")}>
            <Brush />
            Edit brand profile
          </button>
          {agency &&
            !portable &&
            !c.demo &&
            !c.agencyOnly &&
            (!c.matchState || c.matchState === "confirmed") && (
              <button className="btn" onClick={() => O("share")}>
                <Share2 />
                Client review link
              </button>
            )}
          {meta.login && !token && (
            <button
              className="btn"
              onClick={() =>
                agency
                  ? work(async () => {
                      await request("/api/logout", {});
                      location.reload();
                    })
                  : O("login")
              }
            >
              {agency ? "Sign out" : "Agency sign in"}
            </button>
          )}
        </section>
      )}
      {meta.hosted && !token && meta.readOnly && (!meta.login || agency) && (
        <section className="panel">
          <h2>Agency setup</h2>
          <p>In the Vercel project, open Settings → Environment Variables.</p>
          {!meta.login && (
            <p>
              Set <strong>AGENCY_PASSWORD</strong> to a long, unique password.
              Redeploy and use Agency sign in to view your clients.
            </p>
          )}
          <p>
            For shared drafts, uploads and live integrations, add{" "}
            <strong>DATABASE_URL</strong> from a dedicated Postgres database and
            redeploy.
          </p>
          <p>Keep these values server-side. Never use the VITE_ prefix.</p>
        </section>
      )}
      {agency && !meta.readOnly && (
        <section className="panel">
          <h2>Agency integrations</h2>
          {syncOnly && (
            <p className="notice">
              Sync applies to the agency, not just this report. Check the
              posting connection first. A new post sync will require fresh
              report approvals.
            </p>
          )}
          {["zernio", "zuops"].map((k) => (
            <Integration
              key={k}
              name={k}
              meta={meta}
              work={work}
              boot={boot}
              notify={notify}
            />
          ))}
          <p>
            Last import ·{" "}
            {meta.syncedAt ? new Date(meta.syncedAt).toLocaleString() : "None"}
          </p>
          {meta.preview ? (
            <form
              className="setup"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.target;
                if (f.password.value !== f.confirm.value)
                  return notify("Passwords do not match.");
                work(async () => {
                  await request("/api/secure", { password: f.password.value });
                  await boot();
                  notify("Agency access secured");
                });
              }}
            >
              <h3>Secure agency access</h3>
              <p>
                Set a password to enable client links and live integrations.
                Keep this preview private until you do.
              </p>
              <label>
                Agency password
                <input
                  name="password"
                  autoComplete="new-password"
                  type="password"
                  minLength={12}
                  placeholder="At least 12 characters"
                  required
                />
              </label>
              <label>
                Confirm password
                <input
                  name="confirm"
                  autoComplete="new-password"
                  type="password"
                  required
                />
              </label>
              <button className="btn primary">
                <LockKeyhole />
                Set password
              </button>
            </form>
          ) : (
            <details>
              <summary>Use API keys instead</summary>
              <form
                className="setup"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.target;
                  work(async () => {
                    await request(
                      "/api/keys",
                      Object.fromEntries(new FormData(f)),
                    );
                    f.reset();
                    await boot();
                    notify("Keys verified. Review sync impact when ready.");
                  });
                }}
              >
                <p>
                  Keys are encrypted on the server. Leave a field blank to keep
                  its saved key.
                </p>
                <label>
                  Zernio API key
                  <input
                    name="ZERNIO_API_KEY"
                    autoComplete="off"
                    type="password"
                    placeholder={
                      meta.connected.zernio ? "Key saved" : "Enter key"
                    }
                  />
                </label>
                <label>
                  ZUOPS agency API key
                  <input
                    name="ZUOPS_API_KEY"
                    autoComplete="off"
                    type="password"
                    placeholder={
                      meta.connected.zuops ? "Key saved" : "Enter key"
                    }
                  />
                </label>
                <button className="btn">Save keys</button>
              </form>
            </details>
          )}
          {previewSync && (
            <button className="btn" disabled={busy} onClick={previewSync}>
              <RefreshCw />
              Review sync impact
            </button>
          )}
        </section>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(
  access.invalid ? (
    <Empty title="This access link is invalid." />
  ) : access.connect ? (
    <ConnectionsOnly access={access.connect} />
  ) : (
    <App />
  ),
);
