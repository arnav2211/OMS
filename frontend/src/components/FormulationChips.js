import { useEffect, useMemo, useRef, useState } from "react";
import api from "@/lib/api";
import { toast } from "sonner";
import { Check, HelpCircle, PackageX, X } from "lucide-react";

// Shared item list for the "what does this word mean?" picker (fetched once per page).
let itemsPromise = null;
const loadItems = () => {
  if (!itemsPromise) itemsPromise = api.get("/stock/items").then((r) => r.data || []).catch((e) => { itemsPromise = null; throw e; });
  return itemsPromise;
};

const fmt = (c) => (c.qty != null ? `${c.qty} ${c.unit || ""}`.trim() : "amount?");

/** Chips under a formulation box: what each piece of the shorthand means.
 *  green = found in the stock app · amber = known, but no can in stock now ·
 *  grey = not in the stock app yet · red = not understood (admin taps it to teach the word). */
export default function FormulationChips({ productName, text, qty, unit, canTeach }) {
  const [comps, setComps] = useState(null);
  const [teach, setTeach] = useState(null);   // component being taught
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!(text || "").trim()) { setComps([]); return; }
    const my = ++seq.current;
    const t = setTimeout(() => {
      api.post("/stock/read", { product_name: productName || "", formulation: text || "", qty: Number(qty) || null, unit: unit || "" })
        .then((r) => { if (my === seq.current) setComps(r.data.components || []); })
        .catch(() => { if (my === seq.current) setComps(null); });
    }, 400);
    return () => clearTimeout(t);
  }, [text, productName, qty, unit, tick]);

  if (!comps || comps.length === 0) return null;
  const unknown = comps.filter((c) => c.state === "unknown").length;
  return (
    <div className="space-y-1.5" data-testid="formulation-chips">
      <div className="flex flex-wrap gap-1.5">
        {comps.map((c, i) => {
          const style = c.state === "ok" ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
            : c.state === "nocan" ? "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
            : c.state === "nostock" ? "border-slate-300 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            : "border-red-300 bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300";
          const Icon = c.state === "ok" ? Check : c.state === "unknown" ? HelpCircle : PackageX;
          return (
            <button type="button" key={i} disabled={!canTeach}
              onClick={() => canTeach && setTeach(c)}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${style} ${canTeach ? "cursor-pointer" : "cursor-default"}`}
              title={canTeach ? "Tap to change what this word means" : ""} data-testid={`chip-${c.state}`}>
              <Icon className="w-3 h-3" />
              {c.state === "ok" || c.state === "nocan"
                ? <span><b>{c.item_name}</b>{c.supplier_code ? ` · ${c.supplier_code}` : ""} · {fmt(c)}{c.filled ? " (rest)" : ""}{c.state === "nocan" ? " · no can in stock" : ""}</span>
                : c.state === "nostock"
                  ? <span>{c.label} · {fmt(c)} · not in stock app yet</span>
                  : <span>“{c.key || c.label}” · {fmt(c)} · ?</span>}
            </button>
          );
        })}
      </div>
      {unknown > 0 && canTeach && !teach && (
        <div className="text-[11px] text-red-700 dark:text-red-300">Tap a red word to tell the OMS what it is. It will remember it for every order.</div>
      )}
      {teach && <TeachWord comp={teach} onClose={() => setTeach(null)} onDone={() => { setTeach(null); setTick((x) => x + 1); }} />}
    </div>
  );
}

function TeachWord({ comp, onClose, onDone }) {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const word = comp.key || comp.label;

  useEffect(() => { loadItems().then(setItems).catch(() => toast.error("Could not load the stock app items")); }, []);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!items) return [];
    return (s ? items.filter((i) => i.name.toLowerCase().includes(s)) : items).slice(0, 40);
  }, [items, q]);

  const save = async (body) => {
    setBusy(true);
    try { await api.post("/stock/words", { word, ...body }); toast.success(`Saved: “${word}”`); onDone(); }
    catch (e) { toast.error(e.response?.data?.detail || "Could not save"); }
    finally { setBusy(false); }
  };
  const forget = async () => {
    setBusy(true);
    try { await api.delete(`/stock/words/${encodeURIComponent(word)}`); toast.success("Forgotten"); onDone(); }
    catch (e) { toast.error(e.response?.data?.detail || "Could not forget"); }
    finally { setBusy(false); }
  };

  return (
    <div className="rounded-md border border-violet-300 bg-white dark:bg-slate-900 p-2 space-y-2" data-testid="teach-word">
      <div className="flex items-start gap-2">
        <div className="flex-1 text-xs">
          <div className="font-semibold">What is “{word}”?</div>
          <div className="text-muted-foreground">Choose the oil from the stock app. The OMS will read “{word}” as this in every order.</div>
        </div>
        <button type="button" onClick={onClose} className="p-1 text-muted-foreground"><X className="w-4 h-4" /></button>
      </div>
      {!picked ? (
        <>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the stock app…"
            className="w-full h-8 rounded border bg-transparent px-2 text-xs" data-testid="teach-search" />
          <div className="max-h-44 overflow-y-auto rounded border divide-y">
            {items == null ? <div className="p-2 text-xs text-muted-foreground">Loading…</div>
              : list.length === 0 ? <div className="p-2 text-xs text-muted-foreground">Nothing found</div>
              : list.map((i) => (
                <button type="button" key={i.name} onClick={() => { setPicked(i); setCode(i.codes.length === 1 ? i.codes[0] : ""); }}
                  className="w-full text-left px-2 py-1.5 text-xs hover:bg-violet-50 dark:hover:bg-violet-950/30 flex items-center gap-2">
                  <span className="font-medium">{i.name}</span>
                  {i.codes.length > 0 && <span className="ml-auto text-[10px] text-muted-foreground">{i.codes.join(", ")}</span>}
                </button>
              ))}
          </div>
        </>
      ) : (
        <div className="space-y-2 text-xs">
          <div>“{word}” = <b>{picked.name}</b></div>
          {picked.codes.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-muted-foreground">Code:</span>
              {["", ...picked.codes].map((c) => (
                <button type="button" key={c || "any"} onClick={() => setCode(c)}
                  className={`rounded-full border px-2 py-0.5 ${code === c ? "bg-violet-600 text-white border-violet-600" : ""}`}>{c || "Any"}</button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => save({ item_name: picked.name, supplier_code: code || null })}
              className="h-8 px-3 rounded bg-violet-600 text-white font-semibold disabled:opacity-50" data-testid="teach-save">Save</button>
            <button type="button" onClick={() => setPicked(null)} className="h-8 px-3 rounded border">Back</button>
          </div>
        </div>
      )}
      <div className="flex gap-2 flex-wrap pt-1 border-t">
        <button type="button" disabled={busy} onClick={() => save({ none: true })}
          className="h-8 px-3 rounded border border-slate-400 text-xs font-semibold" data-testid="teach-nostock">Not in stock app yet</button>
        {comp.taught && <button type="button" disabled={busy} onClick={forget} className="h-8 px-3 rounded text-xs text-red-600">Forget this word</button>}
      </div>
    </div>
  );
}
