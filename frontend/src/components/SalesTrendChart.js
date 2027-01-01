import { useState, useEffect } from "react";
import api from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { TrendingUp, Star } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
} from "recharts";

const inr = (n) => `₹${Math.round(Number(n || 0)).toLocaleString("en-IN")}`;
const short = (n) => {
  const v = Number(n || 0);
  if (v >= 1e7) return `₹${(v / 1e7).toFixed(1)}Cr`;
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(1)}L`;
  if (v >= 1e3) return `₹${Math.round(v / 1e3)}k`;
  return `₹${Math.round(v)}`;
};

function Tip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border bg-popover text-popover-foreground px-3 py-2 text-xs shadow-md">
      <p className="font-semibold">{p.label}</p>
      <p>{inr(p.sales)}</p>
      <p className="text-muted-foreground">{p.orders} orders</p>
    </div>
  );
}

/**
 * 12-month sales line. An executive sees his own sales (to keep him going);
 * admin sees the company total, and may pick one executive to look at.
 */
export default function SalesTrendChart({ admin = false }) {
  const [userId, setUserId] = useState("");
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get("/reports/sales-trend", { params: admin && userId ? { user_id: userId } : {} })
      .then(r => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [admin, userId]);

  const points = data?.points || [];
  const cur = points[points.length - 1];
  const prev = points[points.length - 2];
  const best = points.reduce((b, p) => (p.sales > (b?.sales || 0) ? p : b), null);
  const avg = points.length ? points.reduce((s, p) => s + p.sales, 0) / points.length : 0;
  const title = !admin ? "My Sales - last 12 months" : userId ? `${data?.name || "Executive"} - last 12 months` : "Total Sales - last 12 months";

  let note = "";
  if (!admin && cur) {
    if (best && best.month === cur.month && cur.sales > 0) note = "This is your best month of the year so far. Keep it going!";
    else if (best && best.sales > 0) note = `Your best month was ${best.label} at ${inr(best.sales)}. You need ${inr(Math.max(0, best.sales - cur.sales))} more this month to beat it.`;
    else note = "Your first orders will start your line here.";
  }

  return (
    <Card className="border shadow-sm" data-testid="sales-trend-card">
      <CardContent className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-indigo-600 dark:text-indigo-400" /> {title}
            </h2>
            <p className="text-xs text-muted-foreground">Product value before GST and shipping, cancelled orders left out</p>
          </div>
          {admin && (
            <select value={userId} onChange={e => setUserId(e.target.value)} data-testid="sales-trend-exec"
              className="h-9 rounded-md border bg-background px-2 text-sm">
              <option value="">All sales (total)</option>
              {(data?.executives || []).map(u => <option key={u.id} value={u.id}>{u.name}{u.role === "field_executive" ? " (field)" : ""}</option>)}
            </select>
          )}
        </div>

        {cur && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
            <div className="rounded-lg border bg-indigo-50 dark:bg-indigo-500/15 dark:border-indigo-500/30 p-2">
              <p className="text-[11px] text-muted-foreground">This month</p>
              <p className="font-bold" data-testid="sales-trend-current">{inr(cur.sales)}</p>
            </div>
            <div className="rounded-lg border bg-slate-50 dark:bg-slate-500/15 dark:border-slate-500/30 p-2">
              <p className="text-[11px] text-muted-foreground">Last month</p>
              <p className="font-bold">{inr(prev?.sales)}</p>
            </div>
            <div className="rounded-lg border bg-amber-50 dark:bg-amber-500/15 dark:border-amber-500/30 p-2">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1"><Star className="w-3 h-3 text-amber-500" /> Best month</p>
              <p className="font-bold">{best && best.sales > 0 ? `${inr(best.sales)}` : "-"}</p>
              {best && best.sales > 0 && <p className="text-[11px] text-muted-foreground">{best.label}</p>}
            </div>
            <div className="rounded-lg border bg-emerald-50 dark:bg-emerald-500/15 dark:border-emerald-500/30 p-2">
              <p className="text-[11px] text-muted-foreground">12-month total</p>
              <p className="font-bold">{inr(data.total)}</p>
              <p className="text-[11px] text-muted-foreground">{data.orders} orders</p>
            </div>
          </div>
        )}

        <div className="h-56 sm:h-64" data-testid="sales-trend-chart">
          {!data ? (
            <p className="text-sm text-muted-foreground text-center pt-20">Loading...</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} stroke="hsl(var(--border))" interval="preserveStartEnd" />
                <YAxis tickFormatter={short} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} stroke="hsl(var(--border))" width={56} />
                <Tooltip content={<Tip />} cursor={{ stroke: "hsl(var(--muted-foreground))", strokeDasharray: "3 3" }} />
                {avg > 0 && <ReferenceLine y={avg} stroke="hsl(var(--muted-foreground))" strokeOpacity={0.6} strokeDasharray="4 4"
                  label={{ value: "average", position: "insideTopRight", fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />}
                <Line type="monotone" dataKey="sales" stroke="#818cf8" strokeWidth={3}
                  dot={{ r: 3, fill: "#818cf8", strokeWidth: 0 }} activeDot={{ r: 6, fill: "#818cf8", stroke: "hsl(var(--card))", strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        {note && <p className="text-sm font-medium text-indigo-700 dark:text-indigo-300" data-testid="sales-trend-note">{note}</p>}
      </CardContent>
    </Card>
  );
}
