import { useEffect, useState } from "react";
import api from "@/lib/api";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Building2, Plus, Trash2 } from "lucide-react";

// A customer can buy for more than one company (each with its own name and GSTIN).
// Orders and PIs pick which one to bill; "" means the customer itself.

const GST_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[0-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const OWN = "__own__";

/** Customer form: list of other companies { id?, name, gst_no }. */
export function BillingEntitiesEditor({ value, onChange }) {
  const list = value || [];
  const set = (i, k, v) => onChange(list.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="space-y-2 rounded-lg border p-3" data-testid="billing-entities-editor">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-sm flex items-center gap-1"><Building2 className="w-4 h-4" /> Other companies (bill to)</Label>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...list, { name: "", gst_no: "", email: "" }])} data-testid="be-add">
          <Plus className="w-4 h-4 mr-1" /> Company
        </Button>
      </div>
      {!list.length && <p className="text-xs text-muted-foreground">If this customer also orders for another company (different name / GSTIN), add it here. Orders and PIs can then be billed to it.</p>}
      {list.map((r, i) => (
        <div key={r.id || i} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[1.3fr_1fr_1fr_auto] gap-2 items-center">
          <Input placeholder="Company name" value={r.name} onChange={(e) => set(i, "name", e.target.value)} data-testid={`be-name-${i}`} />
          <Input placeholder="GSTIN (optional)" value={r.gst_no || ""} onChange={(e) => set(i, "gst_no", e.target.value.toUpperCase())}
            className={r.gst_no && !GST_RE.test(r.gst_no) ? "border-destructive" : ""} data-testid={`be-gst-${i}`} />
          <Input placeholder="Email (optional)" type="email" value={r.email || ""} onChange={(e) => set(i, "email", e.target.value)} className="col-span-2 sm:col-span-1" data-testid={`be-email-${i}`} />
          <Button type="button" variant="ghost" size="icon" onClick={() => onChange(list.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></Button>
        </div>
      ))}
    </div>
  );
}

export function entitiesInvalid(list) {
  const bad = (list || []).find((r) => r.name?.trim() && r.gst_no && !GST_RE.test(r.gst_no));
  return bad ? `Invalid GSTIN for ${bad.name}` : "";
}

/**
 * Order / PI form: choose which company to bill. Shows the customer's own name first.
 * Also lets the executive add a new company to the customer on the spot.
 * value: billing entity id ("" = the customer itself). Loads the customer's companies itself.
 */
export function BillToSelect({ customerId, version, value, onChange }) {
  const [customer, setCustomer] = useState(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [gst, setGst] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setCustomer(null);
    if (!customerId) return;
    api.get(`/customers/${customerId}`).then((r) => setCustomer(r.data)).catch(() => {});
  }, [customerId, version]);
  if (!customer?.id) return null;
  const list = customer.billing_entities || [];

  const add = async () => {
    if (!name.trim()) return toast.error("Enter the company name");
    if (gst && !GST_RE.test(gst)) return toast.error("Invalid GSTIN");
    setBusy(true);
    try {
      const full = (await api.get(`/customers/${customer.id}`)).data;
      const entities = [...(full.billing_entities || []), { name: name.trim(), gst_no: gst }];
      const res = await api.put(`/customers/${customer.id}`, {
        name: full.name, gst_no: full.gst_no || "", phone_numbers: full.phone_numbers || [], email: full.email || "",
        alias: full.alias || "", billing_entities: entities,
      });
      const updated = res.data?.id ? res.data : (await api.get(`/customers/${customer.id}`)).data;
      setCustomer(updated);
      const added = (updated.billing_entities || []).find((e) => e.name === name.trim() && (e.gst_no || "") === gst);
      if (added) onChange(added.id);
      setAdding(false); setName(""); setGst("");
      toast.success("Company added to this customer");
    } catch (err) { toast.error(err.response?.data?.detail || "Could not add the company"); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-2" data-testid="bill-to">
      <Label className="flex items-center gap-1"><Building2 className="w-4 h-4" /> Bill to company</Label>
      <div className="flex gap-2">
        <Select value={value || OWN} onValueChange={(v) => onChange(v === OWN ? "" : v)}>
          <SelectTrigger className="flex-1" data-testid="bill-to-select"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={OWN}>{customer.name}{customer.gst_no ? ` · ${customer.gst_no}` : ""} (own)</SelectItem>
            {list.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}{e.gst_no ? ` · ${e.gst_no}` : ""}</SelectItem>)}
          </SelectContent>
        </Select>
        {!adding && <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => setAdding(true)} data-testid="bill-to-add"><Plus className="w-4 h-4 mr-1" /> Company</Button>}
      </div>
      {adding && (
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto] gap-2 rounded-lg border p-2">
          <Input placeholder="Company name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <Input placeholder="GSTIN (optional)" value={gst} onChange={(e) => setGst(e.target.value.toUpperCase().trim())} />
          <Button type="button" size="sm" className="h-10" onClick={add} disabled={busy}>{busy ? "Saving..." : "Add"}</Button>
          <Button type="button" variant="ghost" size="sm" className="h-10" onClick={() => setAdding(false)}>Cancel</Button>
        </div>
      )}
      {value && <p className="text-xs text-muted-foreground">The PI and order PDFs will show this company's name and GSTIN instead of {customer.name}'s.</p>}
    </div>
  );
}
