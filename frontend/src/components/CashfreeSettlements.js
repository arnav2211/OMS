import { useState, useEffect, useCallback } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { RefreshCw, CheckCircle, Clock, Landmark } from "lucide-react";
import { Link } from "react-router-dom";

const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (s) => {
  if (!s) return "";
  const d = new Date(s);
  return isNaN(d) ? s : d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

export default function CashfreeSettlements() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [show, setShow] = useState("pending");
  const [fix, setFix] = useState({});

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    try {
      const r = await api.get(`/cashfree/settlements${refresh ? "?refresh=true" : ""}`);
      setData(r.data);
      if (refresh) toast.success("Fetched latest settlements from Cashfree");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not load settlements");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(false); }, [load]);

  const received = async (s) => {
    const n = (s.rows || []).filter((r) => r.oms_order_id).length;
    if (!window.confirm(`Confirm ${inr(s.amount_settled)} (UTR ${s.utr}) is in the bank statement?\n\n${n} order(s) will be marked payment received.`)) return;
    setBusy(s.cf_settlement_id);
    try {
      const r = await api.post(`/cashfree/settlements/${s.cf_settlement_id}/received`);
      toast.success(`Marked received${r.data.marked?.length ? ": " + r.data.marked.join(", ") : ""}`);
      load(false);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Failed");
    } finally {
      setBusy("");
    }
  };

  const undo = async (s) => {
    if (!window.confirm(`Undo "Found in bank" for ${inr(s.amount_settled)} (UTR ${s.utr})?

Its orders go back to payment pending.`)) return;
    setBusy(s.cf_settlement_id);
    try {
      const r = await api.post(`/cashfree/settlements/${s.cf_settlement_id}/undo`);
      toast.success(`Undone${r.data.undone?.length ? ": " + r.data.undone.join(", ") + " back to pending" : ""}`);
      load(false);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Failed");
    } finally {
      setBusy("");
    }
  };

  const relink = async (s, idx) => {
    const key = `${s.cf_settlement_id}-${idx}`;
    try {
      await api.put(`/cashfree/settlements/${s.cf_settlement_id}/rows/${idx}`, { order_number: fix[key] || "" });
      toast.success("Order linked");
      setFix((f) => ({ ...f, [key]: undefined }));
      load(false);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Failed");
    }
  };

  if (!data) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
  if (!data.configured) return <div className="p-6 text-sm text-muted-foreground">Cashfree is not connected.</div>;

  const items = (data.items || []).filter((s) => (show === "all" ? true : !s.bank_confirmed));
  const pendingCount = (data.items || []).filter((s) => !s.bank_confirmed).length;

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-sm text-foreground">
        Website payments are collected by Cashfree and paid into the bank in batches, after Cashfree takes its fee.
        For each batch below, find the <b>bank amount</b> (with the UTR) in the bank statement, then click <b>Found in bank</b>.
        All orders in that batch become payment received.
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={show === "pending" ? "default" : "outline"} onClick={() => setShow("pending")}>
          To check ({pendingCount})
        </Button>
        <Button size="sm" variant={show === "all" ? "default" : "outline"} onClick={() => setShow("all")}>All</Button>
        <Button size="sm" variant="outline" onClick={() => load(true)} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-1 ${loading ? "animate-spin" : ""}`} /> Fetch from Cashfree
        </Button>
        {data.awaiting_settlement > 0 && (
          <span className="text-xs text-muted-foreground">{data.awaiting_settlement} paid website order(s) not settled by Cashfree yet</span>
        )}
      </div>

      {items.length === 0 && <div className="p-6 text-sm text-muted-foreground">Nothing to check.</div>}

      {items.map((s) => {
        const pays = (s.rows || []).map((r, i) => ({ ...r, i })).filter((r) => r.type === "PAYMENT");
        const other = (s.rows || []).filter((r) => r.type !== "PAYMENT");
        const otherTotal = other.reduce((a, r) => a + Number(r.net || 0), 0);
        const unmatched = pays.filter((r) => !r.oms_order_id).length;
        return (
          <div key={s.cf_settlement_id} className={`rounded-lg border p-4 bg-card text-card-foreground ${s.bank_confirmed ? "border-green-500/50" : ""}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Landmark className="w-3.5 h-3.5" /> Look for this credit in the bank
                </div>
                <div className="text-2xl font-bold text-foreground">{inr(s.amount_settled)}</div>
                <div className="text-sm text-foreground">UTR <span className="font-mono font-medium select-all">{s.utr || "—"}</span></div>
                <div className="text-xs text-muted-foreground">Credited {day(s.settled_on || s.initiated_on)}</div>
              </div>
              <div className="text-right space-y-2">
                {s.bank_confirmed ? (
                  <>
                  <Badge className="bg-green-600"><CheckCircle className="w-3.5 h-3.5 mr-1" /> Received · {s.confirmed_by}</Badge>
                    <div>
                      <Button size="sm" variant="outline" onClick={() => undo(s)} disabled={busy === s.cf_settlement_id}>Undo</Button>
                    </div>
                  </>
                ) : (
                  <>
                    <Badge variant="outline" className="border-amber-500 text-amber-500"><Clock className="w-3.5 h-3.5 mr-1" /> Check bank</Badge>
                    <div>
                      <Button size="sm" onClick={() => received(s)} disabled={busy === s.cf_settlement_id}>
                        Found in bank: mark {pays.filter((r) => r.oms_order_id).length} order(s) received
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
              <div className="rounded border bg-muted p-2 text-foreground"><div className="text-xs text-muted-foreground">Customers paid</div><b>{inr(s.payment_amount)}</b></div>
              <div className="rounded border bg-muted p-2 text-foreground"><div className="text-xs text-muted-foreground">Cashfree fee + GST</div><b className="text-red-500">− {inr(Number(s.service_charge) + Number(s.service_tax))}</b></div>
              <div className="rounded border bg-muted p-2 text-foreground"><div className="text-xs text-muted-foreground">Shopify-plugin charges</div><b className="text-red-500">− {inr(Math.abs(s.adjustment || otherTotal))}</b></div>
              <div className="rounded border bg-muted p-2 text-foreground"><div className="text-xs text-muted-foreground">Bank credit</div><b className="text-green-500">{inr(s.amount_settled)}</b></div>
            </div>

            <table className="mt-3 w-full text-sm text-foreground">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b">
                  <th className="py-1">Order</th><th>Paid on</th><th>Mode</th>
                  <th className="text-right">Paid</th><th className="text-right">Fee + GST</th><th className="text-right">Comes to bank</th>
                </tr>
              </thead>
              <tbody>
                {pays.map((r) => {
                  const key = `${s.cf_settlement_id}-${r.i}`;
                  return (
                    <tr key={key} className="border-b last:border-0">
                      <td className="py-1.5">
                        {r.oms_order_id && fix[key] === undefined ? (
                          <span className="flex items-center gap-2">
                            <Link className="text-blue-500 underline" to={`/orders/${r.oms_order_id}`}>{r.oms_order_number}</Link>
                            <span className="text-xs text-muted-foreground">{r.customer}</span>
                            {!s.bank_confirmed && <button className="text-xs text-muted-foreground underline" onClick={() => setFix((f) => ({ ...f, [key]: "" }))}>change</button>}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1">
                            {!r.oms_order_id && <Badge variant="destructive" className="text-[10px]">Not matched</Badge>}
                            <Input className="h-7 w-28" placeholder="CS-…" value={fix[key] || ""} onChange={(e) => setFix((f) => ({ ...f, [key]: e.target.value }))} />
                            <Button size="sm" className="h-7" variant="outline" onClick={() => relink(s, r.i)}>Link</Button>
                          </span>
                        )}
                      </td>
                      <td className="text-xs">{day(r.time)}</td>
                      <td className="text-xs">{r.mode}</td>
                      <td className="text-right">{inr(r.amount)}</td>
                      <td className="text-right text-red-500">− {inr(Number(r.fee) + Number(r.tax))}</td>
                      <td className="text-right">{inr(r.net)}</td>
                    </tr>
                  );
                })}
                {other.length > 0 && (
                  <tr className="text-xs text-muted-foreground">
                    <td className="py-1.5" colSpan={5}>Cashfree Shopify-plugin charges + GST ({other.length} entries)</td>
                    <td className="text-right text-red-500">− {inr(Math.abs(otherTotal))}</td>
                  </tr>
                )}
              </tbody>
            </table>
            {unmatched > 0 && <div className="mt-2 text-xs text-red-500">{unmatched} payment(s) not matched to an order. Type the order number and click Link.</div>}
          </div>
        );
      })}
    </div>
  );
}
