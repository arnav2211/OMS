import { useEffect, useRef, useState } from "react";
import { ClipboardPaste } from "lucide-react";
import { toast } from "sonner";

// Wraps an image uploader so a laptop user can also drag images onto it or paste them (Ctrl+V or the
// Paste button). Files go to onFiles(File[]) exactly like files picked with the file chooser.
//
// Ctrl+V goes to one box on the page: the one that has focus, else the one under the mouse, else the
// only box showing. While a dialog is open only boxes inside the dialog take it.

const zones = new Set();
let listening = false;

const imagesOnly = (list) => Array.from(list || []).filter((f) => f && f.type && f.type.startsWith("image/"));

function onDocumentPaste(e) {
  const files = imagesOnly(Array.from(e.clipboardData?.items || [])
    .filter((it) => it.kind === "file").map((it) => it.getAsFile()));
  if (!files.length) return;                                   // text paste: leave it alone
  let live = [...zones].filter((z) => z.el() && z.el().getClientRects().length > 0 && !z.disabled());
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
  if (dialogs.length) live = live.filter((z) => dialogs.some((d) => d.contains(z.el())));
  if (!live.length) return;
  const active = document.activeElement;
  const pick = live.find((z) => z.el().contains(active)) || live.find((z) => z.hovered())
    || (live.length === 1 ? live[0] : null);
  if (!pick) {
    toast.info("Point the mouse at the box the image is for, then press Ctrl+V again");
    return;
  }
  e.preventDefault();
  pick.send(files);
}

export function ImageDropPaste({ onFiles, multiple = true, disabled = false, children, className = "", hint = true, testId }) {
  const ref = useRef(null);
  const hovered = useRef(false);
  const [dragging, setDragging] = useState(false);
  const latest = useRef({ onFiles, multiple, disabled });
  latest.current = { onFiles, multiple, disabled };

  const send = (files) => {
    const { onFiles: cb, multiple: many } = latest.current;
    if (files.length) cb(many ? files : files.slice(0, 1));
  };

  useEffect(() => {
    const zone = { el: () => ref.current, hovered: () => hovered.current, disabled: () => latest.current.disabled, send };
    zones.add(zone);
    if (!listening) { document.addEventListener("paste", onDocumentPaste); listening = true; }
    return () => { zones.delete(zone); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pasteButton = async () => {
    try {
      const items = await navigator.clipboard.read();
      const files = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) {
          const blob = await item.getType(type);
          files.push(new File([blob], `pasted-${Date.now()}-${files.length}.${type.split("/")[1] || "png"}`, { type }));
        }
      }
      if (!files.length) { toast.info("No image copied. Copy a screenshot or image first."); return; }
      send(files);
    } catch {
      toast.info("Press Ctrl+V to paste the image");
    }
  };

  const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes("Files");

  return (
    <div
      ref={ref}
      data-testid={testId}
      onMouseEnter={() => { hovered.current = true; }}
      onMouseLeave={() => { hovered.current = false; }}
      onDragOver={(e) => { if (disabled || !hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; if (!dragging) setDragging(true); }}
      onDragLeave={(e) => { if (!ref.current?.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDragging(false);
        if (disabled) return;
        const files = imagesOnly(e.dataTransfer.files);
        if (!files.length) { toast.error("Only images can be dropped here"); return; }
        send(files);
      }}
      className={`relative rounded-lg transition-colors ${dragging ? "ring-2 ring-primary bg-primary/5" : ""} ${className}`}
    >
      {children}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/80 text-sm font-medium text-primary">
          Drop image{multiple ? "s" : ""} here
        </div>
      )}
      {hint && (
        <div className="hidden md:flex items-center gap-2 mt-1.5 text-[11px] text-muted-foreground">
          <button type="button" onClick={pasteButton} disabled={disabled}
            className="inline-flex items-center gap-1 rounded border px-2 py-0.5 hover:bg-accent disabled:opacity-50"
            data-testid={testId ? `${testId}-paste` : undefined}>
            <ClipboardPaste className="w-3 h-3" /> Paste
          </button>
          <span>or press Ctrl+V, or drag &amp; drop the image here</span>
        </div>
      )}
    </div>
  );
}
