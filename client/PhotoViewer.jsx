import React, { useRef, useState, useEffect } from "react";
import { Expand, ZoomIn, ZoomOut, X } from "lucide-react";

// The thumbnail already resolved authorization, including any scoped blob.
// Never turn a library selector into a new URL for the full-screen view.
export default function PhotoViewer({ children }) {
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const { alt, src } = children.props;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="photoExpand"
        aria-haspopup="dialog"
        aria-label={"Enlarge " + (alt || "image")}
        title="Enlarge image"
        onClick={() => setOpen(true)}
      >
        {children}
        <span aria-hidden="true">
          <Expand size={17} />
        </span>
      </button>
      {open && (
        <LargePhoto
          src={src}
          alt={alt}
          close={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
    </>
  );
}

function LargePhoto({ src, alt, close: onClose }) {
  const dialog = useRef(null),
    viewport = useRef(null);
  const [zoom, setZoom] = useState(1),
    [failed, fail] = useState(false);
  const [dimensions, measure] = useState("");
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const el = viewport.current;
    if (el) {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    }
  }, [zoom]);
  function close() {
    dialog.current?.close();
    onClose();
  }
  const adjust = (step) => setZoom((z) => Math.min(4, Math.max(1, z + step)));
  return (
    <dialog
      className="largePhoto"
      ref={dialog}
      aria-label="Enlarged image"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
        if (e.key === "+" || e.key === "=") adjust(0.5);
        if (e.key === "-") adjust(-0.5);
        if (e.key === "0") setZoom(1);
      }}
    >
      <div className="photoTools">
        <div>
          <strong>{alt || "Image"}</strong> <small>{dimensions}</small>
        </div>
        <button
          type="button"
          aria-label="Zoom out"
          disabled={zoom === 1 || failed}
          onClick={() => adjust(-0.5)}
        >
          <ZoomOut />
        </button>
        <button
          type="button"
          className="photoFit"
          title="Fit to screen"
          aria-label="Fit to screen"
          onClick={() => setZoom(1)}
        >
          <span aria-live="polite">
            {zoom === 1 ? "Fit" : zoom * 100 + "%"}
          </span>
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={zoom === 4 || failed}
          onClick={() => adjust(0.5)}
        >
          <ZoomIn />
        </button>
        <button type="button" aria-label="Close enlarged image" onClick={close}>
          <X />
        </button>
      </div>
      <div
        className="photoViewport"
        ref={viewport}
        tabIndex={0}
        aria-label="Scroll to inspect image"
        role="region"
      >
        {failed ? (
          <p role="alert">Image unavailable. Close to return to the post.</p>
        ) : (
          <img
            alt={alt || "Image"}
            src={src}
            referrerPolicy="no-referrer"
            onLoad={(e) =>
              measure(
                e.currentTarget.naturalWidth +
                  " × " +
                  e.currentTarget.naturalHeight,
              )
            }
            onError={() => fail(true)}
            style={{
              width: zoom * 100 + "%",
              height: zoom * 100 + "%",
              cursor: zoom === 1 ? "zoom-in" : "zoom-out",
            }}
            onDoubleClick={() => setZoom(zoom === 1 ? 2 : 1)}
          />
        )}
      </div>
    </dialog>
  );
}
