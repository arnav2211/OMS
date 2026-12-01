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

export default function CashfreeSettlements({ onChanged }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [show, setShow] = useState("pending");
  const [fix, setFix] = useState({});
  const [section, setSection] = useState("online");
  const [codFix, setCodFix] = useState({});

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    try {
      const r = await api.get(`/cashfree/settlements${refresh ? "?refresh=true" : ""}`);
      setData(r.data);
      onChanged && onChanged(r.data.pending || 0);
      if (refresh) toast.success("Fetched latest settlements and COD remittances");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not load settlements");
    } finally {
      setLoading(false);
    }
  }, [onChanged]);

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

  const codAction = async (url, body, msg, id) => {
    setBusy(id);
    try {
      const r = await api.post(url, body || {});
      const list = r.data.marked || r.data.undone || [];
      toast.success(`${msg}${list.length ? ": " + list.join(", ") : ""}`);
      load(false);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Failed");
    } finally {
      setBusy("");
    }
  };

  const codSetOrders = async (r) => {
    try {
      await api.put(`/cod-remittances/${encodeURIComponent(r.key)}/orders`, { order_numbers: codFix[r.key] || "" });
      toast.success("Orders updated");
      setCodFix((f) => ({ ...f, [r.key]: undefined }));
      load(false);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Failed");
    }
  };

  if (!data) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;

  const items = (data.items || []).filter((s) => (show === "all" ? true : !s.bank_confirmed));
  const pendingCount = (data.items || []).filter((s) => !s.bank_confirmed).length;
  const cod = data.cod || { remittances: [], waiting: [], manual: [] };
  const remits = (cod.remittances || []).filter((r) => (show === "all" ? true : !r.bank_confirmed && r.utr));
  const codPending = (cod.remittances || []).filter((r) => !r.bank_confirmed && r.utr).length;

  return (
    <div className="space-y-4">
      <div className="flex gap-2 border-b pb-2">
        <Button size="sm" variant={section === "online" ? "default" : "ghost"} onClick={() => setSection("online")}>
          Online (Cashfree){pendingCount > 0 && <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[11px] text-white">{pendingCount}</span>}
        </Button>
        <Button size="sm" variant={section === "cod" ? "default" : "ghost"} onClick={() => setSection("cod")}>
          COD (couriers){codPending > 0 && <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[11px] text-white">{codPending}</span>}
        </Button>
      </div>
      {section === "online" && (<>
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
      </>)}

      {section === "cod" && (<>
        <div className="rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-sm text-foreground">
          For COD website orders, the courier collects the cash and sends it to the bank in batches (remittances).
          Find the <b>amount</b> with its <b>UTR</b> in the bank statement, then click <b>Found in bank</b>.
          Nothing is marked received automatically: an order counts as received only after someone confirms the money in the bank.
          Shipmozo and Shiprocket payouts appear here as soon as the courier pays. Amazon Shipping sends no payout data, so mark those orders yourself when the money arrives.
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={show === "pending" ? "default" : "outline"} onClick={() => setShow("pending")}>To check ({codPending})</Button>
          <Button size="sm" variant={show === "all" ? "default" : "outline"} onClick={() => setShow("all")}>All</Button>
          <Button size="sm" variant="outline" onClick={() => load(true)} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? "animate-spin" : ""}`} /> Fetch from couriers
          </Button>
        </div>

        {remits.length === 0 && <div className="p-4 text-sm text-muted-foreground">No COD remittance to check.</div>}
        {remits.map((r) => (
          <div key={r.key} className={`rounded-lg border p-4 bg-card text-card-foreground ${r.bank_confirmed ? "border-green-500/50" : ""}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Landmark className="w-3.5 h-3.5" /> {r.courier} COD remittance · look for this credit in the bank
                </div>
                <div className="text-2xl font-bold text-foreground">{inr(r.amount)}</div>
                <div className="text-sm text-foreground">UTR <span className="font-mono font-medium select-all">{r.utr || "not paid yet"}</span></div>
                <div className="text-xs text-muted-foreground">Paid {r.date}{r.charges > 0 ? ` · COD collected ${inr(r.gross)}, courier kept ${inr(r.charges)}` : ""}</div>
              </div>
              <div className="text-right space-y-2">
                {r.bank_confirmed ? (
                  <>
                    <Badge className="bg-green-600"><CheckCircle className="w-3.5 h-3.5 mr-1" /> Received · {r.confirmed_by}</Badge>
                    <div><Button size="sm" variant="outline" disabled={busy === r.key}
                      onClick={() => window.confirm(`Undo "Found in bank" for ${inr(r.amount)}? Its orders go back to payment pending.`) && codAction(`/cod-remittances/${encodeURIComponent(r.key)}/undo`, null, "Undone", r.key)}>Undo</Button></div>
                  </>
                ) : r.utr ? (
                  <>
                    <Badge variant="outline" className="border-amber-500 text-amber-500"><Clock className="w-3.5 h-3.5 mr-1" /> Check bank</Badge>
                    <div><Button size="sm" disabled={busy === r.key || !(r.orders || []).length}
                      onClick={() => window.confirm(`Confirm ${inr(r.amount)} (UTR ${r.utr}) is in the bank statement?\n\n${(r.orders || []).length} order(s) will be marked payment received.`) && codAction(`/cod-remittances/${encodeURIComponent(r.key)}/received`, null, "Marked received", r.key)}>
                      Found in bank: mark {(r.orders || []).length} order(s) received</Button></div>
                  </>
                ) : <Badge variant="outline">Courier has not paid yet</Badge>}
              </div>
            </div>
            <table className="mt-3 w-full text-sm text-foreground">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="py-1">Order</th><th>AWB</th><th className="text-right">COD</th></tr></thead>
              <tbody>
                {(r.orders || []).map((o) => (
                  <tr key={o.id} className="border-b last:border-0">
                    <td className="py-1.5"><Link className="text-blue-500 underline" to={`/orders/${o.id}`}>{o.order_number}</Link> <span className="text-xs text-muted-foreground">{o.customer}</span></td>
                    <td className="font-mono text-xs">{o.awb}</td>
                    <td className="text-right">{inr(o.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!r.bank_confirmed && (
              codFix[r.key] === undefined ? (
                <div className="mt-2 text-xs">
                  {!(r.orders || []).length && <span className="text-red-500 mr-2">Orders not matched ({r.orders_count || "?"} expected).</span>}
                  <button className="text-muted-foreground underline" onClick={() => setCodFix((f) => ({ ...f, [r.key]: (r.orders || []).map((o) => o.order_number).join(", ") }))}>change orders</button>
                </div>
              ) : (
                <div className="mt-2 flex items-center gap-1">
                  <Input className="h-7 w-72" placeholder="CS-2139, CS-2094" value={codFix[r.key]} onChange={(e) => setCodFix((f) => ({ ...f, [r.key]: e.target.value }))} />
                  <Button size="sm" className="h-7" variant="outline" onClick={() => codSetOrders(r)}>Save</Button>
                  <Button size="sm" className="h-7" variant="ghost" onClick={() => setCodFix((f) => ({ ...f, [r.key]: undefined }))}>Cancel</Button>
                </div>
              )
            )}
          </div>
        ))}

        <div className="rounded-lg border p-4 bg-card text-card-foreground">
          <div className="font-medium text-foreground mb-2">COD orders waiting for the courier to pay ({(cod.waiting || []).length})</div>
          {(cod.waiting || []).length === 0 ? <div className="text-sm text-muted-foreground">None.</div> : (
            <table className="w-full text-sm text-foreground">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="py-1">Order</th><th>Courier</th><th>AWB</th><th>Dispatched</th><th className="text-right">COD</th><th></th></tr></thead>
              <tbody>
                {cod.waiting.map((o) => (
                  <tr key={o.id} className="border-b last:border-0">
                    <td className="py-1.5"><Link className="text-blue-500 underline" to={`/orders/${o.id}`}>{o.order_number}</Link> <span className="text-xs text-muted-foreground">{o.customer}</span></td>
                    <td className="text-xs">{o.courier}<div className="text-muted-foreground">{o.service}</div></td>
                    <td className="font-mono text-xs">{o.awb}</td>
                    <td className="text-xs">{day(o.dispatched_at)}</td>
                    <td className="text-right">{inr(o.amount)}</td>
                    <td className="text-right">
                      {!o.manual && <div className="text-[11px] text-amber-500">{o.courier} has not paid this yet</div>}
                      {(
                        <Button size="sm" className="h-7" variant="outline" disabled={busy === o.id}
                          onClick={() => { const utr = window.prompt(`${o.order_number}: ${inr(o.amount)} found in the bank?\nUTR / reference (optional):`); if (utr !== null) codAction(`/orders/${o.id}/cod-received`, { utr }, "Marked received", o.id); }}>Mark received</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {(cod.manual || []).length > 0 && (
          <div className="rounded-lg border p-4 bg-card text-card-foreground">
            <div className="font-medium text-foreground mb-2">Marked received by hand (last 60 days)</div>
            <table className="w-full text-sm text-foreground">
              <tbody>
                {cod.manual.map((o) => (
                  <tr key={o.id} className="border-b last:border-0">
                    <td className="py-1.5"><Link className="text-blue-500 underline" to={`/orders/${o.id}`}>{o.order_number}</Link> <span className="text-xs text-muted-foreground">{o.customer_name}</span></td>
                    <td className="text-xs">{o.cod_received?.utr ? `UTR ${o.cod_received.utr}` : ""}</td>
                    <td className="text-xs text-muted-foreground">{o.cod_received?.by} · {day(o.cod_received?.at)}</td>
                    <td className="text-right">{inr(o.grand_total)}</td>
                    <td className="text-right"><Button size="sm" className="h-7" variant="outline" disabled={busy === o.id}
                      onClick={() => window.confirm(`Undo received for ${o.order_number}?`) && codAction(`/orders/${o.id}/cod-received`, { undo: true }, "Undone", o.id)}>Undo</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </>)}
    </div>
  );
}
