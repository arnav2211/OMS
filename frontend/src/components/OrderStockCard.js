import { useCallback, useEffect, useMemo, useState } from "react";
import api from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Loader2, ScanLine, PackageCheck, PackageX, Check, HelpCircle, MapPin, Undo2, UserRound, X } from "lucide-react";
import StockQrScanner, { parseStockScan } from "@/components/StockQrScanner";

// Packers take oil out of cans and keep the cans back, inside the order.
// Every entry is saved in the name of the person on this order's timer (or their PIN).
const UNITS = ["g", "kg", "mL", "L"];
const deviceId = () => {
  try {
    let d = localStorage.getItem("work_device_id");
    if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem("work_device_id", d); }
    return d;
  } catch { return "phone"; }
};
const clock = (iso) => { try { return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const err = (e, f) => { const d = e?.response?.data?.detail; return typeof d === "string" ? d : (d?.message || f); };
const toBase = (q, u) => (u === "g" || u === "mL" ? q / 1000 : q);
// "Aroma Room 1 › Rack 1 › Rack 1 · Row 9" -> "Rack 1 · Row 9" (the row's name already says its rack)
const short = (p) => {
  const parts = (p || "").split(" › ").filter(Boolean);
  if (parts.length >= 2 && parts[parts.length - 1].startsWith(parts[parts.length - 2])) return parts[parts.length - 1];
  return parts.slice(-2).join(" › ");
};

export default function OrderStockCard({ orderId, stock, onChanged }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [who, setWho] = useState("");         // name chosen from the timer
  const [pin, setPin] = useState("");         // or a PIN
  const [askPin, setAskPin] = useState(false);
  const [mode, setMode] = useState(null);     // null | "take" | "keep"
  const [take, setTake] = useState(null);     // {can, lines:[...], line, qty, unit, other}
  const [keepSel, setKeepSel] = useState({});
  const [wrong, setWrong] = useState(null);   // {message, place}
  const [busy, setBusy] = useState(false);
  const on = !!stock?.flow_v2;

  const load = useCallback(async () => {
    try { const r = await api.get(`/orders/${orderId}/stock-recipe`); setData(r.data); }
    catch { setData(null); }
    finally { setLoading(false); }
  }, [orderId]);
  useEffect(() => { if (on) load(); else setLoading(false); }, [on, load]);
  useEffect(() => {           // who is on the timer can change: refresh every 30 s
    if (!on) return;
    const t = setInterval(() => { if (!mode) load(); }, 30000);
    return () => clearInterval(t);
  }, [on, mode, load]);

  const people = useMemo(() => data?.people || [], [data]);
  useEffect(() => {
    if (people.length === 1 && !who) setWho(people[0].name);
    if (who && !people.some((p) => p.name === who) && who !== data?.me) setWho("");
  }, [people, who, data?.me]);

  const whoBody = () => (pin ? { pin, device: deviceId() } : { worker: who || undefined });
  const whoName = pin ? "PIN entered" : who;
  const needWho = () => {
    if (pin || who) return false;
    setAskPin(true);
    toast.error("Who is doing it? Start the timer on this order, or enter your PIN.");
    return true;
  };
  const handleWhoError = (e) => {
    if (e?.response?.status === 428) { setAskPin(true); toast.error(err(e, "Enter your PIN")); return true; }
    if (e?.response?.status === 403 && pin) { setPin(""); setAskPin(true); toast.error(err(e, "Wrong PIN")); return true; }
    return false;
  };

  // what each line still needs, by component
  const lines = useMemo(() => data?.lines || [], [data]);
  const takenFor = (line, comp) => (line.taken || []).filter((r) =>
    (comp.key && r.comp_key === comp.key) || (!r.comp_key && r.item_name === comp.item_name));
  const remaining = (line, comp) => {
    if (comp.qty == null) return null;
    const done = takenFor(line, comp).reduce((s, r) => s + toBase(Number(r.taken_qty) || 0, r.taken_unit), 0);
    const left = toBase(comp.qty, comp.unit) - done;
    if (left <= 0.0005) return 0;
    return comp.unit === "g" || comp.unit === "mL" ? Math.round(left * 1000 * 100) / 100 : Math.round(left * 10000) / 10000;
  };

  // ── scanning ──
  const onScan = async (text) => {
    const s = parseStockScan(text);
    if (!s) return;
    if (mode === "take") {
      if (s.kind === "place") { toast.error("That is a rack sticker. Scan the can's sticker."); return; }
      try {
        const r = await api.get(`/stock/scan/${encodeURIComponent(s.key)}`);
        const can = r.data;
        if (!can.available) { toast.error("This can is empty or not in stock."); return; }
        const matches = [];
        lines.forEach((ln) => ln.components.forEach((c) => { if (c.item_name && c.item_name === can.item_name) matches.push({ line: ln, comp: c }); }));
        const pick = matches.length === 1 ? matches[0] : null;
        const fill = (m) => {
          if (!m) return { qty: "", unit: can.base_unit || "kg" };
          const left = remaining(m.line, m.comp);
          return { qty: left == null ? "" : String(left), unit: m.comp.unit || can.base_unit || "kg" };
        };
        setTake({ can, matches, chosen: pick, other: matches.length === 0, ...fill(pick), fill });
      } catch (e) { toast.error(err(e, "Can not found")); }
    } else if (mode === "keep") {
      if (s.kind === "can") { toast.error("That is a can. Now scan the sticker of the row where you keep it."); return; }
      await keepAt(s.key, false);
    }
  };

  const saveTake = async () => {
    if (needWho()) return;
    const t = take;
    const target = t.chosen;
    if (!target && lines.length > 1 && t.lineIndex == null) { toast.error("Which item is this oil for? Tap one."); return; }
    const lineIndex = target ? target.line.index : (t.lineIndex ?? lines[0]?.index);
    if (!(Number(t.qty) > 0)) { toast.error("Enter how much you took."); return; }
    setBusy(true);
    try {
      const r = await api.post(`/orders/${orderId}/stock-take`, {
        line_index: lineIndex, tag: t.can.tag, qty: Number(t.qty), unit: t.unit,
        comp_key: target?.comp?.key || null, confirm_other_oil: !!t.confirmOther, ...whoBody(),
      });
      toast.success(`Taken ${t.qty} ${t.unit} · ${r.data.taken_by}. Left in can: ${r.data.left} ${r.data.base_unit || ""}`);
      setTake(null); setMode(null);
      await load(); onChanged && onChanged();
    } catch (e) {
      if (handleWhoError(e)) return;
      if (e?.response?.status === 409 && e.response.data?.detail?.code === "other_oil") {
        setTake({ ...t, warn: e.response.data.detail.message });
      } else toast.error(err(e, "Could not save"));
    } finally { setBusy(false); }
  };

  const inHand = data?.in_hand || [];
  useEffect(() => { setKeepSel(Object.fromEntries(inHand.map((h) => [h.can_id, true]))); }, [inHand.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosenIds = inHand.filter((h) => keepSel[h.can_id]).map((h) => h.can_id);

  const keepAt = async (place, confirm) => {
    if (!chosenIds.length) { toast.error("Tick the cans you are keeping."); return; }
    if (needWho()) return;
    setBusy(true);
    try {
      const r = await api.post(`/orders/${orderId}/stock-keep`, {
        place, can_ids: chosenIds, confirm_wrong_place: confirm, ...whoBody(),
      });
      toast.success(`Kept ${r.data.kept} can${r.data.kept > 1 ? "s" : ""} at ${short(r.data.place)}`);
      setWrong(null);
      await load();
      if ((data?.in_hand || []).length <= chosenIds.length) setMode(null);
    } catch (e) {
      if (handleWhoError(e)) return;
      const d = e?.response?.data?.detail;
      if (e?.response?.status === 409 && d?.code === "wrong_place") setWrong({ message: d.message, place, tag: d.tag });
      else toast.error(err(e, "Could not keep the can"));
    } finally { setBusy(false); }
  };

  const markEmpty = async (h) => {
    if (!window.confirm(`Is ${h.item_name} (${h.tag}) really empty? The stock app will show it as empty.`)) return;
    if (needWho()) return;
    setBusy(true);
    try { await api.post(`/orders/${orderId}/stock-empty`, { can_id: h.can_id, ...whoBody() }); toast.success("Marked empty"); await load(); }
    catch (e) { if (!handleWhoError(e)) toast.error(err(e, "Could not mark empty")); }
    finally { setBusy(false); }
  };

  const undo = async (row) => {
    if (!window.confirm(`Undo: ${row.taken_qty} ${row.taken_unit} of ${row.item_name} goes back into can ${row.tag}?`)) return;
    try { await api.post(`/orders/${orderId}/formulation/cans/${row.row_id}/undo`); toast.success("Undone"); await load(); onChanged && onChanged(); }
    catch (e) { toast.error(err(e, "Undo failed")); }
  };

  const toggleFlow = async (v) => {
    try { await api.put("/stock/flow", { on: v }); toast.success(v ? "New stock screen is ON" : "New stock screen is OFF (old box is back)"); window.location.reload(); }
    catch (e) { toast.error(err(e, "Could not change")); }
  };

  const anyStock = useMemo(() => lines.some((l) => l.components.some((c) => c.state === "ok" || c.state === "nocan") || (l.taken || []).length), [lines]);

  if (!stock?.enabled || !stock?.can_manage) return null;
  if (!on) {
    return stock.is_admin ? (
      <div className="rounded-md border border-dashed px-3 py-2 text-xs flex items-center gap-2 flex-wrap" data-testid="stock-flow-off">
        <span className="text-muted-foreground">New stock screen (packers scan cans here, by name) is OFF.</span>
        <Button size="sm" variant="outline" className="h-7 text-xs ml-auto" onClick={() => toggleFlow(true)}>Turn ON</Button>
      </div>
    ) : null;
  }
  if (loading) return null;
  if (!data || (!lines.length && !inHand.length)) return null;

  return (
    <Card className="border-cyan-300" data-testid="order-stock-card">
      <CardContent className="pt-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="font-semibold">Oil from stock</div>
          {stock.is_admin && <button type="button" className="ml-auto text-[11px] text-muted-foreground underline" onClick={() => toggleFlow(false)}>Turn this screen off</button>}
        </div>

        {/* who */}
        <div className="rounded-md bg-muted/50 p-2 space-y-1.5" data-testid="stock-who">
          <div className="text-xs text-muted-foreground flex items-center gap-1"><UserRound className="w-3.5 h-3.5" /> Who is taking the oil?</div>
          <div className="flex flex-wrap gap-1.5">
            {people.map((p) => (
              <button type="button" key={p.name} onClick={() => { setWho(p.name); setPin(""); setAskPin(false); }}
                className={`rounded-full border px-3 py-1 text-sm ${who === p.name && !pin ? "bg-cyan-600 text-white border-cyan-600" : ""}`}>{p.name}</button>
            ))}
            {data.me && (
              <button type="button" onClick={() => { setWho(data.me); setPin(""); }}
                className={`rounded-full border px-3 py-1 text-sm ${who === data.me && !pin ? "bg-cyan-600 text-white border-cyan-600" : ""}`}>Me ({data.me})</button>
            )}
            <button type="button" onClick={() => setAskPin(true)} className={`rounded-full border px-3 py-1 text-sm ${pin ? "bg-cyan-600 text-white border-cyan-600" : ""}`}>{pin ? "PIN entered ✓" : "Someone else (PIN)"}</button>
          </div>
          {people.length === 0 && !pin && <div className="text-[11px] text-amber-700">Nobody is on the timer for this order. Start the timer above, or enter your PIN.</div>}
          {askPin && !pin && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = e.target.elements.p.value.trim(); if (/^\d{4,}$/.test(v)) { setPin(v); setWho(""); setAskPin(false); } else toast.error("Enter your 4-digit PIN"); }}>
              <input name="p" type="password" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="Your PIN" className="h-9 w-28 rounded-md border bg-transparent px-2 text-center tracking-widest" data-testid="stock-pin" autoFocus />
              <Button type="submit" size="sm" className="h-9">OK</Button>
              <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setAskPin(false)}>Cancel</Button>
            </form>
          )}
        </div>

        {/* actions */}
        {!mode && (
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-12 bg-cyan-700 hover:bg-cyan-800" disabled={!anyStock} onClick={() => { setTake(null); setMode("take"); }} data-testid="stock-take-btn">
              <ScanLine className="w-5 h-5 mr-1" /> Take out
            </Button>
            <Button className="h-12" variant={inHand.length ? "default" : "outline"} disabled={!inHand.length} onClick={() => { setWrong(null); setMode("keep"); }} data-testid="stock-keep-btn">
              <PackageCheck className="w-5 h-5 mr-1" /> Keep back{inHand.length ? ` (${inHand.length})` : ""}
            </Button>
          </div>
        )}

        {/* take-out flow */}
        {mode === "take" && (
          <div className="rounded-md border border-cyan-300 p-2 space-y-2" data-testid="stock-take-panel">
            <div className="flex items-center"><div className="font-semibold text-sm">Scan the can you are taking oil from</div>
              <button type="button" className="ml-auto p-1" onClick={() => { setMode(null); setTake(null); }}><X className="w-4 h-4" /></button></div>
            {!take ? <StockQrScanner onResult={onScan} /> : (
              <div className="space-y-2">
                <div className="text-sm"><b>{take.can.item_name}</b> · {take.can.supplier_code} · <span className="font-mono">{take.can.tag}</span>
                  <div className="text-xs text-muted-foreground">In the books: {take.can.current_qty} {take.can.base_unit} · {short(take.can.location)}</div></div>
                {take.can.open_first && (
                  <div className="rounded bg-amber-50 border border-amber-300 p-2 text-xs text-amber-900">
                    Use the open can first: <b className="font-mono">{take.can.open_first.tag}</b> ({take.can.open_first.qty} {take.can.open_first.base_unit}) at {short(take.can.open_first.location)}. Or continue with this full can.
                  </div>
                )}
                {(take.matches.length > 1 || take.other) && lines.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-semibold">{take.other ? "This oil is not in the recipe. Which item is it for?" : "Which item is it for?"}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {(take.other ? lines.map((l) => ({ line: l, comp: null })) : take.matches).map((m, i) => {
                        const sel = take.other ? take.lineIndex === m.line.index : take.chosen === m;
                        return (
                          <button type="button" key={i} onClick={() => setTake(take.other ? { ...take, lineIndex: m.line.index } : { ...take, chosen: m, ...take.fill(m) })}
                            className={`rounded-full border px-2.5 py-1 text-xs ${sel ? "bg-cyan-600 text-white border-cyan-600" : ""}`}>
                            {m.line.product_name} {m.line.qty}{m.line.unit}{m.comp ? ` · ${m.comp.qty ?? "?"} ${m.comp.unit || ""}` : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <div><div className="text-[11px] text-muted-foreground">How much did you take?</div>
                    <input value={take.qty} onChange={(e) => setTake({ ...take, qty: e.target.value })} inputMode="decimal"
                      className="h-11 w-28 rounded-md border bg-transparent px-2 text-lg" data-testid="stock-take-qty" /></div>
                  <div className="flex rounded-md border overflow-hidden">
                    {UNITS.map((u) => (
                      <button type="button" key={u} onClick={() => setTake({ ...take, unit: u })}
                        className={`h-11 px-2.5 text-sm ${take.unit === u ? "bg-cyan-600 text-white" : ""}`}>{u}</button>
                    ))}
                  </div>
                </div>
                {take.warn && (
                  <div className="rounded bg-red-50 border border-red-300 p-2 text-xs text-red-800 space-y-1.5">
                    <div>{take.warn}</div>
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setTake({ ...take, warn: null, confirmOther: true })}>Yes, use this can</Button>
                  </div>
                )}
                <div className="flex gap-2">
                  <Button className="h-11 flex-1 bg-emerald-600 hover:bg-emerald-700" disabled={busy || !!take.warn} onClick={saveTake} data-testid="stock-take-save">
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Check className="w-4 h-4 mr-1" />Taken{whoName ? ` · ${whoName}` : ""}</>}
                  </Button>
                  <Button variant="outline" className="h-11" onClick={() => setTake(null)}>Other can</Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* keep-back flow */}
        {mode === "keep" && (
          <div className="rounded-md border border-slate-300 p-2 space-y-2" data-testid="stock-keep-panel">
            <div className="flex items-center"><div className="font-semibold text-sm">Keep the cans back</div>
              <button type="button" className="ml-auto p-1" onClick={() => { setMode(null); setWrong(null); }}><X className="w-4 h-4" /></button></div>
            <div className="space-y-1">
              {inHand.map((h) => (
                <label key={h.can_id} className="flex items-center gap-2 rounded border px-2 py-1.5 text-sm">
                  <input type="checkbox" checked={!!keepSel[h.can_id]} onChange={(e) => setKeepSel({ ...keepSel, [h.can_id]: e.target.checked })} />
                  <span className="flex-1 min-w-0"><b>{h.item_name}</b> <span className="font-mono text-xs">{h.tag}</span>
                    <span className="block text-[11px] text-muted-foreground"><MapPin className="w-3 h-3 inline" /> Its place: {h.home ? short(h.home) : "no place yet (first keep sets it)"}</span></span>
                  <button type="button" className="text-[11px] text-red-600 underline" onClick={(e) => { e.preventDefault(); markEmpty(h); }}>Can is empty</button>
                </label>
              ))}
            </div>
            {wrong ? (
              <div className="rounded bg-amber-50 border border-amber-300 p-2 text-sm text-amber-900 space-y-2">
                <div>{wrong.message}</div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setWrong(null)}>I'll keep it at its place</Button>
                  <Button size="sm" className="bg-amber-600 hover:bg-amber-700" disabled={busy} onClick={() => keepAt(wrong.place, true)}>Keep it here anyway</Button>
                </div>
              </div>
            ) : (
              <>
                <div className="text-xs text-muted-foreground">Scan the sticker of the row where you keep the ticked cans.</div>
                <StockQrScanner keepOpen onResult={onScan} />
              </>
            )}
          </div>
        )}

        {/* recipe */}
        <div className="space-y-2">
          {lines.map((ln) => (
            <div key={ln.index} className="rounded-md border p-2 space-y-1.5" data-testid={`stock-line-${ln.index}`}>
              <div className="text-sm font-semibold">{ln.product_name} <span className="font-normal text-muted-foreground">{ln.qty} {ln.unit}</span></div>
              {ln.components.map((c, i) => {
                const left = remaining(ln, c);
                const done = left === 0;
                return (
                  <div key={i} className="flex items-start gap-2 text-sm">
                    {c.state === "ok" ? (done ? <Check className="w-4 h-4 mt-0.5 text-emerald-600" /> : <ScanLine className="w-4 h-4 mt-0.5 text-cyan-700" />)
                      : c.state === "unknown" ? <HelpCircle className="w-4 h-4 mt-0.5 text-red-500" /> : <PackageX className="w-4 h-4 mt-0.5 text-slate-500" />}
                    <div className="flex-1 min-w-0">
                      {c.item_name ? <b>{c.item_name}</b> : <b>{c.label}</b>}
                      {c.supplier_code ? <span className="text-xs"> · {c.supplier_code}</span> : null}
                      <span> · {c.qty != null ? `${c.qty} ${c.unit || ""}` : "amount?"}</span>
                      {c.state === "ok" && !done && left != null && left !== c.qty && <span className="text-xs text-cyan-800"> · still {left} {c.unit}</span>}
                      {done && <span className="text-xs text-emerald-700"> · done</span>}
                      {c.state === "ok" && c.cans[0] && !done && (
                        <div className="text-[11px] text-muted-foreground"><MapPin className="w-3 h-3 inline" /> {short(c.cans[0].location)} · <span className="font-mono">{c.cans[0].tag}</span>{c.cans[0].opened ? " (open can)" : ""}{c.cans.length > 1 ? ` · +${c.cans.length - 1} more can${c.cans.length > 2 ? "s" : ""}` : ""}</div>
                      )}
                      {c.state === "nocan" && <div className="text-[11px] text-amber-700">No can of this in stock now.</div>}
                      {(c.state === "nostock" || c.state === "unknown") && <div className="text-[11px] text-muted-foreground">Not in the stock app. Take it the usual way.</div>}
                    </div>
                  </div>
                );
              })}
              {(ln.taken || []).length > 0 && (
                <div className="border-t pt-1 space-y-0.5">
                  {ln.taken.map((r) => (
                    <div key={r.row_id} className="text-[11px] text-muted-foreground flex items-center gap-1 flex-wrap">
                      <span><b className="text-foreground">{r.taken_by}</b> took {r.taken_qty} {r.taken_unit} {r.item_name} from <span className="font-mono">{r.tag}</span> · {clock(r.taken_at)}</span>
                      {r.kept_at && <span>· {r.kept_place === "Empty" ? "can empty" : `kept at ${short(r.kept_place)}`} ({r.kept_by})</span>}
                      {stock.can_undo && <button type="button" className="ml-auto text-amber-700 inline-flex items-center gap-0.5" onClick={() => undo(r)}><Undo2 className="w-3 h-3" />Undo</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
