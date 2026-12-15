import { useState, useEffect, useCallback } from "react";
import api from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { Upload, Trash2, FileText, CheckCircle, Clock, RefreshCw, AlertTriangle, BanknoteIcon, Eye, X, Download } from "lucide-react";
import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import TallyFetchDialog from "@/components/TallyFetchDialog";
import CashfreeSettlements from "@/components/CashfreeSettlements";

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "week", label: "This Week" },
  { value: "month", label: "This Month" },
  { value: "all", label: "All Time" },
  { value: "custom", label: "Custom Range" },
];

const CHECK_BADGE = {
  pending: { label: "Pending", cls: "bg-yellow-100 text-yellow-800" },
  received: { label: "Received", cls: "bg-green-100 text-green-800" },
  pending_recheck: { label: "Re-check", cls: "bg-red-100 text-red-800" },
};

function MetricCard({ icon: Icon, label, value, sub, iconCls }) {
  return (
    <Card>
      <CardContent className="pt-5">
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-lg ${iconCls}`}><Icon className="w-5 h-5" /></div>
          <div>
            <p className="text-2xl font-bold">{value ?? "—"}</p>
            <p className="text-sm text-muted-foreground">{label}</p>
            {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function AccountsDashboard() {
  const { user } = useAuth();
  const [tab, setTab] = useState("invoices");
  const [settlePending, setSettlePending] = useState(0);
  useEffect(() => {
    const get = () => api.get("/settlements/pending-count").then((r) => setSettlePending(r.data.count || 0)).catch(() => {});
    get();
    const t = setInterval(get, 300000);
    return () => clearInterval(t);
  }, []);
  const [period, setPeriod] = useState("today");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [stats, setStats] = useState(null);

  // Invoice tab state
  const [gstOrders, setGstOrders] = useState([]);
  const [invoiceLoading, setInvoiceLoading] = useState(true);
  const [uploading, setUploading] = useState({});
  const [invoiceFilter, setInvoiceFilter] = useState("all");
  const [invoicePage, setInvoicePage] = useState(1);
  const [invoiceTotal, setInvoiceTotal] = useState(0);
  const [invoiceTotalPages, setInvoiceTotalPages] = useState(1);

  // Invoice upload modal state
  const [uploadModal, setUploadModal] = useState({ open: false, orderId: null, orderNumber: "" });
  const [taxInvoiceFile, setTaxInvoiceFile] = useState(null);
  const [ewayBillFile, setEwayBillFile] = useState(null);

  // Payment check tab state
  const [allOrders, setAllOrders] = useState([]);
  const [paymentLoading, setPaymentLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [payStatusFilter, setPayStatusFilter] = useState("all");
  const [checkStatusFilter, setCheckStatusFilter] = useState("all");
  const [payPeriod, setPayPeriod] = useState("all");
  const [payDateFrom, setPayDateFrom] = useState("");
  const [payDateTo, setPayDateTo] = useState("");
  const [updating, setUpdating] = useState({});
  const [previewScreenshots, setPreviewScreenshots] = useState(null);
  const [payPage, setPayPage] = useState(1);
  const [payTotal, setPayTotal] = useState(0);
  const [payTotalPages, setPayTotalPages] = useState(1);

  useEffect(() => { loadStats(); }, [period, dateFrom, dateTo]);
  // Filters run on the server, so the page count follows the filter (was: 50 rows fetched, then
  // filtered in the browser - "1 of 24" whatever was picked).
  const [searchDebounced, setSearchDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setSearchDebounced(searchTerm.trim()), 400); return () => clearTimeout(t); }, [searchTerm]);
  const payFilterKey = [searchDebounced, payStatusFilter, checkStatusFilter, payPeriod,
                        payPeriod === "custom" ? payDateFrom : "", payPeriod === "custom" ? payDateTo : ""].join("|");
  useEffect(() => { setInvoicePage(1); }, [invoiceFilter]);
  useEffect(() => { setPayPage(1); }, [payFilterKey]);
  useEffect(() => { if (tab === "invoices") loadGstOrders(); }, [tab, invoicePage, invoiceFilter]);
  useEffect(() => { if (tab === "payment") loadAllOrders(); }, [tab, payPage, payFilterKey]);

  const loadStats = async () => {
    try {
      const params = new URLSearchParams({ period });
      if (dateFrom) params.set("date_from", dateFrom);
      if (dateTo) params.set("date_to", dateTo);
      const res = await api.get(`/reports/accounts-dashboard?${params}`);
      setStats(res.data);
    } catch { }
  };

  const loadGstOrders = async () => {
    setInvoiceLoading(true);
    try {
      const params = new URLSearchParams({ view_all: "true", gst_only: "true", page: String(invoicePage), page_size: "50" });
      if (invoiceFilter !== "all") params.set("invoice_status", invoiceFilter);
      const res = await api.get(`/orders?${params}`);
      setGstOrders(res.data.orders || []);
      setInvoiceTotal(res.data.total || 0);
      setInvoiceTotalPages(res.data.total_pages || 1);
    } catch { } finally { setInvoiceLoading(false); }
  };

  const loadAllOrders = async () => {
    setPaymentLoading(true);
    try {
      const params = new URLSearchParams({ view_all: "true", page: String(payPage), page_size: "50" });
      // unpaid orders have nothing to check, so "All Payments" means full + partial
      // the order's own Payment field (as the list showed it before 10 Dec), not amount_paid
      params.set("payment_status", payStatusFilter !== "all" ? `field_${payStatusFilter}` : "any_paid");
      if (checkStatusFilter !== "all") params.set("check_status", checkStatusFilter);
      if (searchDebounced) params.set("search", searchDebounced);
      // Periods are worked out in the browser's own day (as before 10 Dec) and sent as exact times,
      // so orders made after midnight IST are not dropped and "This Week" starts on Sunday again.
      const now = new Date();
      let from = null, to = null;
      if (payPeriod === "today") from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      else if (payPeriod === "week") { from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay()); }
      else if (payPeriod === "month") from = new Date(now.getFullYear(), now.getMonth(), 1);
      else if (payPeriod === "custom") {
        if (payDateFrom) { const [y, m, d] = payDateFrom.split("-").map(Number); from = new Date(y, m - 1, d); }
        if (payDateTo) { const [y, m, d] = payDateTo.split("-").map(Number); to = new Date(y, m - 1, d, 23, 59, 59, 999); }
      }
      if (from) params.set("date_from", from.toISOString());
      if (to) params.set("date_to", to.toISOString());
      const res = await api.get(`/orders?${params}`);
      setAllOrders(res.data.orders || []);
      setPayTotal(res.data.total || 0);
      setPayTotalPages(res.data.total_pages || 1);
    } catch { } finally { setPaymentLoading(false); }
  };

  const openUploadModal = (orderId, orderNumber) => {
    setTaxInvoiceFile(null);
    setEwayBillFile(null);
    setUploadModal({ open: true, orderId, orderNumber });
  };

  const handleInvoiceUpload = async () => {
    const { orderId } = uploadModal;
    if (!taxInvoiceFile) return toast.error("Tax Invoice is mandatory");
    if (taxInvoiceFile.type !== "application/pdf") return toast.error("Tax Invoice must be a PDF");
    if (ewayBillFile && ewayBillFile.type !== "application/pdf") return toast.error("E-Way Bill must be a PDF");
    setUploading(p => ({ ...p, [orderId]: true }));
    try {
      const form = new FormData();
      form.append("tax_invoice", taxInvoiceFile);
      if (ewayBillFile) form.append("eway_bill", ewayBillFile);
      await api.post(`/orders/${orderId}/invoice-upload`, form, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success("Invoice uploaded successfully");
      setUploadModal({ open: false, orderId: null, orderNumber: "" });
      loadGstOrders();
    } catch (err) { toast.error(err.response?.data?.detail || "Upload failed"); }
    finally { setUploading(p => ({ ...p, [orderId]: false })); }
  };

  // Fetch from Tally (Bahi): per order, or every pending GST order whose bill is already in Tally.
  // Only fills orders that have no invoice yet — an uploaded invoice is never replaced.
  const [tallyOrder, setTallyOrder] = useState(null);
  const [tallyBulk, setTallyBulk] = useState(false);
  const refreshSoon = () => [2500, 6000, 15000].forEach((ms) => setTimeout(loadGstOrders, ms));
  const fetchPendingFromTally = async () => {
    setTallyBulk(true);
    try {
      const res = await api.post(`/orders/tally-bills/attach-pending`, {});
      const { queued, no_bill: noBill, failed } = res.data;
      if (queued.length) toast.success(`Attaching ${queued.length} invoice(s) from Tally in the background: ${queued.map((a) => a.order_number).join(", ")}`);
      else toast.message("No pending order has its bill in Tally yet");
      if (failed.length) toast.error(`Skipped: ${failed.map((f) => `${f.order_number} (${f.error})`).join("; ")}`);
      if (noBill.length) toast.message(`${noBill.length} pending order(s) have no Tally bill with their order number as Reference No.`);
      refreshSoon();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Fetch from Tally failed");
    } finally { setTallyBulk(false); loadGstOrders(); }
  };

  const handleInvoiceDelete = async (orderId) => {
    try {
      await api.delete(`/orders/${orderId}/invoice`);
      toast.success("Invoice removed");
      loadGstOrders();
    } catch { toast.error("Failed to remove"); }
  };

  const updatePaymentCheck = async (orderId, status) => {
    setUpdating(p => ({ ...p, [orderId]: true }));
    try {
      const res = await api.put(`/orders/${orderId}/payment-check`, { payment_check_status: status });
      toast.success("Payment status updated");
      // A row that no longer matches the Check filter leaves the list at once (as before 10 Dec).
      const leaves = checkStatusFilter !== "all" && checkStatusFilter !== status;
      setAllOrders(prev => leaves ? prev.filter(o => o.id !== orderId)
        : prev.map(o => o.id === orderId ? { ...o, payment_check_status: status, payment_checked_by: res.data?.payment_checked_by ?? o.payment_checked_by } : o));
      if (leaves) setPayTotal(t => Math.max(0, t - 1));
    } catch { toast.error("Failed to update"); }
    finally { setUpdating(p => ({ ...p, [orderId]: false })); }
  };

  const updateSlipReceived = async (orderId, received) => {
    setUpdating(p => ({ ...p, [`slip-${orderId}`]: true }));
    try {
      await api.put(`/orders/${orderId}/slip-received`, { slip_received: received });
      // Patch both tabs' lists so the tick stays consistent without a refetch.
      const patch = (list) => list.map(o => o.id === orderId
        ? { ...o, slip_received: received, slip_received_by: received ? user?.name : "" }
        : o);
      setAllOrders(patch);
      setGstOrders(patch);
    } catch { toast.error("Failed to update slip status"); }
    finally { setUpdating(p => ({ ...p, [`slip-${orderId}`]: false })); }
  };

  const filteredAllOrders = allOrders;     // filtered on the server

  const backendUrl = process.env.REACT_APP_BACKEND_URL;

  return (
    <div className="space-y-6" data-testid="accounts-dashboard">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Accounts Dashboard</h1>
        <div className="flex items-center gap-2">
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>{PERIODS.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
          </Select>
          {period === "custom" && (
            <>
              <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="w-36" />
              <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="w-36" />
            </>
          )}
        </div>
      </div>

      {/* Metrics */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <MetricCard icon={FileText} label="Invoices Uploaded" value={stats.total_invoices} iconCls="bg-blue-100 text-blue-700" />
          <MetricCard icon={AlertTriangle} label="GST Without Invoice" value={stats.gst_without_invoice} iconCls="bg-orange-100 text-orange-700" />
          <MetricCard icon={CheckCircle} label="Payments Received" value={stats.payments_received} iconCls="bg-green-100 text-green-700" />
          <MetricCard icon={Clock} label="Payments Pending" value={stats.payments_pending} iconCls="bg-yellow-100 text-yellow-700" />
          <MetricCard icon={FileText} label="GST Orders Total" value={stats.gst_total} iconCls="bg-purple-100 text-purple-700" />
          <MetricCard icon={BanknoteIcon} label="Unpaid Orders" value={stats.unpaid_orders} iconCls="bg-red-100 text-red-700" />
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="invoices" data-testid="tab-invoices">Tax Invoices (GST Orders)</TabsTrigger>
          <TabsTrigger value="payment" data-testid="tab-payment">Payment Check (All Orders)</TabsTrigger>
          <TabsTrigger value="cashfree" data-testid="tab-cashfree">
            Website Settlements
            {settlePending > 0 && <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[11px] font-semibold text-white">{settlePending}</span>}
          </TabsTrigger>
        </TabsList>

        {/* ── INVOICES TAB ─────────────────────────────────── */}
        <TabsContent value="invoices">
          <Card>
            <CardHeader className="pb-3 flex flex-row items-center justify-between flex-wrap gap-2">
              <CardTitle className="text-base">GST Orders — Invoice Management</CardTitle>
              <div className="flex items-center gap-2">
                <Select value={invoiceFilter} onValueChange={setInvoiceFilter}>
                  <SelectTrigger className="w-40 h-8 text-xs" data-testid="invoice-filter"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Invoices</SelectItem>
                    <SelectItem value="uploaded">Uploaded</SelectItem>
                    <SelectItem value="pending">Pending Upload</SelectItem>
                  </SelectContent>
                </Select>
                <Button variant="outline" size="sm" onClick={fetchPendingFromTally} disabled={tallyBulk} data-testid="tally-fetch-pending"
                  title="Attach invoices from Tally to every GST order that has none yet (never replaces an uploaded invoice)">
                  <Download className="w-4 h-4 mr-1" />{tallyBulk ? "Fetching from Tally…" : "Fetch pending from Tally"}
                </Button>
                <Button variant="outline" size="sm" onClick={loadGstOrders}><RefreshCw className="w-4 h-4 mr-1" />Refresh</Button>
              </div>
            </CardHeader>
            <CardContent>
              {invoiceLoading ? (
                <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary"></div></div>
              ) : (
                  <Table className="min-w-[600px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="whitespace-nowrap">Order #</TableHead>
                        <TableHead className="whitespace-nowrap">Customer</TableHead>
                        <TableHead className="whitespace-nowrap">Amount</TableHead>
                        <TableHead className="whitespace-nowrap">Status</TableHead>
                        <TableHead className="whitespace-nowrap">Invoice</TableHead>
                        <TableHead className="whitespace-nowrap">Slip Rcvd</TableHead>
                        <TableHead className="whitespace-nowrap">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {gstOrders.length === 0 && (
                        <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No GST orders found</TableCell></TableRow>
                      )}
                      {gstOrders.map(o => (
                        <TableRow key={o.id} data-testid={`invoice-row-${o.id}`}>
                          <TableCell>
                            <Link to={`/orders/${o.id}`} className="font-mono text-sm text-primary hover:underline">{o.order_number}</Link>
                          </TableCell>
                          <TableCell className="text-sm">{o.customer_name}</TableCell>
                          <TableCell className="text-sm font-mono">₹{o.grand_total?.toLocaleString("en-IN")}</TableCell>
                          <TableCell><Badge className="text-xs">{o.status}</Badge></TableCell>
                          <TableCell>
                            {o.tax_invoice_url ? (
                              <a href={`${backendUrl}${o.tax_invoice_url}`} target="_blank" rel="noopener noreferrer"
                                className="text-xs text-primary hover:underline flex items-center gap-1">
                                <FileText className="w-3 h-3" /> View Invoice
                              </a>
                            ) : (
                              o.tally_attach?.status === "working" ? (
                                <span className="text-xs text-blue-700 flex items-center gap-1"><RefreshCw className="w-3 h-3 animate-spin" /> Attaching from Tally…</span>
                              ) : o.tally_attach?.status === "failed" ? (
                                <span className="text-xs text-destructive" title={o.tally_attach.message}>Tally: {o.tally_attach.message}</span>
                              ) : (
                                <span className="text-xs text-muted-foreground">Not uploaded</span>
                              )
                            )}
                          </TableCell>
                          <TableCell data-testid={`inv-slip-cell-${o.id}`}>
                            {["courier", "transport"].includes(o.shipping_method) ? (
                              <div className="flex items-center gap-1.5">
                                <Checkbox
                                  checked={!!o.slip_received}
                                  onCheckedChange={(v) => updateSlipReceived(o.id, !!v)}
                                  disabled={updating[`slip-${o.id}`]}
                                  data-testid={`inv-slip-checkbox-${o.id}`}
                                  aria-label="Physical dispatch slip received"
                                />
                                {o.slip_received && o.slip_received_by && (
                                  <span className="text-[10px] text-muted-foreground truncate max-w-[70px]" title={`Received by ${o.slip_received_by}`}>
                                    {o.slip_received_by}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Button variant="outline" size="sm" disabled={uploading[o.id]}
                                onClick={() => openUploadModal(o.id, o.order_number)}
                                data-testid={`upload-invoice-${o.id}`}>
                                <Upload className="w-3 h-3 mr-1" />
                                {uploading[o.id] ? "Uploading..." : o.tax_invoice_url ? "Replace" : "Upload PDF"}
                              </Button>
                              <Button variant="outline" size="sm" onClick={() => setTallyOrder(o)} data-testid={`tally-fetch-${o.id}`}>
                                <Download className="w-3 h-3 mr-1" />{o.tax_invoice_url ? "Update from Tally" : "From Tally"}
                              </Button>
                              {o.tax_invoice_url && (
                                <Button variant="ghost" size="icon" onClick={() => handleInvoiceDelete(o.id)} data-testid={`delete-invoice-${o.id}`}>
                                  <Trash2 className="w-3 h-3 text-destructive" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
              )}
              {/* Invoice Pagination */}
              <div className="flex items-center justify-between mt-4 text-sm">
                <span className="text-muted-foreground">{invoiceTotal} GST orders</span>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" disabled={invoicePage <= 1} onClick={() => setInvoicePage(p => p - 1)}>Previous</Button>
                  <span className="text-muted-foreground">Page {invoicePage} of {invoiceTotalPages}</span>
                  <Button variant="outline" size="sm" disabled={invoicePage >= invoiceTotalPages} onClick={() => setInvoicePage(p => p + 1)}>Next</Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="payment">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap gap-3 items-end justify-between">
                <CardTitle className="text-base">Payment Verification — All Orders</CardTitle>
                <div className="flex flex-wrap gap-2">
                  <Input placeholder="Search..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-40 h-8 text-sm" />
                  <Select value={payStatusFilter} onValueChange={setPayStatusFilter}>
                    <SelectTrigger className="w-36 h-8 text-xs"><SelectValue placeholder="Payment Status" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Payments</SelectItem>
                      <SelectItem value="full">Fully Paid</SelectItem>
                      <SelectItem value="partial">Partially Paid</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={checkStatusFilter} onValueChange={setCheckStatusFilter}>
                    <SelectTrigger className="w-36 h-8 text-xs"><SelectValue placeholder="Check Status" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Checks</SelectItem>
                      <SelectItem value="received">Checked</SelectItem>
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="pending_recheck">Pending Re-check</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={payPeriod} onValueChange={setPayPeriod}>
                    <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Time</SelectItem>
                      <SelectItem value="today">Today</SelectItem>
                      <SelectItem value="week">This Week</SelectItem>
                      <SelectItem value="month">This Month</SelectItem>
                      <SelectItem value="custom">Custom</SelectItem>
                    </SelectContent>
                  </Select>
                  {payPeriod === "custom" && (
                    <>
                      <Input type="date" value={payDateFrom} onChange={e => setPayDateFrom(e.target.value)} className="w-36 h-8 text-sm" />
                      <Input type="date" value={payDateTo} onChange={e => setPayDateTo(e.target.value)} className="w-36 h-8 text-sm" />
                    </>
                  )}
                  <Button variant="outline" size="sm" onClick={loadAllOrders}><RefreshCw className="w-3 h-3" /></Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {paymentLoading ? (
                <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary"></div></div>
              ) : (
                  <Table className="min-w-[900px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="whitespace-nowrap">Order #</TableHead>
                        <TableHead className="whitespace-nowrap">Customer</TableHead>
                        <TableHead className="whitespace-nowrap">Date</TableHead>
                        <TableHead className="whitespace-nowrap">Amount</TableHead>
                        <TableHead className="whitespace-nowrap">Payment</TableHead>
                        <TableHead className="whitespace-nowrap">Mode</TableHead>
                        <TableHead className="whitespace-nowrap">GST</TableHead>
                        <TableHead className="whitespace-nowrap">Proof</TableHead>
                        <TableHead className="whitespace-nowrap">Slip Rcvd</TableHead>
                        <TableHead className="whitespace-nowrap">Check Status</TableHead>
                        <TableHead className="whitespace-nowrap">Checked By</TableHead>
                        <TableHead className="whitespace-nowrap">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredAllOrders.length === 0 && (
                        <TableRow><TableCell colSpan={12} className="text-center text-muted-foreground py-8">No orders found</TableCell></TableRow>
                      )}
                      {filteredAllOrders.map(o => {
                        const checkInfo = CHECK_BADGE[o.payment_check_status || "pending"] || CHECK_BADGE.pending;
                        return (
                          <TableRow key={o.id} data-testid={`payment-row-${o.id}`}>
                            <TableCell>
                              <Link to={`/orders/${o.id}`} className="font-mono text-sm text-primary hover:underline">{o.order_number}</Link>
                            </TableCell>
                            <TableCell className="text-sm">{o.customer_name}</TableCell>
                            <TableCell className="text-sm whitespace-nowrap" data-testid={`order-date-${o.id}`}>{new Date(o.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</TableCell>
                            <TableCell className="text-sm font-mono">₹{o.grand_total?.toLocaleString("en-IN")}</TableCell>
                            <TableCell><Badge variant="outline" className="text-xs">{o.payment_status}</Badge></TableCell>
                            <TableCell className="text-sm" data-testid={`pay-mode-${o.id}`}>{o.mode_of_payment || "—"}{o.payment_mode_details ? ` (${o.payment_mode_details})` : ""}</TableCell>
                            <TableCell data-testid={`gst-flag-${o.id}`}><Badge variant="outline" className={`text-xs ${o.gst_applicable ? "bg-blue-50 text-blue-700 border-blue-200" : ""}`}>{o.gst_applicable ? "GST" : "Non-GST"}</Badge></TableCell>
                            <TableCell>
                              {o.payment_screenshots?.length > 0 ? (
                                <Button variant="outline" size="sm" className="text-xs h-7" onClick={() => setPreviewScreenshots(o.payment_screenshots)} data-testid={`preview-proof-${o.id}`}>
                                  <Eye className="w-3 h-3 mr-1" />{o.payment_screenshots.length}
                                </Button>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell data-testid={`slip-cell-${o.id}`}>
                              {["courier", "transport"].includes(o.shipping_method) ? (
                                <div className="flex items-center gap-1.5">
                                  <Checkbox
                                    checked={!!o.slip_received}
                                    onCheckedChange={(v) => updateSlipReceived(o.id, !!v)}
                                    disabled={updating[`slip-${o.id}`]}
                                    data-testid={`slip-checkbox-${o.id}`}
                                    aria-label="Physical slip received"
                                  />
                                  {o.slip_received && o.slip_received_by && (
                                    <span className="text-[10px] text-muted-foreground truncate max-w-[70px]" title={`Received by ${o.slip_received_by}`}>{o.slip_received_by}</span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <Badge className={`text-xs ${checkInfo.cls}`} data-testid={`check-status-${o.id}`}>{checkInfo.label}</Badge>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">{o.payment_checked_by || "—"}</TableCell>
                            <TableCell>
                              <div className="flex gap-1">
                                {o.payment_check_status !== "received" && (
                                  <Button variant="outline" size="sm" className="text-xs h-7 text-green-700 border-green-300 hover:bg-green-50"
                                    onClick={() => updatePaymentCheck(o.id, "received")}
                                    disabled={updating[o.id]} data-testid={`mark-received-${o.id}`}>
                                    Mark Received
                                  </Button>
                                )}
                                {o.payment_check_status === "received" && (
                                  <Button variant="outline" size="sm" className="text-xs h-7 text-yellow-700 border-yellow-300 hover:bg-yellow-50"
                                    onClick={() => updatePaymentCheck(o.id, "pending")}
                                    disabled={updating[o.id]} data-testid={`mark-pending-${o.id}`}>
                                    Mark Pending
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
              )}
              {/* Payment Pagination */}
              <div className="flex items-center justify-between mt-4 text-sm">
                <span className="text-muted-foreground">{payTotal} orders total</span>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" disabled={payPage <= 1} onClick={() => setPayPage(p => p - 1)}>Previous</Button>
                  <span className="text-muted-foreground">Page {payPage} of {payTotalPages}</span>
                  <Button variant="outline" size="sm" disabled={payPage >= payTotalPages} onClick={() => setPayPage(p => p + 1)}>Next</Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="cashfree">
          {tab === "cashfree" && <CashfreeSettlements onChanged={setSettlePending} />}
        </TabsContent>
      </Tabs>

      {/* Payment Screenshot Preview Dialog */}
      <Dialog open={!!previewScreenshots} onOpenChange={() => setPreviewScreenshots(null)}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Payment Screenshots</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {previewScreenshots?.map((url, i) => (
              <a key={i} href={`${backendUrl}${url}`} target="_blank" rel="noopener noreferrer">
                <img src={`${backendUrl}${url}`} alt={`Payment proof ${i + 1}`} className="w-full rounded-lg border object-cover aspect-square hover:opacity-80 transition-opacity" />
              </a>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <TallyFetchDialog order={tallyOrder} open={!!tallyOrder} onOpenChange={(v) => { if (!v) setTallyOrder(null); }} onAttached={() => { loadGstOrders(); refreshSoon(); }} />

      {/* Invoice Upload Modal */}
      <Dialog open={uploadModal.open} onOpenChange={open => { if (!open) setUploadModal({ open: false, orderId: null, orderNumber: "" }); }}>
        <DialogContent className="max-w-md" data-testid="invoice-upload-modal">
          <DialogHeader>
            <DialogTitle>Upload Invoice — {uploadModal.orderNumber}</DialogTitle>
            <DialogDescription>Upload tax invoice and optionally an e-way bill PDF.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 pt-2">
            <div className="space-y-2">
              <Label className="text-sm font-medium">Tax Invoice <span className="text-destructive">*</span></Label>
              <div className="relative">
                <label className="flex items-center gap-3 border-2 border-dashed rounded-lg p-4 cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors">
                  <div className="p-2 rounded-md bg-blue-50"><FileText className="w-5 h-5 text-blue-600" /></div>
                  <div className="flex-1 min-w-0">
                    {taxInvoiceFile ? (
                      <p className="text-sm font-medium truncate">{taxInvoiceFile.name}</p>
                    ) : (
                      <>
                        <p className="text-sm font-medium">Choose Tax Invoice PDF</p>
                        <p className="text-xs text-muted-foreground">Required — PDF only</p>
                      </>
                    )}
                  </div>
                  {taxInvoiceFile && (
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0"
                      onClick={e => { e.preventDefault(); setTaxInvoiceFile(null); }}>
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  )}
                  <input type="file" accept=".pdf,application/pdf" className="sr-only" data-testid="tax-invoice-input"
                    onChange={e => { if (e.target.files[0]) setTaxInvoiceFile(e.target.files[0]); e.target.value = ""; }} />
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-medium">E-Way Bill <span className="text-muted-foreground text-xs">(Optional)</span></Label>
              <div className="relative">
                <label className="flex items-center gap-3 border-2 border-dashed rounded-lg p-4 cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors">
                  <div className="p-2 rounded-md bg-amber-50"><FileText className="w-5 h-5 text-amber-600" /></div>
                  <div className="flex-1 min-w-0">
                    {ewayBillFile ? (
                      <p className="text-sm font-medium truncate">{ewayBillFile.name}</p>
                    ) : (
                      <>
                        <p className="text-sm font-medium">Choose E-Way Bill PDF</p>
                        <p className="text-xs text-muted-foreground">Optional — will be merged with invoice</p>
                      </>
                    )}
                  </div>
                  {ewayBillFile && (
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0"
                      onClick={e => { e.preventDefault(); setEwayBillFile(null); }}>
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  )}
                  <input type="file" accept=".pdf,application/pdf" className="sr-only" data-testid="eway-bill-input"
                    onChange={e => { if (e.target.files[0]) setEwayBillFile(e.target.files[0]); e.target.value = ""; }} />
                </label>
              </div>
            </div>

            {taxInvoiceFile && ewayBillFile && (
              <p className="text-xs text-muted-foreground bg-muted/50 rounded-md px-3 py-2">
                Both files will be merged into a single PDF (Tax Invoice first, E-Way Bill second).
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setUploadModal({ open: false, orderId: null, orderNumber: "" })}
                data-testid="invoice-upload-cancel">Cancel</Button>
              <Button onClick={handleInvoiceUpload} disabled={!taxInvoiceFile || uploading[uploadModal.orderId]}
                data-testid="invoice-upload-submit">
                <Upload className="w-4 h-4 mr-1.5" />
                {uploading[uploadModal.orderId] ? "Uploading..." : "Upload Invoice"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
