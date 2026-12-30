import { useState, useEffect, useMemo, useRef } from "react";
import api from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Printer, Search, Minus, Plus, Trash2, Loader2, Download } from "lucide-react";

const FILL_KEY = "sticker_sheet_fillers_v1";
const MARGIN_KEY = "sticker_sheet_margin_v1";
const MODE_KEY = "sticker_sheet_fill_mode_v1";
const inch = (mm) => (mm / 25.4).toFixed(2);
const DEFAULT_FILLERS = ["Eucalyptus 50ml", "Eucalyptus 30ml", "Eucalyptus 10ml"];
const SIZE_ORDER = ["10ml", "30ml", "50ml", "100ml", "250ml", "500ml", "1L"];
const imgUrl = (p) => encodeURI(`${process.env.REACT_APP_BACKEND_URL || ""}${p}`);
const sizeOf = (name) => name.split(" ").pop();

function readJSON(key, dflt) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : dflt; } catch { return dflt; }
}

function SheetPreview({ page, thumbs, index }) {
  return (
    <div className="border rounded bg-white shadow-sm" data-testid={`sheet-preview-${index}`}>
      <svg viewBox="0 0 210 297" className="w-full h-auto block">
        <rect x="0" y="0" width="210" height="297" fill="#fff" />
        <g transform={`translate(${page.margin} ${page.margin})`}>
          {page.items.map((s, i) => (
            <g key={i}>
              {s.rot ? (
                <image href={thumbs[s.name]} x="0" y="0" width={s.h} height={s.w} preserveAspectRatio="none"
                  transform={`translate(${s.x} ${s.y + s.h}) rotate(-90)`} />
              ) : (
                <image href={thumbs[s.name]} x={s.x} y={s.y} width={s.w} height={s.h} preserveAspectRatio="none" />
              )}
              <rect x={s.x} y={s.y} width={s.w} height={s.h} fill={s.filler ? "rgba(14,165,233,0.10)" : "none"}
                stroke={s.filler ? "#0ea5e9" : "#555"} strokeWidth={s.filler ? 0.6 : 0.35} strokeDasharray={s.filler ? "2 1.2" : "none"} />
            </g>
          ))}
        </g>
      </svg>
      <div className="text-[11px] text-center text-muted-foreground py-1">Page {index + 1}</div>
    </div>
  );
}

