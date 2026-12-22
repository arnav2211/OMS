import { useEffect, useRef, useState } from "react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { Camera, ScanLine, Flashlight, FlashlightOff } from "lucide-react";

/** What was scanned: a can label (/c/TAG) or a rack/row sign (/l/CODE).
 *  Typed text: place codes have dashes (PH-B702-AR2-SR1-S2), can codes don't. */
export function parseStockScan(text) {
  const t = (text || "").trim();
  const place = t.match(/\/l\/([^/?#\s]+)/i);
  if (place) return { kind: "place", key: decodeURIComponent(place[1]).toUpperCase() };
  const can = t.match(/\/c\/([^/?#\s]+)/i);
  if (can) return { kind: "can", key: decodeURIComponent(can[1]).toUpperCase() };
  if (!t) return null;
  return { kind: t.includes("-") ? "place" : "can", key: t.toUpperCase() };
}

let seq = 0;

/** Camera QR reader. Uses html5-qrcode (already in the OMS), with the phone's own
 *  detector when there is one. keepOpen = stays on for the next scan. */
export default function StockQrScanner({ onResult, keepOpen = false }) {
  const [boxId] = useState(() => `stock-qr-${++seq}`);
  const lastRef = useRef({ text: "", at: 0 });
  const qrRef = useRef(null);
  const resultRef = useRef(onResult);
  resultRef.current = onResult;
  const [state, setState] = useState("idle"); // idle | starting | on | error
  const [err, setErr] = useState("");
  const [torchOk, setTorchOk] = useState(false);
  const [torch, setTorch] = useState(false);
  const [typed, setTyped] = useState("");

  const stop = async () => {
    const q = qrRef.current; qrRef.current = null;
    if (q) { try { await q.stop(); } catch {} try { q.clear(); } catch {} }
  };

  const start = async () => {
    setState("starting"); setErr("");
    await stop();
    try {
      const q = new Html5Qrcode(boxId, { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        experimentalFeatures: { useBarCodeDetectorIfSupported: true }, verbose: false });
      qrRef.current = q;
      await q.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 220, height: 220 } }, (text) => {
        const now = Date.now();
        if (text === lastRef.current.text && now - lastRef.current.at < 2500) return;
        lastRef.current = { text, at: now };
        if (navigator.vibrate) navigator.vibrate(80);
        if (!keepOpen) { stop(); setState("idle"); }
        resultRef.current(text);
      }, () => {});
      setState("on"); setTorch(false);
      setTimeout(() => { try { setTorchOk(!!q.getRunningTrackCapabilities?.().torch); } catch { setTorchOk(false); } }, 800);
    } catch (e) {
      setState("error");
      const m = String(e?.name || e || "");
      setErr(m.includes("NotAllowed") || m.includes("Permission")
        ? "Camera permission was refused. Allow the camera for this site, or type the code below."
        : "Couldn't open the camera. Type the code below instead.");
    }
  };

  const toggleTorch = async () => {
    try { await qrRef.current?.applyVideoConstraints({ advanced: [{ torch: !torch }] }); setTorch(!torch); }
    catch { setTorchOk(false); }
  };

  useEffect(() => { start(); return () => { stop(); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submitTyped = (e) => {
    e.preventDefault();
    if (typed.trim()) { resultRef.current(typed.trim()); setTyped(""); }
  };

  return (
    <div className="space-y-2">
      <div className="relative bg-black rounded-md overflow-hidden min-h-[220px]">
        <div id={boxId} className="w-full [&_video]:w-full [&_video]:object-cover" />
        {state === "on" && torchOk && (
          <button type="button" onClick={toggleTorch}
            className={`absolute top-2 right-2 z-10 inline-flex items-center gap-1 px-3 py-2 rounded-full text-sm font-semibold shadow ${torch ? "bg-yellow-300 text-black" : "bg-black/60 text-white border border-white/50"}`}>
            {torch ? <Flashlight className="w-4 h-4" /> : <FlashlightOff className="w-4 h-4" />} {torch ? "Light ON" : "Light"}
          </button>
        )}
        {state !== "on" && (
          <div className="absolute inset-0 grid place-items-center text-white/80 text-sm p-4 text-center">
            {state === "starting" ? "Opening camera…" : state === "error" ? (
              <div className="space-y-3"><div>{err}</div><button type="button" className="rounded bg-white/90 text-black px-3 py-1.5 font-semibold" onClick={start}>Try again</button></div>
            ) : (
              <button type="button" className="rounded bg-white/90 text-black px-3 py-1.5 font-semibold" onClick={start}><Camera className="w-4 h-4 mr-1 inline" />Start camera</button>
            )}
          </div>
        )}
      </div>
      {state === "on" && <div className="text-xs text-muted-foreground flex items-center gap-1"><ScanLine className="w-3 h-3" /> Hold the QR inside the box</div>}
      <form onSubmit={submitTyped} className="flex gap-2">
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type the code on the sticker"
          className="flex-1 h-10 rounded-md border bg-transparent px-3 text-sm uppercase" autoCapitalize="characters" data-testid="scan-typed" />
        <button type="submit" className="h-10 px-4 rounded-md border text-sm font-semibold">OK</button>
      </form>
    </div>
  );
}
