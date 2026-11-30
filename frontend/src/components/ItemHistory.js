import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { History, Search } from "lucide-react";

// Past items of a customer (orders + PIs): old rates, quantities, descriptions and, for those
// allowed, formulations. Used while making / editing orders and PIs and on the order page.

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" }) : "");
const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Loads the customer's item history once per customer. */
export function useItemHistory(customerId, excludeId = "") {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setRows([]);
    if (!customerId) return undefined;
    let live = true;
    setLoading(true);
    api.get(`/customers/${customerId}/item-history`, { params: { exclude: excludeId || "" } })
      .then((r) => { if (live) setRows(r.data?.rows || []); })
      .catch(() => {})
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [customerId, excludeId]);
  return { rows, loading };
}

/** Past lines for one product name: exact name first, else close matches. */
export function matchRows(rows, name) {
  const n = norm(name);
  if (n.length < 3) return [];
  const exact = rows.filter((r) => !r.sample && norm(r.product_name) === n);
  if (exact.length) return exact;
  return rows.filter((r) => {
    if (r.sample) return false;
    const p = norm(r.product_name);
    return p.length >= 3 && (p.includes(n) || n.includes(p));
  });
}

/** Small line under an item name: the last rate this customer got for it. */
export function PastRateHint({ rows, name, onOpen }) {
  const m = useMemo(() => matchRows(rows || [], name), [rows, name]);
  if (!m.length) return null;
  const last = m[0];
  return (
    <button type="button" onClick={() => onOpen(name)} data-testid="past-rate-hint"
      className="mt-1 w-full text-left text-[11px] leading-snug rounded border border-primary/30 bg-primary/5 px-2 py-1 hover:bg-primary/10 transition-colors">
      <History className="w-3 h-3 inline mr-1 -mt-0.5 text-primary" />
      <span className="text-muted-foreground">Last: </span>
      <b>{inr(last.rate)}{last.unit ? `/${last.unit}` : ""}</b>
      <span className="text-muted-foreground"> · {last.qty} {last.unit} · {fmtDate(last.date)} · {last.number}</span>
      {m.length > 1 && <span className="text-primary font-medium"> · {m.length} times - see all</span>}
      {last.description && <span className="block text-muted-foreground truncate">{last.description}</span>}
    </button>
  );
}

/** Searchable list of everything the customer took. */
export function ItemHistoryDialog({ open, onOpenChange, rows, loading, initialQuery = "", customerName = "" }) {
  const [q, setQ] = useState(initialQuery);
  useEffect(() => { if (open) setQ(initialQuery || ""); }, [open, initialQuery]);
  const groups = useMemo(() => {
    const n = norm(q);
    const list = (rows || []).filter((r) => !n || norm(r.product_name).includes(n) || norm(r.description).includes(n) || norm(r.number).includes(n));
    const by = new Map();
    list.forEach((r) => {
      const k = norm(r.product_name) + (r.sample ? "|s" : "");
      if (!by.has(k)) by.set(k, { name: r.product_name, sample: r.sample, rows: [] });
      by.get(k).rows.push(r);
    });
    return [...by.values()];
  }, [rows, q]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><History className="w-5 h-5" /> Past items & rates{customerName ? ` - ${customerName}` : ""}</DialogTitle>
        </DialogHeader>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input className="pl-9" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search item, description or order no. (e.g. lavender)" data-testid="item-history-search" />
        </div>
        <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-h-[200px]">
          {loading && <p className="text-sm text-muted-foreground py-6 text-center">Loading...</p>}
          {!loading && !groups.length && <p className="text-sm text-muted-foreground py-6 text-center">{rows?.length ? "No past item matches." : "This customer has no past orders or PIs yet."}</p>}
          {groups.map((g) => (
            <div key={g.name + g.sample} className="rounded-lg border">
              <div className="px-3 py-2 border-b bg-muted/40 flex items-center justify-between gap-2">
                <span className="font-medium text-sm">{g.name}{g.sample && <Badge variant="outline" className="ml-2 text-[10px]">Free sample</Badge>}</span>
                <span className="text-xs text-muted-foreground">{g.rows.length} time{g.rows.length > 1 ? "s" : ""}</span>
              </div>
              <div className="divide-y">
                {g.rows.map((r, i) => (
                  <div key={i} className="px-3 py-2 text-sm">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="text-xs text-muted-foreground w-[70px]">{fmtDate(r.date)}</span>
                      {r.kind === "order"
                        ? <Link to={`/orders/${r.id}`} target="_blank" className="font-mono text-xs text-primary hover:underline">{r.number}</Link>
                        : <span className="font-mono text-xs">{r.number} <Badge variant="outline" className="text-[10px] ml-1">PI</Badge></span>}
                      <span>{r.qty} {r.unit}</span>
                      {!r.sample && <span className="font-semibold">{inr(r.rate)}{r.unit ? `/${r.unit}` : ""}</span>}
                      {!r.sample && r.gst_rate ? <span className="text-xs text-muted-foreground">GST {r.gst_rate}%</span> : null}
                      {!r.sample && <span className="text-xs text-muted-foreground ml-auto">{inr(r.amount)}</span>}
                    </div>
                    {r.description && <p className="text-xs text-muted-foreground mt-0.5 whitespace-pre-wrap">{r.description}</p>}
                    {r.formulation && <p className="text-xs mt-1 pl-2 border-l-2 border-amber-300 text-amber-700 dark:text-amber-400 whitespace-pre-wrap">{r.formulation}</p>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Self-contained button + dialog (order page). */
export function ItemHistoryButton({ customerId, excludeId, customerName, size = "sm", variant = "outline", label = "Past items & rates" }) {
  const [open, setOpen] = useState(false);
  const { rows, loading } = useItemHistory(open ? customerId : "", excludeId);
  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)} data-testid="item-history-btn">
        <History className="w-4 h-4 mr-1" /> {label}
      </Button>
      <ItemHistoryDialog open={open} onOpenChange={setOpen} rows={rows} loading={loading} customerName={customerName} />
    </>
  );
}
