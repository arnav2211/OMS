import React, { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Download, Eye, FileText, FlaskConical, Lock, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { crm as api, errMsg } from "@/lib/crmDocs";
import { openDoc, KIND_ORDER, KIND_COLORS, thisMonth, monthLabel } from "@/lib/crmDocs";
import CoaMaker from "@/components/CoaMaker";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/* Product Documents: one page per oil with its COAs, GCMS, TDS, MSDS ...
   Everyone can search, view and download; the admin and the media team can add,
   edit and delete. Documents marked "Only system admin" are hidden from others.
   Styled with the OMS components and theme (light and dark). */

const iconBtn = "p-1.5 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors";

export default function ProductDocuments() {
  const [meta, setMeta] = useState({ kinds: {}, can_edit: false, is_admin: false });
  const [q, setQ] = useState("");
  const [products, setProducts] = useState([]);
  const [allProducts, setAllProducts] = useState([]);
  const [sel, setSel] = useState(null);
  const [detail, setDetail] = useState(null);
  const [maker, setMaker] = useState(null);       // {existing?, duplicateOf?}
  const [upload, setUpload] = useState(false);
  const [newOil, setNewOil] = useState(false);
  const [coaMonth, setCoaMonth] = useState("");   // empty = today's dates; 'YYYY-MM' = COA for an old order

  const loadProducts = useCallback(async (query) => {
    try {
      const { data } = await api.get("/docs/products", { params: { q: query || "" } });
      setProducts(data.products || []);
      if (!query) setAllProducts(data.products || []);
    } catch (e) { toast.error(errMsg(e, "Could not load documents")); }
  }, []);

  const loadDetail = useCallback(async (pid) => {
    if (!pid) { setDetail(null); return; }
    try {
      const { data } = await api.get(`/docs/products/${pid}`);
      setDetail(data);
    } catch (e) { toast.error(errMsg(e, "Could not load")); }
  }, []);

  useEffect(() => {
    api.get("/docs/meta").then(({ data }) => setMeta(data)).catch(() => {});
    loadProducts("");
  }, [loadProducts]);
  useEffect(() => { const t = setTimeout(() => loadProducts(q), 250); return () => clearTimeout(t); }, [q, loadProducts]);
  useEffect(() => { loadDetail(sel); }, [sel, loadDetail]);

  const refresh = (pid) => { loadProducts(q); loadProducts(""); if (pid) { setSel(pid); loadDetail(pid); } };

  const del = async (d) => {
    if (!window.confirm(`Delete "${d.title}"?`)) return;
    try { await api.delete(`/docs/documents/${d.id}`); toast.success("Deleted"); refresh(sel); }
    catch (e) { toast.error(errMsg(e, "Delete failed")); }
  };

  const docs = detail?.documents || [];
  const grouped = KIND_ORDER.map((k) => [k, docs.filter((d) => (d.kind || "other") === k)]).filter(([, l]) => l.length);

  return (
    <div className="space-y-4" data-testid="documents-page">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2"><FileText className="w-6 h-6" /> Product Documents</h1>
        {meta.can_edit && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setNewOil(true)}><Plus className="w-4 h-4 mr-1" /> Add oil</Button>
            <Button size="sm" onClick={() => setMaker({})} data-testid="new-coa"><FlaskConical className="w-4 h-4 mr-1" /> COA maker</Button>
          </div>
        )}
      </div>

      <div className="h-[calc(100vh-9rem)] flex flex-col md:flex-row min-h-0 border rounded-lg overflow-hidden bg-card text-card-foreground shadow-sm">
        {/* Oils */}
        <div className={`md:w-80 md:border-r flex flex-col min-h-0 ${sel ? "hidden md:flex" : "flex"} flex-1 md:flex-none`}>
          <div className="p-3 border-b">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search oil (e.g. lemongrass)" data-testid="docs-search" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {products.map((p) => (
              <button key={p.id} onClick={() => setSel(p.id)}
                className={`w-full text-left px-3 py-2.5 border-b border-l-2 transition-colors hover:bg-accent ${sel === p.id ? "bg-primary/10 border-l-primary" : "border-l-transparent"}`}>
                <div className="font-medium text-sm">{p.name}</div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {KIND_ORDER.filter((k) => p.counts?.[k]).map((k) => (
                    <span key={k} className={`text-[10px] px-1.5 py-0.5 rounded font-semibold uppercase ${KIND_COLORS[k]}`}>
                      {meta.kinds[k] || k}{p.counts[k] > 1 ? ` ×${p.counts[k]}` : ""}
                    </span>
                  ))}
                  {!p.total && <span className="text-xs text-muted-foreground">No documents yet</span>}
                </div>
              </button>
            ))}
            {!products.length && <div className="p-6 text-center text-sm text-muted-foreground">{q ? "No oil matches" : "No oils yet"}</div>}
          </div>
        </div>

        {/* Documents of one oil */}
        <div className={`flex-1 min-w-0 overflow-y-auto ${sel ? "block" : "hidden md:block"}`}>
          {!detail ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground p-6">
              <FileText className="w-10 h-10 opacity-30" />
              Search and pick an oil to see its documents.
            </div>
          ) : (
            <div className="p-4 md:p-6 max-w-4xl">
              <Button variant="ghost" size="sm" onClick={() => setSel(null)} className="md:hidden mb-2 -ml-2">← All oils</Button>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-xl font-semibold">{detail.product.name}</h2>
                  {detail.product.aliases?.length > 0 && <div className="text-xs text-muted-foreground">Also: {detail.product.aliases.join(", ")}</div>}
                </div>
                {meta.can_edit && (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setUpload(true)}><Upload className="w-4 h-4 mr-1" /> Upload (GCMS, TDS…)</Button>
                    <Button size="sm" onClick={() => setMaker({})}><FlaskConical className="w-4 h-4 mr-1" /> New COA</Button>
                  </div>
                )}
              </div>
              {docs.some((d) => d.source === "coa") && (
                <div className={`mb-4 border rounded-lg px-3 py-2 flex flex-wrap items-center gap-2 text-xs ${coaMonth ? "border-amber-500 bg-amber-50 dark:bg-amber-900/20" : "bg-muted/40"}`} data-testid="coa-month-bar">
                  <span className="font-bold uppercase tracking-widest text-[10px] text-muted-foreground">COA date</span>
                  <input type="month" value={coaMonth} max={thisMonth()} onChange={(e) => setCoaMonth(e.target.value)}
                    className="border rounded-md bg-background px-2 py-1 text-sm outline-none focus:border-primary" data-testid="coa-month" />
                  {coaMonth
                    ? <><span className="text-amber-700 dark:text-amber-300 font-bold">View / Download now give COAs dated {monthLabel(coaMonth)} (with that month's batch no.)</span>
                        <button onClick={() => setCoaMonth("")} className="underline text-muted-foreground">back to current</button></>
                    : <span className="text-muted-foreground">Current month. Pick an old month to give a COA for a customer's old order.</span>}
                </div>
              )}
              {!grouped.length && <div className="text-sm text-muted-foreground border border-dashed rounded-lg p-6 text-center">No documents for this oil yet.</div>}
              {grouped.map(([k, list]) => (
                <div key={k} className="mb-5">
                  <div className="text-xs uppercase tracking-wide text-muted-foreground font-semibold mb-1.5">{meta.kinds[k] || k}</div>
                  <div className="border rounded-lg divide-y overflow-hidden">
                    {list.map((d) => (
                      <div key={d.id} className="px-3 py-2.5 flex flex-wrap items-center gap-2 hover:bg-accent/50 transition-colors">
                        <FileText size={20} className="text-primary shrink-0" />
                        <div className="flex-1 min-w-[180px]">
                          <div className="font-medium text-sm flex items-center gap-1.5">
                            {d.title}
                            {d.visibility === "admin" && <span className="text-[10px] rounded bg-foreground text-background px-1.5 py-0.5 flex items-center gap-0.5"><Lock size={9} /> Admin only</span>}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {d.source === "coa"
                              ? `Made in CRM · ${d.coa?.date_mode === "locked" ? "dates locked" : "dates change monthly"}${d.current_dates?.[0] ? ` · now: ${d.current_dates[0]}${d.current_dates[1] ? ` – ${d.current_dates[1]}` : ""}` : ""}${d.coa?.letterhead === false ? " · no letterhead" : ""}`
                              : `Uploaded file · ${d.filename || ""}`}
                            {d.created_by_name ? ` · by ${d.created_by_name}` : ""}
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <button onClick={() => openDoc(d.id, { month: d.source === "coa" ? coaMonth : "" }).catch((e) => toast.error(errMsg(e, "Could not open")))} className={iconBtn} title="View"><Eye size={16} /></button>
                          <button onClick={() => openDoc(d.id, { download: true, name: `${d.title}.pdf`, month: d.source === "coa" ? coaMonth : "" }).catch((e) => toast.error(errMsg(e, "Could not download")))} className={iconBtn} title="Download"><Download size={16} /></button>
                          {meta.can_edit && d.source === "coa" && (
                            <>
                              <button onClick={() => setMaker({ existing: d })} className={iconBtn} title="Edit"><Pencil size={16} /></button>
                              <button onClick={() => setMaker({ duplicateOf: d })} className={iconBtn} title="Make a copy (e.g. another grade)"><Copy size={16} /></button>
                            </>
                          )}
                          {meta.can_edit && <button onClick={() => del(d)} className={`${iconBtn} hover:text-destructive`} title="Delete"><Trash2 size={16} /></button>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {maker && (
        <CoaMaker products={allProducts} productId={sel} existing={maker.existing} duplicateOf={maker.duplicateOf}
          isAdmin={meta.is_admin} onClose={() => setMaker(null)} onSaved={(pid) => { setMaker(null); refresh(pid); }} />
      )}
      {upload && detail && (
        <UploadModal product={detail.product} kinds={meta.kinds} isAdmin={meta.is_admin}
          onClose={() => setUpload(false)} onDone={() => { setUpload(false); refresh(sel); }} />
      )}
      {newOil && <NewOilModal onClose={() => setNewOil(false)} onDone={(p) => { setNewOil(false); refresh(p.id); }} />}
    </div>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <div className="space-y-3">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

function NewOilModal({ onClose, onDone }) {
  const [name, setName] = useState("");
  const [aliases, setAliases] = useState("");
  const save = async () => {
    try {
      const { data } = await api.post("/docs/products", { name, aliases: aliases.split(",").map((a) => a.trim()).filter(Boolean) });
      toast.success("Oil added"); onDone(data);
    } catch (e) { toast.error(errMsg(e, "Could not add")); }
  };
  return (
    <Modal title="Add oil" onClose={onClose}>
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Lemongrass Oil" autoFocus />
      <Input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="Other names, comma separated (e.g. lemon grass, Cymbopogon)" />
      <Button onClick={save} disabled={!name.trim()} className="w-full">Add</Button>
    </Modal>
  );
}

function UploadModal({ product, kinds, isAdmin, onClose, onDone }) {
  const [kind, setKind] = useState("gcms");
  const [title, setTitle] = useState("");
  const [visibility, setVisibility] = useState("team");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const save = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("product_id", product.id); fd.append("kind", kind); fd.append("title", title);
      fd.append("visibility", visibility); fd.append("file", file);
      await api.post("/docs/upload", fd);
      toast.success("Uploaded"); onDone();
    } catch (e) { toast.error(errMsg(e, "Upload failed")); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={`Upload for ${product.name}`} onClose={onClose}>
      <Select value={kind} onValueChange={setKind}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>{Object.entries(kinds).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
      </Select>
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`Name (default: ${product.name} - ${kinds[kind] || ""})`} />
      <Select value={visibility} onValueChange={setVisibility}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="team">Everyone (executives can send it)</SelectItem>
          <SelectItem value="admin">{`Only system admin${isAdmin ? "" : " (you won't see it after saving)"}`}</SelectItem>
        </SelectContent>
      </Select>
      <Input ref={ref} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} />
      <Button onClick={save} disabled={!file || busy} className="w-full">{busy ? "Uploading…" : "Upload"}</Button>
    </Modal>
  );
}
