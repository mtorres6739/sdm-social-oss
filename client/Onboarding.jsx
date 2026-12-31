import React, { useState } from "react";
import { Check, Plus, RefreshCw, Link2 } from "lucide-react";
import "./onboarding.css";

const zones = (() => {
  try {
    const list = Intl.supportedValuesOf("timeZone");
    return list.includes("UTC") ? list : ["UTC", ...list];
  } catch {
    return ["UTC"];
  }
})();
const localZone = () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zones.includes(zone) ? zone : "UTC";
};

// Shown until the first real client has a connected social account.
export const needsSetup = (meta) =>
  !!meta?.agency &&
  !meta.readOnly &&
  !meta.clients.some((c) => !c.demo && c.connected);

export function SetupGuide({
  meta,
  go,
  openAdd,
  previewSync,
  openClient,
  busy,
}) {
  const clients = meta.clients.filter((c) => !c.demo);
  const secure = !meta.preview,
    connected = !!meta.connected.zernio;
  const steps = [
    {
      title: "Set a password",
      done: secure,
      text: "It protects your clients and unlocks live connections.",
      action: (
        <button className="btn primary" onClick={() => go("Settings")}>
          Set a password
        </button>
      ),
    },
    {
      title: "Connect Zernio",
      done: connected,
      text: "Zernio links to the social networks and publishes your posts. Its first two social accounts are free.",
      action: (
        <button className="btn primary" onClick={() => go("Settings")}>
          <Link2 />
          Connect Zernio
        </button>
      ),
    },
    {
      title: "Add your clients",
      done: clients.length > 0,
      text: "Add one now, or import the profiles you already have in Zernio. For your own business, add yourself as a client.",
      action: (
        <>
          <button className="btn primary" disabled={busy} onClick={openAdd}>
            <Plus />
            Add a client
          </button>
          {previewSync && (
            <button className="btn" disabled={busy} onClick={previewSync}>
              <RefreshCw />
              Import from Zernio
            </button>
          )}
        </>
      ),
    },
    {
      title: "Connect their social accounts",
      done: false,
      text: "Sign in yourself, or send your client a private link.",
      action: (
        <button
          className="btn primary"
          disabled={busy}
          onClick={() => openClient(clients[0].id)}
        >
          <Link2 />
          Connect accounts
        </button>
      ),
    },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <section className="setupGuide" aria-labelledby="setup-title">
      <h2 id="setup-title">Connect your own accounts</h2>
      <p>
        Sunny Side Bakery is a practice client. Nothing you do there is
        published. When you’re ready for real posts, finish these steps.
      </p>
      <ol>
        {steps.map((s, i) => (
          <li
            key={s.title}
            className={s.done ? "done" : i === current ? "current" : ""}
            aria-current={i === current ? "step" : undefined}
          >
            <span className="setupMark" aria-hidden="true">
              {s.done ? <Check size={16} /> : i + 1}
            </span>
            <div>
              <strong>
                {s.title}
                {s.done && <span className="srOnly"> · Done</span>}
              </strong>
              {i === current && (
                <>
                  <p>{s.text}</p>
                  <div className="setupActions">{s.action}</div>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function AddClient({ Modal, close, meta, go, busy, add }) {
  const [name, setName] = useState(""),
    [zone, setZone] = useState(localZone);
  const ready = !meta.preview && meta.connected.zernio;
  return (
    <Modal title="Add a client" close={close} locked={busy}>
      {!ready ? (
        <>
          <p>
            {meta.preview
              ? "Set a password and connect Zernio first. Zernio keeps each client’s social accounts."
              : "Connect Zernio first. It keeps each client’s social accounts."}
          </p>
          <button
            className="btn primary"
            onClick={() => {
              close();
              go("Settings");
            }}
          >
            Open Settings
          </button>
        </>
      ) : (
        <form
          className="addClient"
          onSubmit={(e) => {
            e.preventDefault();
            add({ name, zone });
          }}
        >
          <label>
            Business name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              required
              disabled={busy}
              autoComplete="off"
              placeholder="Harbor Coffee"
            />
          </label>
          <label>
            Time zone
            <select
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              disabled={busy}
            >
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <small>
            Posts are planned in this time zone. This also creates a free
            profile for the client in Zernio.
          </small>
          <div className="end">
            <button
              type="button"
              className="btn"
              onClick={close}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={busy || name.trim().length < 2}
            >
              Add client
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
