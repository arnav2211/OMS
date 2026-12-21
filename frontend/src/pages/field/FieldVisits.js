import { useCallback, useEffect, useState } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, MapPin, Plus, Phone, Pencil, CalendarClock, ChevronLeft, ChevronRight } from "lucide-react";
import VisitForm from "@/pages/field/VisitForm";
import { useFieldDuty } from "@/pages/field/FieldDuty";

const OUTCOME_TONE = {
  "Order received": "bg-emerald-100 text-emerald-800",
  "Payment collected": "bg-teal-100 text-teal-800",
  "Interested": "bg-sky-100 text-sky-800",
  "Call back later": "bg-amber-100 text-amber-800",
  "Not interested": "bg-red-100 text-red-700",
};

function ymd(d) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}
function shift(day, n) { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); }

export default function FieldVisits() {
  const today = ymd(new Date());
  const { refresh } = useFieldDuty();
  const [day, setDay] = useState(today);
  const [visits, setVisits] = useState(null);
  const [form, setForm] = useState(null);    // null closed, {} new, visit = edit

  const load = useCallback(async () => {
    setVisits(null);
    try { setVisits((await api.get(`/field/visits?date=${day}`)).data); } catch { setVisits([]); }
  }, [day]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-3" data-testid="field-visits">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold">Visits</h1>
        <Button onClick={() => setForm({})} data-testid="visits-new"><Plus className="mr-1 h-4 w-4" /> Log visit</Button>
      </div>

      <div className="flex items-center gap-2">
        <button className="rounded-lg border p-2" onClick={() => setDay(shift(day, -1))} aria-label="Previous day"><ChevronLeft className="h-4 w-4" /></button>
        <Input type="date" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} className="flex-1" />
        <button className="rounded-lg border p-2 disabled:opacity-40" disabled={day >= today} onClick={() => setDay(shift(day, 1))} aria-label="Next day"><ChevronRight className="h-4 w-4" /></button>
      </div>

      {visits === null ? (
        <div className="flex h-40 items-center justify-center text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>
      ) : visits.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No visits on this day.</p>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs text-muted-foreground">{visits.length} visit{visits.length > 1 ? "s" : ""}</p>
          {visits.map((v) => (
            <article key={v.id} className="space-y-2 rounded-xl border bg-card p-3 shadow-sm" data-testid={`visit-${v.id}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{v.customer_name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {new Date(v.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })} · {v.purpose}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${OUTCOME_TONE[v.outcome] || "bg-muted text-foreground"}`}>{v.outcome}</span>
              </div>
              {v.notes && <p className="whitespace-pre-wrap text-sm">{v.notes}</p>}
              {v.order_value ? <p className="text-xs font-medium">₹{Number(v.order_value).toLocaleString("en-IN")}</p> : null}
              {v.photos?.length > 0 && (
                <div className="flex gap-2 overflow-x-auto">
                  {v.photos.map((u) => (
                    <a key={u} href={`${process.env.REACT_APP_BACKEND_URL}${u}`} target="_blank" rel="noreferrer">
                      <img src={`${process.env.REACT_APP_BACKEND_URL}${u}`} alt="" className="h-16 w-16 rounded-lg border object-cover" loading="lazy" />
                    </a>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                {v.geo ? (
                  <a className="inline-flex items-center gap-1 text-primary" target="_blank" rel="noreferrer"
                    href={`https://www.google.com/maps?q=${v.geo.lat},${v.geo.lng}`}><MapPin className="h-3 w-3" /> Location tagged</a>
                ) : <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> No location</span>}
                {v.next_follow_up && <span className="inline-flex items-center gap-1"><CalendarClock className="h-3 w-3" /> Follow-up {new Date(`${v.next_follow_up}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}{v.follow_up_done ? " ✓" : ""}</span>}
                {v.contact_phone && <a href={`tel:${v.contact_phone}`} className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {v.contact_phone}</a>}
                {v.date === today && (
                  <button onClick={() => setForm(v)} className="ml-auto inline-flex items-center gap-1 font-medium text-foreground"><Pencil className="h-3 w-3" /> Edit</button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <VisitForm open={!!form} initial={form && form.id ? form : null} onClose={() => setForm(null)}
        onSaved={() => { if (day !== today) setDay(today); else load(); refresh(); }} />
    </div>
  );
}
