import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "@/lib/api";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  MapPin, Play, Square, ShieldCheck, Loader2, MapPinned, ClipboardPlus, FileText, UserPlus,
  Phone, CheckCircle2, CalendarClock, Route, IndianRupee, AlertTriangle,
} from "lucide-react";
import { useFieldDuty } from "@/pages/field/FieldDuty";
import VisitForm from "@/pages/field/VisitForm";

const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "");
const inr = (n) => `₹${Math.round(n || 0).toLocaleString("en-IN")}`;

function Consent({ onAccept }) {
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-md space-y-4 rounded-2xl border bg-card p-5 shadow-sm" data-testid="field-consent">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-primary/10 p-2.5 text-primary"><ShieldCheck className="h-6 w-6" /></div>
        <h2 className="text-lg font-bold">Location sharing at work</h2>
      </div>
      <ul className="space-y-2.5 text-sm text-muted-foreground">
        <li>• When you tap <b className="text-foreground">Start Day</b>, your phone's location is shared with management until you tap <b className="text-foreground">End Day</b>.</li>
        <li>• It is <b className="text-foreground">not shared</b> when you are off duty.</li>
        <li>• While on duty, the top of the app shows <b className="text-emerald-700">Tracking ON</b>.</li>
        <li>• Each visit you log is tagged with the place where you logged it.</li>
        <li>• Management uses this for route, visit and attendance reports.</li>
      </ul>
      <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
        <Checkbox checked={ok} onCheckedChange={(v) => setOk(!!v)} className="mt-0.5" data-testid="consent-check" />
        <span>I understand and agree to share my location during work hours.</span>
      </label>
      <Button className="h-11 w-full" disabled={!ok || busy} data-testid="consent-accept"
        onClick={async () => { setBusy(true); try { await onAccept(); } catch { toast.error("Could not save, try again"); } setBusy(false); }}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Accept and continue
      </Button>
    </div>
  );
}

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
  const { me, refresh, onDuty, gps, lastSent, queued, startDay, endDay, acceptConsent } = useFieldDuty();
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [visitFor, setVisitFor] = useState(null);

  if (!me) return <div className="flex h-60 items-center justify-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (!me.consent) return <Consent onAccept={acceptConsent} />;

  const t = me.today || {};
  const due = me.follow_ups_due || [];

  const doStart = async () => { setBusy(true); await startDay(); setBusy(false); };
  const doEnd = async () => { setConfirmEnd(false); setBusy(true); await endDay(); setBusy(false); };

  return (
    <div className="space-y-4" data-testid="field-home">
      {/* Duty card */}
      <section className={`overflow-hidden rounded-2xl border shadow-sm ${onDuty ? "border-emerald-200 bg-gradient-to-br from-emerald-50 to-background dark:from-emerald-950/30" : "bg-card"}`}>
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" })}</p>
              <p className="text-lg font-bold">{onDuty ? `On duty since ${fmtTime(me.duty.started_at)}` : "You are off duty"}</p>
            </div>
            <MapPin className={`h-8 w-8 ${onDuty ? "text-emerald-600" : "text-muted-foreground/40"}`} />
          </div>
          {onDuty ? (
            <>
              <p className="text-xs text-muted-foreground">
                {gps === "on" && (lastSent ? `Location shared · last update ${fmtTime(lastSent.toISOString())}` : "Location shared")}
                {gps === "waiting" && "Waiting for GPS…"}
                {queued > 0 && ` · ${queued} waiting for signal`}
              </p>
              {(gps === "denied" || gps === "error") && (
                <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Location is blocked. Turn on GPS, then allow location for this site in the browser settings (lock icon next to the address).</span>
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">Keep this app open in the background during work. If the phone stays locked for long, updates may pause until you open it again.</p>
              <Button variant="destructive" className="h-12 w-full text-base" disabled={busy} onClick={() => setConfirmEnd(true)} data-testid="end-day">
                {busy ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Square className="mr-2 h-5 w-5" />} End Day
              </Button>
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">Tap Start Day when you begin work. Your location is shared only until you end the day.</p>
              <Button className="h-12 w-full bg-emerald-600 text-base hover:bg-emerald-700" disabled={busy} onClick={doStart} data-testid="start-day">
                {busy ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Play className="mr-2 h-5 w-5" />} Start Day
              </Button>
            </>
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

      <AlertDialog open={confirmEnd} onOpenChange={setConfirmEnd}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End your day?</AlertDialogTitle>
            <AlertDialogDescription>Location sharing will stop until you tap Start Day again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={doEnd} data-testid="end-day-confirm">End Day</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
