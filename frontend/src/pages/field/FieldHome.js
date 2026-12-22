import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "@/lib/api";
import {
  MapPin, Loader2, MapPinned, ClipboardPlus, FileText, UserPlus,
  Phone, CheckCircle2, CalendarClock, Route, IndianRupee, AlertTriangle,
} from "lucide-react";
import { useFieldDuty, nativeApp, FIELD_APK_URL } from "@/pages/field/FieldDuty";
import VisitForm from "@/pages/field/VisitForm";

const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "");
const inr = (n) => `₹${Math.round(n || 0).toLocaleString("en-IN")}`;

function Stat({ icon: Icon, label, value, tone }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <div className={`mb-1 inline-flex rounded-lg p-1.5 ${tone}`}><Icon className="h-4 w-4" /></div>
      <p className="text-xl font-bold leading-tight">{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

export default function FieldHome() {
  const navigate = useNavigate();
  const { me, refresh, gps, lastSent, queued } = useFieldDuty();
  const native = nativeApp();
  const [visitFor, setVisitFor] = useState(null);

  if (!me) return <div className="flex h-60 items-center justify-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  const ok = gps === "on";
  const t = me.today || {};
  const due = me.follow_ups_due || [];


  return (
    <div className="space-y-4" data-testid="field-home">
      {/* Tracking card */}
      <section className={`overflow-hidden rounded-2xl border shadow-sm ${ok ? "border-emerald-200 bg-gradient-to-br from-emerald-50 to-background dark:from-emerald-950/30" : "border-amber-200 bg-amber-50/60"}`} data-testid="tracking-card">
        <div className="space-y-2 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" })}</p>
              <p className="text-lg font-bold">{ok ? "Location sharing is ON" : gps === "waiting" || gps === "idle" ? "Getting your location…" : "Location is blocked"}</p>
            </div>
            <MapPin className={`h-8 w-8 ${ok ? "text-emerald-600" : "text-amber-500"}`} />
          </div>
          <p className="text-xs text-muted-foreground">
            {ok && (lastSent ? `Last update ${fmtTime(lastSent.toISOString())}` : "Sharing")}
            {queued > 0 && ` · ${queued} waiting for signal`}
          </p>
          {(gps === "denied" || gps === "error" || gps === "background") && (
            <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {native ? (
                <span className="flex-1">
                  {gps === "background" ? "Location is set to \"only while using the app\". Set it to \"Allow all the time\"."
                    : gps === "error" ? "GPS is off. Turn on Location in the phone settings." : "Location permission is off for this app."}
                  <button onClick={() => { try { native.fixPermissions(); } catch { /* old app */ } }}
                    className="ml-1 font-semibold underline" data-testid="fix-location">Fix now</button>
                </span>
              ) : (
                <span>Turn on GPS, then allow location for this site in the browser settings (lock icon next to the address).</span>
              )}
            </div>
          )}
          {native ? (
            <p className="text-[11px] text-muted-foreground">Location is shared by the Mangalam Field app, also when the phone is locked. Sign out to stop.</p>
          ) : (
            <p className="text-[11px] text-muted-foreground">Keep this app open in the background. If the phone stays locked for long, updates may pause.{" "}
              <a href={FIELD_APK_URL} className="font-semibold text-emerald-700 underline" data-testid="get-apk">Install the Mangalam Field app</a> so it keeps working with the phone locked.</p>
          )}
        </div>
      </section>

      {/* Today */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Stat icon={MapPinned} label="Visits today" value={t.visits ?? 0} tone="bg-sky-100 text-sky-700" />
        <Stat icon={ClipboardPlus} label={`Orders · ${inr(t.order_value)}`} value={t.orders ?? 0} tone="bg-violet-100 text-violet-700" />
        <Stat icon={FileText} label="PIs today" value={t.pis ?? 0} tone="bg-amber-100 text-amber-700" />
        <Stat icon={Route} label="Km travelled" value={t.km ?? 0} tone="bg-emerald-100 text-emerald-700" />
      </section>

      {/* Quick actions */}
      <section className="grid grid-cols-4 gap-2">
        {[
          { label: "Log visit", icon: MapPinned, onClick: () => setVisitFor({}), id: "qa-visit", tone: "bg-primary text-primary-foreground" },
          { label: "New order", icon: ClipboardPlus, onClick: () => navigate("/create-order"), id: "qa-order" },
          { label: "New PI", icon: FileText, onClick: () => navigate("/proforma"), id: "qa-pi" },
          { label: "Customer", icon: UserPlus, onClick: () => navigate("/customers"), id: "qa-customer" },
        ].map((a) => (
          <button key={a.id} onClick={a.onClick} data-testid={a.id}
            className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 text-[11px] font-medium shadow-sm active:scale-[0.98] ${a.tone || "bg-card"}`}>
            <a.icon className="h-5 w-5" /> {a.label}
          </button>
        ))}
      </section>

      {/* Follow-ups */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="h-4 w-4" /> Follow-ups due</h3>
          {due.length > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">{due.length}</span>}
        </div>
        {due.length === 0 ? (
          <p className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">No follow-ups due. Set one when you log a visit.</p>
        ) : due.map((v) => (
          <div key={v.id} className="flex items-center gap-3 rounded-xl border bg-card p-3" data-testid={`followup-${v.id}`}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{v.customer_name}</p>
              <p className="truncate text-[11px] text-muted-foreground">
                {v.next_follow_up < t.date ? <span className="font-medium text-red-600">Overdue · </span> : "Today · "}
                last: {v.outcome}{v.notes ? ` · ${v.notes}` : ""}
              </p>
            </div>
            {v.contact_phone && <a href={`tel:${v.contact_phone}`} className="rounded-lg border p-2" aria-label="Call"><Phone className="h-4 w-4" /></a>}
            <button className="rounded-lg border p-2" aria-label="Log visit" onClick={() => setVisitFor({ customer_id: v.customer_id, customer_name: v.customer_name, contact_phone: v.contact_phone, purpose: "Follow-up" })}><MapPinned className="h-4 w-4" /></button>
            <button className="rounded-lg border p-2 text-emerald-700" aria-label="Done" onClick={async () => { await api.post(`/field/visits/${v.id}/follow-up-done`); refresh(); }}><CheckCircle2 className="h-4 w-4" /></button>
          </div>
        ))}
      </section>

      <Link to="/visits" className="block text-center text-sm font-medium text-primary">See all visits →</Link>
      <p className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground"><IndianRupee className="h-3 w-3" /> Orders you create go to packing and dispatch as usual.</p>

      <VisitForm open={!!visitFor} initial={visitFor && visitFor.customer_name ? { ...visitFor, id: undefined } : null}
        onClose={() => setVisitFor(null)} onSaved={refresh} />

    </div>
  );
}