export default function StickerSheets() {
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [sizeFilter, setSizeFilter] = useState("all");
  const [qty, setQty] = useState({});
  const [fillMode, setFillMode] = useState(() => readJSON(MODE_KEY, "bestsellers"));
  const [bestsellers, setBestsellers] = useState([]);
  const [fillers, setFillers] = useState(() => readJSON(FILL_KEY, DEFAULT_FILLERS));
  const [margin, setMargin] = useState(() => readJSON(MARGIN_KEY, 3));
  const [layout, setLayout] = useState(null);
  const [laying, setLaying] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [ready, setReady] = useState(null); // { url, name } of the last made PDF
  const reqId = useRef(0);

  useEffect(() => {
    api.get("/sticker-sheets/catalog")
      .then((r) => { setCatalog(r.data.stickers || []); setBestsellers(r.data.bestsellers || []); })
      .catch(() => toast.error("Could not load stickers"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { try { localStorage.setItem(FILL_KEY, JSON.stringify(fillers)); } catch { /* ignore */ } }, [fillers]);
  useEffect(() => { try { localStorage.setItem(MODE_KEY, JSON.stringify(fillMode)); } catch { /* ignore */ } }, [fillMode]);
  useEffect(() => { try { localStorage.setItem(MARGIN_KEY, JSON.stringify(margin)); } catch { /* ignore */ } }, [margin]);

  const thumbs = useMemo(() => Object.fromEntries(catalog.map((s) => [s.name, imgUrl(s.thumb)])), [catalog]);
  const selected = useMemo(() => Object.entries(qty).filter(([, n]) => n > 0), [qty]);
  const totalSelected = selected.reduce((a, [, n]) => a + n, 0);
  const body = useMemo(() => ({
    items: Object.fromEntries(selected),
    fillers: fillMode === "custom" ? fillers : [],
    filler_mode: fillMode,
    margin_mm: Number(margin) || 0,
  }), [selected, fillMode, fillers, margin]);

  // live preview of the A4 pages
  useEffect(() => {
    if (!selected.length) { setLayout(null); return undefined; }
    const id = ++reqId.current;
    setLaying(true);
    const t = setTimeout(() => {
      api.post("/sticker-sheets/layout", body)
        .then((r) => { if (id === reqId.current) setLayout(r.data); })
        .catch((e) => { if (id === reqId.current) { setLayout(null); toast.error(e.response?.data?.detail || "Layout failed"); } })
        .finally(() => { if (id === reqId.current) setLaying(false); });
    }, 350);
    return () => clearTimeout(t);
  }, [body, selected.length]);

  const sizes = useMemo(() => SIZE_ORDER.filter((s) => catalog.some((c) => sizeOf(c.name) === s)), [catalog]);
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return catalog.filter((s) => (sizeFilter === "all" || sizeOf(s.name) === sizeFilter)
      && (!k || s.name.toLowerCase().includes(k) || s.skus.some((x) => x.sku.toLowerCase().includes(k))));
  }, [catalog, q, sizeFilter]);

  const setN = (name, n) => setQty((p) => ({ ...p, [name]: Math.max(0, Math.min(500, Number.isFinite(n) ? n : 0)) }));
  const toggleFiller = (name) => setFillers((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));

  // The PDF is fetched first and then saved with a download link (works in every
  // browser). Opening a blank tab before the fetch and pointing it at the file
  // left staff on about:blank, because Chrome/Edge block that.
  const printPdf = async () => {
    setPrinting(true);
    try {
      const r = await api.post("/sticker-sheets/pdf", body, { responseType: "blob" });
      const cd = r.headers?.["content-disposition"] || "";
      const m = cd.match(/filename="?([^";]+)"?/i);
      const name = m ? m[1] : `stickers-${Date.now()}.pdf`;
      const url = URL.createObjectURL(new Blob([r.data], { type: "application/pdf" }));
      if (ready?.url) URL.revokeObjectURL(ready.url);
      setReady({ url, name });
      const a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      toast.success("PDF downloaded. Open it and print at 100% / Actual size (not Fit to page)");
    } catch (e) {
      let msg = "Could not make the PDF";
      try { msg = JSON.parse(await e.response.data.text()).detail || msg; } catch { /* ignore */ }
      toast.error(msg);
    } finally {
      setPrinting(false);
    }
  };

  const pages = (layout?.pages || []).map((items) => ({ items, margin: layout.margin }));
  const extraTotal = Object.values(layout?.extra || {}).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-4" data-testid="sticker-sheets-page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Printer className="w-6 h-6" /> Amazon Sticker Sheets</h1>
          <p className="text-sm text-muted-foreground">Pick stickers and quantities. They are packed onto A4 with no gaps, and leftover space is filled with spare stickers.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_420px] gap-4">
        {/* catalog */}
        <Card>
          <CardContent className="p-3 space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-muted-foreground" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search oil or Amazon SKU" className="pl-8" data-testid="sticker-search" />
              </div>
              <div className="flex flex-wrap gap-1">
                {["all", ...sizes].map((s) => (
                  <Button key={s} size="sm" variant={sizeFilter === s ? "default" : "outline"} onClick={() => setSizeFilter(s)} data-testid={`sticker-size-${s}`}>
                    {s === "all" ? "All" : s}
                  </Button>
                ))}
              </div>
            </div>
            {loading ? (
              <div className="py-12 text-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin inline mr-2" />Loading stickers…</div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-2">
                {shown.map((s) => {
                  const n = qty[s.name] || 0;
                  return (
                    <div key={s.name} className={`border rounded-md p-2 flex flex-col gap-1.5 ${n ? "ring-2 ring-primary border-primary" : ""}`} data-testid={`sticker-card-${s.name}`}>
                      <button type="button" className="bg-white rounded h-24 flex items-center justify-center overflow-hidden" onClick={() => setN(s.name, n + 1)} title="Click to add one">
                        <img src={thumbs[s.name]} alt={s.name} loading="lazy" className="max-h-24 max-w-full object-contain" />
                      </button>
                      <div className="text-xs font-medium leading-tight">{s.name}</div>
                      <div className="text-[10px] text-muted-foreground" data-testid={`sticker-size-label-${s.name}`}>
                        {s.w} × {s.h} mm ({inch(s.w)} × {inch(s.h)} in) · MRP ₹{s.mrp}
                        {s.sold_90d > 0 && <span className="ml-1 text-emerald-700 dark:text-emerald-400">· {s.sold_90d} sold/90d</span>}
                      </div>
                      <div className="flex gap-1">
                        <a href={imgUrl(s.pdf)} download={`${s.name}.pdf`} target="_blank" rel="noreferrer" className="flex-1" data-testid={`sticker-dl-pdf-${s.name}`}>
                          <Button size="sm" variant="outline" className="h-6 w-full text-[10px] px-1"><Download className="w-3 h-3 mr-0.5" />PDF</Button>
                        </a>
                        <a href={imgUrl(s.png)} download={`${s.name}.png`} target="_blank" rel="noreferrer" className="flex-1" data-testid={`sticker-dl-png-${s.name}`}>
                          <Button size="sm" variant="outline" className="h-6 w-full text-[10px] px-1"><Download className="w-3 h-3 mr-0.5" />PNG</Button>
                        </a>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => setN(s.name, n - 1)} disabled={!n} data-testid={`sticker-minus-${s.name}`}><Minus className="w-3 h-3" /></Button>
                        <Input type="number" min={0} value={n || ""} placeholder="0" onChange={(e) => setN(s.name, parseInt(e.target.value, 10))}
                          className="h-7 text-center px-1" data-testid={`sticker-qty-${s.name}`} />
                        <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => setN(s.name, n + 1)} data-testid={`sticker-plus-${s.name}`}><Plus className="w-3 h-3" /></Button>
                      </div>
                    </div>
                  );
                })}
                {!shown.length && <div className="col-span-full py-8 text-center text-sm text-muted-foreground">No sticker matches.</div>}
              </div>
            )}
          </CardContent>
        </Card>

        {/* print panel */}
        <div className="space-y-3 xl:sticky xl:top-4 self-start">
          <Card>
            <CardContent className="p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-sm">To print ({totalSelected})</div>
                {selected.length > 0 && <Button size="sm" variant="ghost" onClick={() => setQty({})} data-testid="sticker-clear"><Trash2 className="w-3.5 h-3.5 mr-1" />Clear</Button>}
              </div>
              {selected.length ? (
                <div className="space-y-1 max-h-48 overflow-auto">
                  {selected.map(([name, n]) => (
                    <div key={name} className="flex items-center justify-between text-sm">
                      <span>{name}</span>
                      <span className="flex items-center gap-1">
                        <Badge variant="outline">{n}</Badge>
                        <button type="button" className="text-muted-foreground hover:text-destructive" onClick={() => setN(name, 0)}><Trash2 className="w-3.5 h-3.5" /></button>
                      </span>
                    </div>
                  ))}
                </div>
              ) : <div className="text-sm text-muted-foreground">Nothing picked yet.</div>}

              <div className="border-t pt-2 space-y-2">
                <div className="text-sm font-medium">Fill leftover paper with</div>
                <div className="flex flex-wrap gap-1">
                  {[["bestsellers", "Best sellers (auto)"], ["custom", "Choose myself"], ["none", "Nothing"]].map(([k, l]) => (
                    <Button key={k} size="sm" variant={fillMode === k ? "default" : "outline"} className="h-7 text-xs" onClick={() => setFillMode(k)} data-testid={`sticker-fill-${k}`}>{l}</Button>
                  ))}
                </div>
                {fillMode === "bestsellers" && (
                  <div className="text-[11px] text-muted-foreground">
                    Top {bestsellers.length} Amazon sellers of the last 90 days, mixed: {bestsellers.join(", ") || "no sales data yet"}
                  </div>
                )}
                {fillMode === "custom" && (
                  <div className="space-y-1">
                    <div className="text-[11px] text-muted-foreground">Spare stickers used to fill gaps (biggest that fits first):</div>
                    <div className="flex flex-wrap gap-1 max-h-28 overflow-auto">
                      {catalog.map((s) => (
                        <button key={s.name} type="button" onClick={() => toggleFiller(s.name)} data-testid={`sticker-filler-${s.name}`}
                          className={`text-[11px] px-1.5 py-0.5 rounded border ${fillers.includes(s.name) ? "bg-sky-100 border-sky-400 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200" : "text-muted-foreground"}`}>
                          {s.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-2 text-sm">
                  <span>Page margin</span>
                  <Input type="number" min={0} max={10} step={0.5} value={margin} onChange={(e) => setMargin(e.target.value)} className="h-7 w-20" data-testid="sticker-margin" />
                  <span className="text-muted-foreground">mm</span>
                </div>
              </div>

              <div className="border-t pt-2 text-sm space-y-1" data-testid="sticker-summary">
                {laying && <div className="text-muted-foreground"><Loader2 className="w-3.5 h-3.5 animate-spin inline mr-1" />Arranging…</div>}
                {layout && !laying && (
                  <>
                    <div><b>{layout.pages.length}</b> A4 sheet{layout.pages.length > 1 ? "s" : ""} · paper used {layout.paper_used_pct}%</div>
                    {extraTotal > 0 && (
                      <div className="text-sky-700 dark:text-sky-300">+ {extraTotal} spare: {Object.entries(layout.extra).map(([k, v]) => `${v}× ${k}`).join(", ")}</div>
                    )}
                  </>
                )}
              </div>
              <Button className="w-full" onClick={printPdf} disabled={!selected.length || printing || laying} data-testid="sticker-print-btn">
                {printing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Printer className="w-4 h-4 mr-2" />}
                {printing ? "Making PDF..." : "Print / Download PDF"}
              </Button>
              {ready && !printing && (
                <div className="flex gap-2" data-testid="sticker-pdf-ready">
                  <Button variant="outline" size="sm" className="flex-1" data-testid="sticker-open-pdf"
                          onClick={() => window.open(ready.url, "_blank")}>
                    <Printer className="w-4 h-4 mr-1" /> Open PDF to print
                  </Button>
                  <Button variant="outline" size="sm" className="flex-1" asChild>
                    <a href={ready.url} download={ready.name} data-testid="sticker-save-pdf"><Download className="w-4 h-4 mr-1" /> Save again</a>
                  </Button>
                </div>
              )}
              <div className="text-[11px] text-muted-foreground">Print at <b>100% / Actual size</b>, never "Fit to page", or the stickers come out the wrong size.</div>
            </CardContent>
          </Card>

          {pages.length > 0 && (
            <div className="grid grid-cols-2 gap-2" data-testid="sticker-preview">
              {pages.map((p, i) => <SheetPreview key={i} page={p} thumbs={thumbs} index={i} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
