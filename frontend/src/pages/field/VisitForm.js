import { useEffect, useRef, useState } from "react";
import api from "@/lib/api";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Camera, Loader2, MapPin, X, RefreshCw } from "lucide-react";
import { uploadImage } from "@/lib/uploadImage";
import { getFix } from "@/pages/field/FieldDuty";

const PURPOSES = ["New lead", "Follow-up", "Order collection", "Payment collection", "Sample / demo", "Complaint / service", "Other"];
const OUTCOMES = ["Order received", "Interested", "Call back later", "Payment collected", "Not interested", "Other"];

function ymd(d) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}
function plusDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); }

function Chips({ options, value, onChange, testid }) {
  return (
    <div className="flex flex-wrap gap-2" data-testid={testid}>
      {options.map((o) => (
        <button type="button" key={o} onClick={() => onChange(o)}
          className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${value === o ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted"}`}>
          {o}
        </button>
      ))}
    </div>
  );
}

/** Log (or edit today's) customer visit, tagged with the current GPS location. */
export default function VisitForm({ open, onClose, onSaved, initial }) {
  const editing = !!initial?.id;
  const [customer, setCustomer] = useState(null);      // {id, name} of one of his customers
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [search, setSearch] = useState([]);
  const [purpose, setPurpose] = useState("Follow-up");
  const [outcome, setOutcome] = useState("Interested");
  const [notes, setNotes] = useState("");
  const [follow, setFollow] = useState("");
  const [orderValue, setOrderValue] = useState("");
  const [photos, setPhotos] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [geo, setGeo] = useState(null);
  const [geoState, setGeoState] = useState("idle");    // idle | getting | ok | none
  const [saving, setSaving] = useState(false);
  const fileRef = useRef(null);

  const locate = async () => {
    setGeoState("getting");
    const f = await getFix(20000);
    setGeo(f);
    setGeoState(f ? "ok" : "none");
  };

  useEffect(() => {
    if (!open) return;
    const v = initial || {};
    setCustomer(v.customer_id ? { id: v.customer_id, name: v.customer_name } : null);
    setName(v.customer_id ? "" : v.customer_name || "");
    setPhone(v.contact_phone || "");
    setPurpose(v.purpose || (v.customer_id ? "Follow-up" : "New lead"));
    setOutcome(v.outcome || "Interested");
    setNotes(v.notes || "");
    setFollow(v.next_follow_up || "");
    setOrderValue(v.order_value ?? "");
    setPhotos(v.photos || []);
    setSearch([]);
    if (editing) { setGeo(v.geo || null); setGeoState(v.geo ? "ok" : "none"); } else locate();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || customer || name.trim().length < 2) { setSearch([]); return undefined; }
    const t = setTimeout(async () => {
      try { setSearch((await api.get(`/field/customers?search=${encodeURIComponent(name.trim())}`)).data); } catch { /* ignore */ }
    }, 250);
    return () => clearTimeout(t);
  }, [name, customer, open]);

  const addPhotos = async (files) => {
    const list = Array.from(files || []).slice(0, 6 - photos.length);
    if (!list.length) return;
    setUploading(true);
    try {
      for (const f of list) {
        const url = await uploadImage(f);
        setPhotos((p) => [...p, url]);
      }
    } catch {
      toast.error("Photo upload failed. Check the signal and try again.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async () => {
    if (!customer && !name.trim()) return toast.error("Enter the customer / shop name");
    setSaving(true);
    try {
      const body = {
        customer_id: customer?.id || null, customer_name: customer ? customer.name : name.trim(),
        contact_phone: phone.trim(), purpose, outcome, notes, next_follow_up: follow || null,
        photos, order_value: orderValue === "" ? null : Number(orderValue), geo,
      };
      const r = editing ? await api.put(`/field/visits/${initial.id}`, body) : await api.post("/field/visits", body);
      toast.success(editing ? "Visit updated" : "Visit logged");
      onSaved?.(r.data);
      onClose();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not save the visit");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto p-4 sm:p-6" data-testid="visit-form">
        <DialogHeader><DialogTitle>{editing ? "Edit visit" : "Log a visit"}</DialogTitle></DialogHeader>

        <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${geoState === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : geoState === "none" ? "border-amber-200 bg-amber-50 text-amber-800" : "text-muted-foreground"}`} data-testid="visit-geo">
          {geoState === "getting" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
          <span className="flex-1">
            {geoState === "getting" && "Getting your location…"}
            {geoState === "ok" && `Location tagged${geo?.accuracy ? ` (±${Math.round(geo.accuracy)} m)` : ""}`}
            {geoState === "none" && "No location. Turn on GPS and tap retry."}
            {geoState === "idle" && "Location"}
          </span>
          {!editing && geoState !== "getting" && (
            <button type="button" onClick={locate} className="inline-flex items-center gap-1 font-medium"><RefreshCw className="h-3.5 w-3.5" /> Retry</button>
          )}
        </div>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Customer / shop</label>
            {customer ? (
              <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2">
                <span className="text-sm font-medium">{customer.name}</span>
                <button type="button" onClick={() => setCustomer(null)} className="text-muted-foreground"><X className="h-4 w-4" /></button>
              </div>
            ) : (
              <div className="relative">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Type a name (pick yours or enter a new one)" data-testid="visit-customer" />
                {search.length > 0 && (
                  <div className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border bg-popover shadow-lg">
                    {search.map((c) => (
                      <button type="button" key={c.id} onClick={() => { setCustomer({ id: c.id, name: c.name }); setPhone((c.phone_numbers || [])[0] || ""); setSearch([]); }}
                        className="block w-full px-3 py-2 text-left text-sm hover:bg-muted">
                        <span className="font-medium">{c.name}</span>
                        <span className="ml-2 text-xs text-muted-foreground">{(c.phone_numbers || [])[0]}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Contact phone (optional)" data-testid="visit-phone" />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">Purpose</label>
            <Chips options={PURPOSES} value={purpose} onChange={setPurpose} testid="visit-purpose" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Outcome</label>
            <Chips options={OUTCOMES} value={outcome} onChange={setOutcome} testid="visit-outcome" />
          </div>
          {(outcome === "Order received" || outcome === "Payment collected") && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium">{outcome === "Order received" ? "Order value (₹)" : "Amount collected (₹)"}</label>
              <Input value={orderValue} onChange={(e) => setOrderValue(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0" />
            </div>
          )}
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Notes</label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="What was discussed, products, requirements…" data-testid="visit-notes" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Next follow-up</label>
            <div className="flex flex-wrap items-center gap-2">
              {[["Tomorrow", 1], ["3 days", 3], ["1 week", 7], ["2 weeks", 14]].map(([l, n]) => (
                <button type="button" key={l} onClick={() => setFollow(plusDays(n))}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium ${follow === plusDays(n) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{l}</button>
              ))}
              <Input type="date" value={follow} onChange={(e) => setFollow(e.target.value)} className="h-8 w-auto text-xs" data-testid="visit-followup" />
              {follow && <button type="button" onClick={() => setFollow("")} className="text-xs text-muted-foreground underline">None</button>}
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Photos</label>
            <div className="flex flex-wrap gap-2">
              {photos.map((u) => (
                <div key={u} className="relative h-20 w-20 overflow-hidden rounded-lg border">
                  <img src={`${process.env.REACT_APP_BACKEND_URL}${u}`} alt="" className="h-full w-full object-cover" />
                  <button type="button" onClick={() => setPhotos((p) => p.filter((x) => x !== u))} className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white"><X className="h-3 w-3" /></button>
                </div>
              ))}
              {photos.length < 6 && (
                <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
                  className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-xs text-muted-foreground hover:bg-muted" data-testid="visit-photo-btn">
                  {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
                  {uploading ? "Uploading" : "Add photo"}
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => addPhotos(e.target.files)} />
            </div>
          </div>
        </div>

        <div className="sticky bottom-0 -mx-4 -mb-4 flex gap-2 border-t bg-background p-4 sm:-mx-6 sm:-mb-6 sm:px-6">
          <Button variant="outline" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button className="flex-1" onClick={save} disabled={saving || uploading} data-testid="visit-save">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{editing ? "Save" : "Log visit"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
