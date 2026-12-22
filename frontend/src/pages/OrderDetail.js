import { useState, useEffect, useRef } from "react";
import { ArrowLeft, Package, Truck, Edit, Printer, Trash2, FileText, X, Share2, Copy, ClipboardCopy, History, Upload, Lock, ExternalLink, RefreshCw, RotateCcw } from "lucide-react";
import { useParams, useNavigate, Link } from "react-router-dom";
import api from "@/lib/api";
import { compressImage } from "@/lib/compressImage";
import { uploadImage as uploadPhoto } from "@/lib/uploadImage";
import { useAuth } from "@/contexts/AuthContext";
import OrderWorkStrip from "@/components/OrderWorkStrip";
import OrderStockCard from "@/components/OrderStockCard";
import FormulationChips from "@/components/FormulationChips";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { printPdfBlob } from "@/lib/printPdf";
import { SlipScanner } from "@/components/SlipScanner";
import { validateLrNumber, getTrackingUrl, extractPorterLink, isLrMandatory, COURIER_LR_PATTERNS, isOtherCourier, supportsLiveTracking } from "@/lib/courierTracking";
import CourierSelect from "@/components/CourierSelect";
import CourierStatusDialog from "@/components/CourierStatusDialog";
import StickerUrgentToggle from "@/components/StickerUrgentToggle";
import TallyFetchDialog from "@/components/TallyFetchDialog";
import ExtraShipments from "@/components/ExtraShipments";
import { shareFiles, prefetchFiles } from "@/lib/shareFiles";
import SplitPayments, { SPLIT_MODE, SPLIT_LABEL, splitTotal, splitStatus, blankSplitRows } from "@/components/SplitPayments";
import { ItemHistoryButton } from "@/components/ItemHistory";
import { ImageDropPaste } from "@/components/ImageDropPaste";

const STATUS_COLORS = { new: "bg-blue-100 text-blue-800", packaging: "bg-yellow-100 text-yellow-800", packed: "bg-green-100 text-green-800", dispatched: "bg-purple-100 text-purple-800" };

export default function OrderDetail() {
  const { orderId: id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [tallyOpen, setTallyOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  // These are kept for backwards compatibility but no longer used (edit now navigates to /orders/:id/edit)
  // eslint-disable-next-line
  const [showEdit, ] = useState(false);
  // eslint-disable-next-line
  const [editData, ] = useState({});
  const [saving, setSaving] = useState(false);
  const [showPackaging, setShowPackaging] = useState(false);
  const [packagingDirty, setPackagingDirty] = useState(false);
  const [formulationSnapshot, setFormulationSnapshot] = useState("");
  const [showDispatch, setShowDispatch] = useState(false);
  // Un-dispatch: admin-only, three-step confirmation before anything happens.
  const [undispatchStep, setUndispatchStep] = useState(0);   // 0=closed, 1..3
  const [undispatching, setUndispatching] = useState(false);
  const [showFormulation, setShowFormulation] = useState(false);
  const [formulationItems, setFormulationItems] = useState([]);
  const [formulationFreeSamples, setFormulationFreeSamples] = useState([]);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [formulationHistory, setFormulationHistory] = useState([]);
  const [showHistoryPanel, setShowHistoryPanel] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [formulationVisible, setFormulationVisible] = useState(true);
  const [stockLink, setStockLink] = useState(null);   // {enabled, can_manage, can_undo, units}
  const [stockTakes, setStockTakes] = useState(null); // takes recorded in the stock app itself
  const [packagingStaff, setPackagingStaff] = useState([]);
  const [dispatchData, setDispatchData] = useState({ courier_name: "", transporter_name: "", lr_no: "", dispatch_type: "", porter_link: "" });
  // Delhivery B2B: LR booked on the portal, linked from the order page
  const [lrAttach, setLrAttach] = useState("");
  const [lrAttaching, setLrAttaching] = useState(false);
  const [dispatchSlipImages, setDispatchSlipImages] = useState([]);
  const [lrValidationError, setLrValidationError] = useState("");
  const [porterPasteText, setPorterPasteText] = useState("");
  const [previewImage, setPreviewImage] = useState(null);
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerGst, setCustomerGst] = useState("");
  const [customerAlias, setCustomerAlias] = useState("");
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [showMakePiDialog, setShowMakePiDialog] = useState(false);
  const [piGstApplicable, setPiGstApplicable] = useState(false);
  const [piShowRate, setPiShowRate] = useState(true);
  const [piDate, setPiDate] = useState("");
  const [generatingPi, setGeneratingPi] = useState(false);

  useEffect(() => { loadOrder(); }, [id]);

  useEffect(() => {
    if (user?.role === "packaging") {
      api.get("/settings").then(r => setFormulationVisible(r.data?.show_formulation || false)).catch(() => {});
    }
    // Stock-can link status is needed by admin AND packaging (both manage cans).
    if (user?.role === "admin" || user?.role === "packaging") {
      api.get("/stock/health").then(r => setStockLink(r.data)).catch(() => setStockLink(null));
    }
  }, [user?.role]);

  useEffect(() => {
    if (order?.customer_id) {
      // Customer data is now enriched in the order response
      const phones = order.customer_phone || [];
      if (phones.length) setCustomerPhone(phones[0]);
      setCustomerGst(order.customer_gst_no || "");
      setCustomerAlias(order.customer_alias || "");
    }
  }, [order?.customer_id, order?.customer_phone, order?.customer_gst_no, order?.customer_alias]);

  const [resendOpen, setResendOpen] = useState(false);
  const [resendOf, setResendOf] = useState("");
  const [resendNote, setResendNote] = useState("");
  const [resendReason, setResendReason] = useState("rto");
  const [resendBusy, setResendBusy] = useState(false);
  const submitResend = async () => {
    setResendBusy(true);
    try {
      const r = await api.post(`/orders/${id}/rto-resend`, { original: resendOf, note: resendNote, reason: resendReason });
      toast.success(`Marked as resend of ${r.data.resend_of}` + (r.data.balance > 0 ? ` - Rs ${r.data.balance} still due` : ""));
      setResendOpen(false);
      loadOrder();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not mark as resend");
    } finally { setResendBusy(false); }
  };
  const undoResend = async () => {
    if (!window.confirm(`Undo: ${order.order_number} is NOT a resend of ${order.resend_of}?`)) return;
    try { await api.post(`/orders/${id}/rto-resend/undo`); toast.success("Resend link removed"); loadOrder(); }
    catch (e) { toast.error(e.response?.data?.detail || "Undo failed"); }
  };

  const loadOrder = async () => {
    try {
      const res = await api.get(`/orders/${id}`);
      setOrder(res.data);
      {   // load the photos in the background so Share opens instantly
        const pk = res.data.packaging || {};
        prefetchFiles([...Object.values(pk.item_images || {}).flat(), ...(pk.order_images || []),
          ...(pk.packed_box_images || []), ...((res.data.dispatch || {}).dispatch_slip_images || [])]);
      }
      setPiGstApplicable(res.data.gst_applicable || false);
      const d = new Date();
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      setPiDate(`${year}-${month}-${day}`);
    }
    catch { toast.error("Order not found"); navigate("/"); }
    finally { setLoading(false); }
  };

  const isDispatched = order?.status === "dispatched";
  const isAdmin = user?.role === "admin";
  const canResend = ["admin", "accounts"].includes(user?.role) || (user?.role === "telecaller" && order?.telecaller_id === user?.id);
  const canEditOrder = user?.role === "admin" || (user?.role === "telecaller" && order?.telecaller_id === user?.id);
  const canEditFormulation = user?.role === "admin" || (user?.role === "packaging" && formulationVisible);
  const showFormulations = user?.role === "admin" || (user?.role === "packaging" && formulationVisible);
  const canEditPackaging = user?.role === "admin" || (user?.role === "packaging" && !isDispatched);
  const canEditDispatch = ["admin", "dispatch", "packaging", "media"].includes(user?.role);
  const isMedia = user?.role === "media";     // view only, except dispatching
  const canSharePI = ["admin", "telecaller"].includes(user?.role);
  const canShareImages = ["admin", "telecaller", "packaging"].includes(user?.role);
  // Telecaller can edit payment on own orders even after dispatch
  // Accounts reconcile payments on any order; telecallers only on their own.
  const canEditPayment = isAdmin || user?.role === "accounts"
    || (user?.role === "telecaller" && order?.telecaller_id === user?.id);

  const openEdit = () => {
    if (isDispatched && !isAdmin) return toast.error("Cannot edit dispatched order");
    navigate(`/orders/${id}/edit`);
  };

  const openFormulation = () => {
    const items = order.items.map(i => ({
      product_name: i.product_name, description: i.description || "", formulation: i.formulation || "",
      qty: i.qty, unit: i.unit, amount: i.amount || 0, gst_applicable: order.gst_applicable,
    }));
    const samples = (order.free_samples || []).map(s => ({
      item_name: s.item_name, description: s.description || "", formulation: s.formulation || "",
    }));
    setFormulationItems(items);
    setFormulationFreeSamples(samples);
    setFormulationSnapshot(JSON.stringify({ items, samples }));
    setShowHistoryPanel(false);
    setShowFormulation(true);
    if (stockLink?.enabled) api.get(`/orders/${id}/stock-takes`).then(r => setStockTakes(r.data)).catch(() => setStockTakes(null));
  };

  // Toggle the side-by-side history panel inside the formulation editor.
  const toggleHistoryPanel = async () => {
    if (showHistoryPanel) { setShowHistoryPanel(false); return; }
    if (formulationHistory.length === 0 && order?.customer_id) {
      setHistoryLoading(true);
      try {
        const res = await api.get(`/orders/formulation-history/${order.customer_id}`);
        setFormulationHistory(res.data);
      } catch { toast.error("Failed to load history"); }
      finally { setHistoryLoading(false); }
    }
    setShowHistoryPanel(true);
  };

  // Confirm before discarding unsaved edits when a dialog is closed by mistake
  // (clicking outside, Escape, or the X).
  const confirmDiscard = () =>
    window.confirm("You have unsaved changes. Leave without saving? Your changes will be lost.");

  const handlePackagingOpenChange = (open) => {
    if (!open && packagingDirty && !confirmDiscard()) return;
    setShowPackaging(open);
    if (!open) setPackagingDirty(false);
  };

  const handleFormulationOpenChange = (open) => {
    if (!open) {
      const current = JSON.stringify({ items: formulationItems, samples: formulationFreeSamples });
      if (current !== formulationSnapshot && !confirmDiscard()) return;
    }
    setShowFormulation(open);
  };

  const loadFormulationHistory = async () => {
    if (!order?.customer_id) return;
    try {
      const res = await api.get(`/orders/formulation-history/${order.customer_id}`);
      setFormulationHistory(res.data);
      setShowHistory(true);
    } catch { toast.error("Failed to load history"); }
  };

  const saveFormulation = async () => {
    setSaving(true);
    try {
      const items = formulationItems.map((item, i) => ({ index: i, formulation: item.formulation }));
      const fsSamples = formulationFreeSamples.map((s, i) => ({ is_free_sample: true, fs_index: i, formulation: s.formulation }));
      await api.put(`/orders/${id}/formulation`, { items: [...items, ...fsSamples] });
      toast.success("Formulations updated"); setShowFormulation(false); loadOrder();
    } catch (err) { toast.error(err.response?.data?.detail || "Failed"); }
    finally { setSaving(false); }
  };

  const openPackaging = async () => {
    setPackagingDirty(false);
    try { const res = await api.get("/packaging-staff"); setPackagingStaff(res.data.filter(s => s.active)); }
    catch { } setShowPackaging(true);
  };

  const savePackaging = async (packData) => {
    setSaving(true);
    try {
      await api.put(`/orders/${id}/packaging`, { ...packData, loaded_at: order?.updated_at || "" });
      toast.success("Packaging updated"); setPackagingDirty(false); setShowPackaging(false); loadOrder();
    } catch (err) { toast.error(err.response?.data?.detail || "Failed"); }
    finally { setSaving(false); }
  };


  const doUndispatch = async () => {
    setUndispatching(true);
    try {
      const res = await api.post(`/orders/${id}/undispatch`, { reason: "Dispatched by mistake" });
      toast.success("Order moved back to Packaging");
      if (res.data.had_courier_booking) {
        toast.warning("A courier booking exists on this order — cancel it with the courier separately.", { duration: 10000 });
      }
      setUndispatchStep(0);
      loadOrder();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Could not un-dispatch");
    } finally {
      setUndispatching(false);
    }
  };
  // Parcel came back (RTO): back to Packaging, old label moved to history, so it can be booked again.
  const LIVE_LABELS = [["DTDC", "dtdc_shipment", "reference_number"], ["Amazon Shipping", "amazon_shipment", "shipment_id"],
    ["Shiprocket", "shiprocket_shipment", "awb"], ["Delhivery", "delhivery_shipment", "awb"],
    ["Delhivery B2B", "delhivery_b2b_shipment", "lrn"], ["Shipmozo", "shipmozo_shipment", "awb"],
    ["XpressBees", "xpressbees_shipment", "awb"]];
  const liveLabels = order ? LIVE_LABELS.filter(([, k, f]) => order[k]?.[f]).map(([n, k, f]) => `${n} ${order[k][f]}`) : [];
  const [rtoBusy, setRtoBusy] = useState(false);
  const doRtoReceived = async () => {
    const what = liveLabels.length ? liveLabels.join(", ") : "the dispatch";
    if (!window.confirm(`Parcel for ${order.order_number} has come back to us (RTO)?

` +
      `The order goes back to Packaging and ${what} is moved to the order's shipment history ` +
      `(kept, not deleted), so you can book it again with any courier.`)) return;
    const note = window.prompt("Note (optional), e.g. reason for RTO:", "");
    if (note === null) return;
    setRtoBusy(true);
    try {
      await api.post(`/orders/${id}/rto-received`, { note });
      toast.success("RTO received: order is back in Packaging and can be booked again");
      loadOrder();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Failed");
    } finally { setRtoBusy(false); }
  };

  const openDispatch = () => {
    const d = order.dispatch || {};
    setDispatchData({
      courier_name: d.courier_name || order.courier_name || "",
      transporter_name: d.transporter_name || order.transporter_name || "",
      lr_no: d.lr_no || "",
      dispatch_type: d.dispatch_type || order.shipping_method || "",
      porter_link: d.porter_link || "",
    });
    setDispatchSlipImages(d.dispatch_slip_images || []);
    setPorterPasteText(d.porter_link || "");
    setLrValidationError("");
    setShowDispatch(true);
  };

  const saveDispatch = async () => {
    const dtype = dispatchData.dispatch_type;
    // Mandatory LR for courier (except Others) and transport
    if (isLrMandatory(dtype, dispatchData.courier_name) && !dispatchData.lr_no.trim()) {
      return toast.error("LR / Tracking Number is mandatory for " + (dtype === "courier" ? "Courier" : "Transport") + " dispatch");
    }
    // Courier-specific regex validation
    if (dtype === "courier" && dispatchData.courier_name && dispatchData.lr_no.trim()) {
      const validation = validateLrNumber(dispatchData.courier_name, dispatchData.lr_no);
      if (!validation.valid) {
        setLrValidationError(validation.message);
        return toast.error(validation.message);
      }
    }
    // Courier must be selected
    if (dtype === "courier" && !dispatchData.courier_name) {
      return toast.error("Select a courier");
    }
    setSaving(true);
    try {
      const payload = { ...dispatchData, dispatch_slip_images: dispatchSlipImages };
      // For Porter, include the extracted link
      if (dtype === "porter" && dispatchData.porter_link) {
        payload.porter_link = dispatchData.porter_link;
      }
      await api.put(`/orders/${id}/dispatch`, payload);
      toast.success("Order dispatched!"); setShowDispatch(false); loadOrder();
    } catch (err) { toast.error(err.response?.data?.detail || "Failed"); }
    finally { setSaving(false); }
  };

  const handlePrint = () => {
    const token = localStorage.getItem("token");
    const url = `${process.env.REACT_APP_BACKEND_URL}/api/orders/${id}/print?token=${token}`;
    fetch(url).then(res => res.blob()).then(blob => {
      printPdfBlob(blob, `${order.order_number || "order"}.pdf`);
    }).catch(() => { window.open(url, "_blank"); });
  };

  const copyToClipboard = (text, label) => {
    navigator.clipboard.writeText(text).then(() => toast.success(`${label} copied!`)).catch(() => toast.error("Copy failed"));
  };

  const deleteOrder = async () => {
    if (deleteConfirmText !== order.order_number) return toast.error("Type the order number to confirm");
    try { await api.delete(`/orders/${id}`); toast.success("Order deleted"); navigate("/all-orders"); }
    catch (err) { toast.error(err.response?.data?.detail || "Failed"); setShowDeleteConfirm(false); }
  };

  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div></div>;
  if (!order) return <p className="text-center py-8 text-muted-foreground">Order not found.</p>;

  const activeShippingMethod = order.dispatch?.dispatch_type || order.shipping_method || "";
  const notify = order.dispatch_notify || null;
  const notifyOk = notify && ["sent", "sent_mock", "delivered", "read", "already_sent"].includes(notify.status);
  const canNotify = isDispatched && ["courier", "transport"].includes(activeShippingMethod)
    && (["admin", "dispatch", "accounts"].includes(user?.role) || (user?.role === "telecaller" && order.telecaller_id === user?.id));
  // Delhivery B2B LR booked on Delhivery's own portal: link it here so the
  // pickup poller can dispatch the order (and WhatsApp the customer).
  const canAttachLr = !isDispatched && (order.courier_name || "").toLowerCase().startsWith("delhivery b2b")
    && !order.delhivery_b2b_shipment?.lrn && ["admin", "dispatch", "packaging", "accounts"].includes(user?.role);
  const attachLr = async () => {
    const lrn = lrAttach.replace(/\D/g, "");
    if (lrn.length !== 9) return toast.error("A Delhivery B2B LR number has 9 digits");
    setLrAttaching(true);
    try {
      await api.post("/delhivery-b2b/attach", { order_id: order.id, lrn });
      toast.success(`LR ${lrn} linked - the order dispatches itself when Delhivery reports the pickup`);
      setLrAttach("");
      loadOrder();
    } catch (err) { toast.error(err.response?.data?.detail || "Could not link the LR", { duration: 9000 }); }
    finally { setLrAttaching(false); }
  };
  const sendDispatchWhatsApp = async () => {
    if (notifyOk && !window.confirm("The customer already got the dispatch message. Send it again?")) return;
    try {
      const res = await api.post(`/orders/${order.id}/notify-dispatch`, { force: !!notifyOk });
      const r = res.data || {};
      if (["sent", "sent_mock", "already_sent"].includes(r.status)) toast.success(`WhatsApp ${r.status === "already_sent" ? "was already sent" : "sent"} to ${r.phone || "customer"}${r.channel === "template" ? " (template)" : ""}`);
      else toast.error(r.error || `WhatsApp ${r.status}`, { duration: 9000 });
      loadOrder();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Could not send", { duration: 8000 });
    }
  };

  // Collect all packing image URLs
  const allPackingImageUrls = [];
  if (order.packaging?.item_images) {
    Object.values(order.packaging.item_images).forEach(urls => {
      if (urls?.length) allPackingImageUrls.push(...urls);
    });
  }
  if (order.packaging?.order_images?.length) allPackingImageUrls.push(...order.packaging.order_images);
  if (order.packaging?.packed_box_images?.length) allPackingImageUrls.push(...order.packaging.packed_box_images);

  const sharePackingImages = async () => {
    if (!allPackingImageUrls.length) return toast.error("No packing images to share");
    await shareFiles({ title: `Packing Images - ${order.order_number}`, toast, phone: customerPhone,
      items: allPackingImageUrls.map((url, i) => ({ url, name: `packing-${order.order_number}-${i + 1}` })) });
  };

  const packedBoxImageUrls = order.packaging?.packed_box_images || [];

  const sharePackedBoxImages = async () => {
    const dispatchSlipUrls = order.dispatch?.dispatch_slip_images || [];
    const allUrls = [...packedBoxImageUrls, ...dispatchSlipUrls];
    if (!allUrls.length) return toast.error("No images to share");
    await shareFiles({ title: `Packed Box Images - ${order.order_number}`, toast, phone: customerPhone,
      items: allUrls.map((url, i) => ({ url, name: i < packedBoxImageUrls.length
        ? `packed-box-${i + 1}-${order.order_number}` : `dispatch-slip-${i - packedBoxImageUrls.length + 1}-${order.order_number}` })) });
  };

  const shareDispatchSlip = async () => {
    const slipUrls = order.dispatch?.dispatch_slip_images || [];
    if (!slipUrls.length) return toast.error("No dispatch slip to share");
    await shareFiles({ title: `Dispatch Slip - ${order.order_number}`, toast, phone: customerPhone,
      items: slipUrls.map((url, i) => ({ url, name: `dispatch-slip-${order.order_number}-${i + 1}` })) });
  };


  const shareInvoice = async () => {
    if (!order.tax_invoice_url) return toast.error("No invoice to share");
    try {
      const response = await fetch(`${process.env.REACT_APP_BACKEND_URL}${order.tax_invoice_url}`);
      if (!response.ok) throw new Error("Failed to fetch invoice");
      const blob = await response.blob();
      const file = new File([blob], `Invoice-${order.order_number}.pdf`, { type: "application/pdf" });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `Invoice - ${order.order_number}` });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        toast.success("Invoice downloaded. Opening WhatsApp...");
        if (customerPhone) {
          const clean = customerPhone.replace(/[^0-9]/g, "");
          const waPhone = clean.startsWith("91") ? clean : `91${clean}`;
          setTimeout(() => window.open(`https://wa.me/${waPhone}`, "_blank"), 500);
        }
      }
    } catch (err) {
      if (err.name !== "AbortError") toast.error("Share failed");
    }
  };

  const handleMakePiDownload = async () => {
    setGeneratingPi(true);
    try {
      const res = await api.post(`/orders/${id}/make-pi`, {
        gst_applicable: piGstApplicable,
        show_rate: piShowRate,
        pi_date: piDate
      });
      const pi = res.data;
      const token = localStorage.getItem("token");
      window.open(`${process.env.REACT_APP_BACKEND_URL}/api/proforma-invoices/${pi.id}/pdf?token=${token}`, "_blank");
      toast.success("PI generated and downloaded successfully");
      setShowMakePiDialog(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || "Failed to generate PI");
    } finally {
      setGeneratingPi(false);
    }
  };

  const handleMakePiShare = async () => {
    setGeneratingPi(true);
    try {
      const res = await api.post(`/orders/${id}/make-pi`, {
        gst_applicable: piGstApplicable,
        show_rate: piShowRate,
        pi_date: piDate
      });
      const pi = res.data;
      const token = localStorage.getItem("token");
      const pdfUrl = `${process.env.REACT_APP_BACKEND_URL}/api/proforma-invoices/${pi.id}/pdf?token=${token}`;
      const response = await fetch(pdfUrl);
      if (!response.ok) throw new Error("Failed to fetch PDF");
      const blob = await response.blob();
      const fileName = `${pi.pi_number}.pdf`;
      const file = new File([blob], fileName, { type: "application/pdf" });

      const phone = customerPhone?.replace(/[^0-9]/g, "") || "";
      const waPhone = phone.startsWith("91") ? phone : `91${phone}`;

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `Proforma Invoice - ${pi.pi_number}` });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        toast.success("PDF downloaded. Opening WhatsApp...");
        if (phone) {
          setTimeout(() => window.open(`https://wa.me/${waPhone}`, "_blank"), 500);
        }
      }
      setShowMakePiDialog(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || "Failed to share PI");
    } finally {
      setGeneratingPi(false);
    }
  };

  const markPacked = async () => {
    setStatusUpdating(true);
    try {
      await api.put(`/orders/${id}/mark-packed`);
      toast.success("Order marked as Packed");
      loadOrder();
    } catch (err) { toast.error(err.response?.data?.detail || "Failed"); }
    finally { setStatusUpdating(false); }
  };

  const undoPacked = async () => {
    setStatusUpdating(true);
    try {
      await api.put(`/orders/${id}/undo-packed`);
      toast.success("Order reverted to Packaging");
      loadOrder();
    } catch (err) { toast.error(err.response?.data?.detail || "Failed"); }
    finally { setStatusUpdating(false); }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4 sm:space-y-6 px-1 sm:px-0" data-testid="order-detail-page">
      {/* Header: order number and status on one line, then the actions on their own row that
          wraps, so no button is ever off-screen (laptop or phone). Most-used actions come first. */}
      <div className="space-y-3" data-testid="order-header">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Button variant="ghost" size="icon" className="shrink-0" onClick={() => navigate(-1)}><ArrowLeft className="w-5 h-5" /></Button>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight whitespace-nowrap">{order.order_number}</h1>
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <Badge className={`${STATUS_COLORS[order.status] || "bg-gray-100"} text-xs`} data-testid="order-status-badge">{order.status}</Badge>
            {order.formulation_locked && <Badge variant="outline" className="text-amber-600 border-amber-300 text-xs whitespace-nowrap"><Lock className="w-3 h-3 mr-1" />Formulation Locked</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 [&_button]:h-8 [&_button]:px-2.5 sm:[&_button]:px-3 [&_button]:text-xs sm:[&_button]:text-sm" data-testid="order-actions">
          {["admin", "packaging"].includes(user?.role) && ["new", "packaging"].includes(order.status) && (
            <Button variant="default" size="sm" onClick={markPacked} disabled={statusUpdating} data-testid="mark-packed-btn"><Package className="w-4 h-4 mr-1" /> Mark Packed</Button>
          )}
          {["admin", "packaging"].includes(user?.role) && order.status === "packed" && (
            <Button variant="outline" size="sm" onClick={undoPacked} disabled={statusUpdating} data-testid="undo-packed-btn">Undo Packed</Button>
          )}
          {isAdmin && (
            <Button variant="outline" size="sm" onClick={openEdit} data-testid="edit-order-btn"><Edit className="w-4 h-4 mr-1" /> Edit</Button>
          )}
          {!isAdmin && !isMedia && (canEditOrder || canEditPackaging || canEditDispatch) && !isDispatched && (
            <Button variant="outline" size="sm" onClick={openEdit} data-testid="edit-order-btn"><Edit className="w-4 h-4 mr-1" /> Edit</Button>
          )}
          <Button variant="outline" size="sm" onClick={handlePrint} data-testid="print-order-btn"><Printer className="w-4 h-4 mr-1" /> Print</Button>
          {canSharePI && (
            <Button variant="outline" size="sm" onClick={() => setShowMakePiDialog(true)} data-testid="make-pi-btn">
              <FileText className="w-4 h-4 mr-1" /> Make PI/Quotation
            </Button>
          )}
          {canResend && !order.is_resend && !order.resent_as && order.status !== "cancelled" && (
            <Button variant="outline" size="sm" onClick={() => {
              const m = String(order.remark || "").match(/rto\D{0,20}(\d{3,5})/i);
              setResendOf(m ? `CS-${m[1]}` : ""); setResendOpen(o => !o);
            }} data-testid="rto-resend-btn"><RotateCcw className="w-4 h-4 mr-1" /> Resend (RTO/damaged)</Button>
          )}
          {(user?.role === "admin" || user?.role === "telecaller") && (
            <Button variant="outline" size="sm" onClick={() => navigate(`/create-order?duplicate=${id}`)} data-testid="duplicate-order-btn"><Copy className="w-4 h-4 mr-1" /> Duplicate</Button>
          )}
          {["admin", "telecaller", "packaging", "accounts", "dispatch"].includes(user?.role) && order.customer_id && (
            <ItemHistoryButton customerId={order.customer_id} excludeId={order.id} customerName={order.customer_name} label="Past items" />
          )}
          {canEditFormulation && <Button variant="outline" size="sm" onClick={openFormulation} data-testid="formulation-btn"><FileText className="w-4 h-4 mr-1" /> Formulation</Button>}
          {canEditFormulation && <Button variant="outline" size="sm" onClick={loadFormulationHistory} data-testid="formulation-history-btn"><History className="w-4 h-4 mr-1" /> History</Button>}
          <StickerUrgentToggle source="oms" order={order} />
          {user?.role === "admin" && <Button variant="destructive" size="sm" onClick={() => setShowDeleteConfirm(true)} data-testid="delete-order-btn"><Trash2 className="w-4 h-4 mr-1" /> Delete</Button>}
          {user?.role === "telecaller" && canEditOrder && !isDispatched && <Button variant="destructive" size="sm" onClick={() => setShowDeleteConfirm(true)} data-testid="delete-order-btn"><Trash2 className="w-4 h-4 mr-1" /> Delete</Button>}
        </div>
      </div>

      {resendOpen && (
        <div className="rounded-lg border border-orange-300 bg-orange-50 dark:bg-orange-950/20 p-3 space-y-2 text-sm" data-testid="rto-resend-form">
          <div className="font-medium">This order re-sends goods of an earlier order (parcel came back, or goods arrived damaged)</div>
          <div className="text-xs text-muted-foreground">The original keeps the sale, payment and invoice. This order is marked paid from it, gets the same invoice, the original is flagged RTO / Damaged, and this order is left out of sales, payment and GST totals.</div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={resendReason} onValueChange={setResendReason}>
              <SelectTrigger className="h-8 w-44" data-testid="rto-resend-reason"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="rto">RTO (came back)</SelectItem>
                <SelectItem value="damaged">Damaged - replacement</SelectItem>
              </SelectContent>
            </Select>
            <Input value={resendOf} onChange={e => setResendOf(e.target.value)} placeholder="Original order no. e.g. CS-2116" className="h-8 w-56" data-testid="rto-resend-original" />
            <Input value={resendNote} onChange={e => setResendNote(e.target.value)} placeholder="Note (optional)" className="h-8 w-64" />
            <Button size="sm" className="h-8" onClick={submitResend} disabled={resendBusy || !resendOf.trim()} data-testid="rto-resend-submit">{resendBusy ? "Saving..." : "Mark as resend"}</Button>
            <Button size="sm" variant="ghost" className="h-8" onClick={() => setResendOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {order.is_resend && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-300 bg-orange-50 dark:bg-orange-950/20 p-3 text-sm" data-testid="rto-resend-banner">
          <span><b>{order.resend_reason === "damaged" ? "Replacement (damaged goods)" : "RTO resend"}</b> of {order.resend_of_id ? <Link className="underline font-semibold" to={`/orders/${order.resend_of_id}`}>{order.resend_of}</Link> : order.resend_of}. Payment and invoice are carried from the original; this order is not counted in sales, payment or GST totals.{order.resend_note ? ` Note: ${order.resend_note}` : ""}{order.resend_by ? ` (by ${order.resend_by})` : ""}</span>
          {["admin", "accounts"].includes(user?.role) && <Button size="sm" variant="outline" className="h-7" onClick={undoResend} data-testid="rto-resend-undo">Undo</Button>}
        </div>
      )}
      {order.resent_as && (
        <div className="rounded-lg border border-orange-300 bg-orange-50 dark:bg-orange-950/20 p-3 text-sm" data-testid="rto-resent-as-banner">
          <b>{order.resent_reason === "damaged" ? "Damaged" : "RTO"}</b> - {order.resent_reason === "damaged" ? "replacement sent as " : "this parcel came back and was resent as "}{order.resent_as_id ? <Link className="underline font-semibold" to={`/orders/${order.resent_as_id}`}>{order.resent_as}</Link> : order.resent_as}.
        </div>
      )}

      {isDispatched && !isAdmin && <div className="p-3 rounded-lg bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800 text-sm text-purple-800 dark:text-purple-200" data-testid="dispatch-lock-notice">This order has been dispatched. Editing is locked (formulation changes only).</div>}

      {/* Customer Info */}
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Customer Information</CardTitle></CardHeader>
        <CardContent className="space-y-2">
        {isAdmin && (
            <div className="flex justify-between">
              <span className="text-sm text-muted-foreground">Executive</span>
              <span className="text-sm">{order.telecaller_name || "-"}</span>
            </div>
          )}
          <div className="flex justify-between"><span className="text-sm text-muted-foreground">Customer</span><span className="text-sm font-medium">{order.customer_name}{customerAlias ? <span className="text-muted-foreground font-normal"> ({customerAlias})</span> : ""}</span></div>
          {order.billing_entity?.name && (
            <div className="flex justify-between gap-2" data-testid="billed-to">
              <span className="text-sm text-muted-foreground">Billed to</span>
              <span className="text-sm font-medium text-right">{order.billing_entity.name}{order.billing_entity.gst_no ? <span className="block text-xs font-mono text-muted-foreground">GSTIN {order.billing_entity.gst_no}</span> : ""}</span>
            </div>
          )}
          {customerPhone && (
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Phone</span>
              <div className="flex flex-col items-end gap-0.5">
                {(order.customer_phone || [customerPhone]).map((ph, i) => (
                  <button key={i} className="text-sm font-medium flex items-center gap-1 hover:text-primary transition-colors" onClick={() => copyToClipboard(ph, "Phone number")} data-testid={`copy-phone-btn${i > 0 ? `-${i}` : ""}`}>
                    {ph} <ClipboardCopy className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            </div>
          )}
          {customerGst && (
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">GST Number</span>
              <button className="text-sm font-mono font-medium flex items-center gap-1 hover:text-primary transition-colors" onClick={() => copyToClipboard(customerGst, "GST number")} data-testid="copy-gst-btn">
                {customerGst} <ClipboardCopy className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {order.billing_address && (
            <div className="flex justify-between items-start gap-4">
              <span className="text-sm text-muted-foreground shrink-0">Billing Address</span>
              <div className="text-sm text-right max-w-[65%] flex items-start gap-1">
                <span className="leading-relaxed whitespace-pre-line break-words">{order.billing_address.address_line}{order.billing_address.city ? `\n${order.billing_address.city}` : ""}{order.billing_address.state ? `, ${order.billing_address.state}` : ""}{order.billing_address.pincode ? ` - ${order.billing_address.pincode}` : ""}</span>
                <button className="shrink-0 mt-0.5 hover:text-primary transition-colors" onClick={() => copyToClipboard(`${order.billing_address.address_line}, ${order.billing_address.city}, ${order.billing_address.state} - ${order.billing_address.pincode}`, "Billing address")} data-testid="copy-billing-address-btn">
                  <ClipboardCopy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {order.shipping_address && (
            <div className="flex justify-between items-start gap-4">
              <span className="text-sm text-muted-foreground shrink-0">Shipping Address</span>
              <div className="text-sm text-right max-w-[65%] flex items-start gap-1">
                <span className="leading-relaxed whitespace-pre-line break-words">{order.shipping_address.address_name ? `${order.shipping_address.address_name}\n` : ""}{order.shipping_address.address_line}{order.shipping_address.city ? `\n${order.shipping_address.city}` : ""}{order.shipping_address.state ? `, ${order.shipping_address.state}` : ""}{order.shipping_address.pincode ? ` - ${order.shipping_address.pincode}` : ""}</span>
                <button className="shrink-0 mt-0.5 hover:text-primary transition-colors" onClick={() => copyToClipboard(`${order.shipping_address.address_line}, ${order.shipping_address.city}, ${order.shipping_address.state} - ${order.shipping_address.pincode}`, "Shipping address")} data-testid="copy-shipping-address-btn">
                  <ClipboardCopy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {order.purpose && <div className="flex justify-between"><span className="text-sm text-muted-foreground">Purpose</span><span className="text-sm">{order.purpose}</span></div>}
          <div className="flex justify-between"><span className="text-sm text-muted-foreground">Created</span><span className="text-sm">{new Date(order.created_at).toLocaleString("en-IN")}</span></div>
        </CardContent>
      </Card>

      {/* Shipping Details */}
      {(order.shipping_method || order.dispatch) && (
        <Card data-testid="shipping-details-card">
          <CardHeader className="pb-3"><CardTitle className="text-base">Shipping Details</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <div className="flex justify-between">
              <span className="text-sm text-muted-foreground">Shipping Method</span>
              <span className="text-sm font-medium capitalize" data-testid="order-shipping-method">{(order.dispatch?.dispatch_type || order.shipping_method || "")?.replace(/_/g, " ")}</span>
            </div>
            {activeShippingMethod === "courier" && (order.dispatch?.courier_name || order.courier_name) && (
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Courier Name</span>
                <span className="text-sm" data-testid="order-courier-name">{order.dispatch?.courier_name || order.courier_name}</span>
              </div>
            )}
            {activeShippingMethod === "courier" && order.shiprocket_courier?.name && !order.shiprocket_shipment?.awb && (
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Shiprocket carrier (chosen)</span>
                <span className="text-sm" data-testid="order-shiprocket-carrier">{order.shiprocket_courier.name} · ₹{Number(order.shiprocket_courier.rate).toFixed(0)} at {order.shiprocket_courier.weight_kg} kg</span>
              </div>
            )}
            {activeShippingMethod === "courier" && order.shipmozo_courier?.name && !order.shipmozo_shipment?.awb && (
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Shipmozo carrier (chosen)</span>
                <span className="text-sm" data-testid="order-shipmozo-carrier">{order.shipmozo_courier.name} · ₹{Number(order.shipmozo_courier.rate).toFixed(0)} at {order.shipmozo_courier.weight_kg} kg</span>
              </div>
            )}
            {order.shiprocket_shipment?.awb && (
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Shiprocket carrier (booked)</span>
                <span className="text-sm">{order.shiprocket_shipment.courier_name} · AWB {order.shiprocket_shipment.awb}</span>
              </div>
            )}
            {order.shipmozo_shipment?.awb && (
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Shipmozo carrier (booked)</span>
                <span className="text-sm">{order.shipmozo_shipment.courier_name} · AWB {order.shipmozo_shipment.awb}{order.shipmozo_shipment.last_status ? ` · ${order.shipmozo_shipment.last_status}` : ""}</span>
              </div>
            )}
            {order.delhivery_b2b_shipment?.lrn && (
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Delhivery B2B LR</span>
                <span className="text-sm font-mono" data-testid="order-b2b-lrn">{order.delhivery_b2b_shipment.lrn}{order.delhivery_b2b_shipment.attached ? " (linked from portal)" : ""}</span>
              </div>
            )}
            {canAttachLr && (
              <div className="rounded-md border border-cyan-300 bg-cyan-50 dark:bg-cyan-950/20 p-3 space-y-1.5" data-testid="order-b2b-attach">
                <p className="text-xs text-cyan-900 dark:text-cyan-200">Booked on the Delhivery B2B portal? Paste the 9-digit LR number so the OMS can track the pickup and dispatch this order automatically.</p>
                <div className="flex gap-2">
                  <Input value={lrAttach} onChange={e => setLrAttach(e.target.value.replace(/\D/g, "").slice(0, 9))} placeholder="LR number" inputMode="numeric" className="h-8 w-40 font-mono" data-testid="order-b2b-lrn-input" />
                  <Button size="sm" className="h-8" onClick={attachLr} disabled={lrAttaching || lrAttach.length !== 9} data-testid="order-b2b-attach-btn">{lrAttaching ? "Linking..." : "Link LR"}</Button>
                </div>
              </div>
            )}
            {activeShippingMethod === "transport" && (order.dispatch?.transporter_name || order.transporter_name) && (
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Transporter Name</span>
                <span className="text-sm" data-testid="order-transporter-name">{order.dispatch?.transporter_name || order.transporter_name}</span>
              </div>
            )}
            {isDispatched && order.website_order && (
              <div className="flex justify-between items-start gap-2">
                <span className="text-sm text-muted-foreground">Shopify</span>
                <span className="text-sm text-right" data-testid="order-shopify-fulfil">
                  {order.shopify_fulfillment?.status === "fulfilled"
                    ? <span className="text-emerald-700 dark:text-emerald-400">marked shipped{order.shopify_fulfillment.carrier ? ` · ${order.shopify_fulfillment.carrier}` : ""}{order.shopify_fulfillment.notified_customer ? " · customer emailed" : ""}</span>
                    : <span className="text-amber-700 dark:text-amber-300">not yet marked shipped{order.shopify_fulfillment?.error ? `: ${order.shopify_fulfillment.error}` : ""}</span>}
                  {["admin", "dispatch", "accounts"].includes(user?.role) && order.shopify_fulfillment?.status !== "fulfilled" && (
                    <button type="button" className="ml-2 underline text-primary text-xs" data-testid="order-shopify-fulfil-btn" onClick={async () => {
                      try {
                        const r = await api.post(`/orders/${order.id}/shopify-fulfill`);
                        if (r.data.status === "fulfilled") toast.success("Marked shipped on Shopify"); else toast.error(r.data.error || "Shopify refused", { duration: 9000 });
                        loadOrder();
                      } catch (err) { toast.error(err.response?.data?.detail || "Failed"); }
                    }}>Mark shipped on Shopify</button>
                  )}
                </span>
              </div>
            )}
            {isDispatched && ["courier", "transport"].includes(activeShippingMethod) && (
              <div className="flex justify-between items-start gap-2">
                <span className="text-sm text-muted-foreground">Customer WhatsApp</span>
                <span className="text-sm text-right" data-testid="order-dispatch-notify">
                  {!notify ? <span className="text-muted-foreground">not sent yet</span>
                   : notifyOk ? <span className="text-emerald-700 dark:text-emerald-400">
                       {notify.status === "already_sent" ? "sent earlier" : "sent"}{notify.phone ? ` to ${notify.phone}` : ""}
                       {notify.channel === "template" ? " · template" : notify.channel === "image" ? " · with slip" : ""}
                       {notify.at ? ` · ${new Date(notify.at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
                     </span>
                   : <span className="text-red-600">{notify.status}{notify.error ? `: ${notify.error}` : ""}</span>}
                  {canNotify && (
                    <button type="button" onClick={sendDispatchWhatsApp} className="ml-2 underline text-primary text-xs" data-testid="order-dispatch-notify-send">
                      {notifyOk ? "Resend" : "Send now"}
                    </button>
                  )}
                </span>
              </div>
            )}
            {order.dispatch?.lr_no && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">LR No</span>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-mono" data-testid="order-lr">{order.dispatch.lr_no}</span>
                  {(() => {
                    const courierName = order.dispatch?.courier_name || order.courier_name;
                    const trackUrl = getTrackingUrl(courierName, order.dispatch.lr_no);
                    return trackUrl ? (
                      <a href={trackUrl} target="_blank" rel="noopener noreferrer">
                        <Button variant="outline" size="sm" className="h-7 text-xs" data-testid="track-lr-btn">
                          <ExternalLink className="w-3 h-3 mr-1" /> Track
                        </Button>
                      </a>
                    ) : null;
                  })()}
                </div>
              </div>
            )}
            {order.dispatch?.porter_link && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Porter Tracking</span>
                <a href={order.dispatch.porter_link} target="_blank" rel="noopener noreferrer">
                  <Button variant="outline" size="sm" className="h-7 text-xs" data-testid="track-porter-btn">
                    <ExternalLink className="w-3 h-3 mr-1" /> Track
                  </Button>
                </a>
              </div>
            )}
            {order.dispatch?.tracking_number && (
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Tracking Number</span>
                <span className="text-sm font-mono" data-testid="order-tracking">{order.dispatch.tracking_number}</span>
              </div>
            )}
            {order.extra_shipping_details && (
              <div className="flex justify-between items-start">
                <span className="text-sm text-muted-foreground">Extra Details</span>
                <span className="text-sm text-right max-w-[60%]" data-testid="extra-shipping-details">{order.extra_shipping_details}</span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Items of this order sent by a different mode (e.g. some by bus) */}
      <ExtraShipments order={order} onChanged={loadOrder} />

      {/* Packing work: start / continue / finish by PIN, and who is on it right now */}
      <OrderWorkStrip kind="order" orderId={order.id} status={order.status} onChanged={loadOrder} />

      {/* Oil from stock: packers scan cans out and back here (stock flow v2, admin switch) */}
      {stockLink?.enabled && <OrderStockCard orderId={order.id} stock={stockLink} onChanged={loadOrder} />}

      {/* Items */}
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Items ({order.items?.length})</CardTitle></CardHeader>
        <CardContent>
            <Table className="min-w-[600px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">#</TableHead>
                  <TableHead className="text-xs">Product</TableHead>
                  <TableHead className="text-xs text-right">Qty</TableHead>
                  <TableHead className="text-xs">Unit</TableHead>
                  <TableHead className="text-xs text-right">Rate</TableHead>
                  <TableHead className="text-xs text-right">Amount</TableHead>
                  {order.gst_applicable && <><TableHead className="text-xs text-right">GST%</TableHead><TableHead className="text-xs text-right">GST Amt</TableHead></>}
                  <TableHead className="text-xs text-right">Total</TableHead>
                  {showFormulations && <TableHead className="text-xs">Formulation</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {order.items?.map((item, i) => (
                  <TableRow key={i} data-testid={`order-item-row-${i}`}>
                    <TableCell className="text-sm">{i + 1}</TableCell>
                    <TableCell className="text-sm">
                      <div className="flex items-center gap-2">
                        {item.image_url && (
                          <a href={item.image_url} target="_blank" rel="noreferrer" title="Product picture from the website">
                            <img src={item.image_url} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded border object-cover" data-testid={`order-item-img-${i}`} />
                          </a>
                        )}
                        <div>
                          {item.product_name}
                          {item.description && <p className="text-xs text-muted-foreground">{item.description}</p>}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-right font-mono">{item.qty}</TableCell>
                    <TableCell className="text-sm">{item.unit}</TableCell>
                    <TableCell className="text-sm text-right font-mono">{item.rate?.toFixed(2)}</TableCell>
                    <TableCell className="text-sm text-right font-mono">{item.amount?.toFixed(2)}</TableCell>
                    {order.gst_applicable && (
                      <><TableCell className="text-sm text-right">{item.gst_rate}%</TableCell><TableCell className="text-sm text-right font-mono">{item.gst_amount?.toFixed(2)}</TableCell></>
                    )}
                    <TableCell className="text-sm text-right font-mono font-medium">{item.total?.toFixed(2)}</TableCell>
                    {showFormulations && <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">{item.formulation || "-"}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          <div className="mt-4 space-y-2 text-sm">
            <Separator />
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="font-mono">{"\u20B9"}{order.subtotal?.toFixed(2)}</span></div>
            {/* total_gst already includes shipping and charge GST, which have their own lines
                below, so this line is the items' GST (net of any discount) and the column adds up. */}
            {order.gst_applicable && <div className="flex justify-between"><span className="text-muted-foreground">GST</span><span className="font-mono">{"\u20B9"}{((order.total_gst || 0) - (order.shipping_gst || 0)
              - (order.additional_charges || []).filter(c => c.amount > 0).reduce((t, c) => t + (c.gst_amount || 0), 0)).toFixed(2)}</span></div>}
            {order.shipping_charge > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Shipping</span><span className="font-mono">{"\u20B9"}{order.shipping_charge?.toFixed(2)}</span></div>}
            {order.shipping_gst > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Shipping GST</span><span className="font-mono">{"\u20B9"}{order.shipping_gst?.toFixed(2)}</span></div>}
            {order.additional_charges?.filter(c => c.amount).map((c, i) => (
              <div key={i}>
                {c.amount < 0 ? (
                  /* A discount shows as one ex-GST line: its GST share is
                     already netted off the GST figure above, so adding the
                     inclusive value here would deduct the tax twice. */
                  <div className="flex justify-between"><span className="text-muted-foreground">{c.name || "Discount"}</span><span className="font-mono text-emerald-500">{"-\u20B9"}{Math.abs(c.amount).toFixed(2)}</span></div>
                ) : (
                  <>
                    <div className="flex justify-between"><span className="text-muted-foreground">{c.name || "Charge"}</span><span className="font-mono">{"\u20B9"}{c.amount?.toFixed(2)}</span></div>
                    {c.gst_amount > 0 && <div className="flex justify-between"><span className="text-muted-foreground">{c.name} GST ({c.gst_percent}%)</span><span className="font-mono">{"\u20B9"}{c.gst_amount?.toFixed(2)}</span></div>}
                  </>
                )}
              </div>
            ))}
            <Separator />
            <div className="flex justify-between text-base font-bold"><span>Grand Total</span><span className="font-mono">{"\u20B9"}{order.grand_total}</span></div>
          </div>
        </CardContent>
      </Card>

      {/* Payment */}
      <PaymentSection order={order} user={user} canEditPayment={canEditPayment} isDispatched={isDispatched} isAdmin={isAdmin} orderId={id} onReload={loadOrder} setPreviewImage={setPreviewImage} />

      {/* Payment Verification */}
      {["admin", "accounts"].includes(user?.role) && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Payment Verification</CardTitle>
              <Badge className={`text-xs ${
                order.payment_check_status === "received" ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400" :
                order.payment_check_status === "pending_recheck" ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400" :
                "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400"
              }`} data-testid="payment-check-badge">
                {order.payment_check_status === "received" ? "Received" : order.payment_check_status === "pending_recheck" ? "Pending Re-check" : "Pending"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2">
              <Button size="sm" variant={order.payment_check_status === "received" ? "default" : "outline"}
                className={order.payment_check_status === "received" ? "bg-green-600 hover:bg-green-700" : ""}
                onClick={async () => {
                  try { await api.put(`/orders/${id}/payment-check`, { payment_check_status: "received" }); toast.success("Payment marked as received"); loadOrder(); }
                  catch (err) { toast.error(err.response?.data?.detail || "Failed"); }
                }}
                data-testid="mark-received-btn">
                Mark Received
              </Button>
              <Button size="sm" variant={order.payment_check_status === "pending" ? "default" : "outline"}
                className={order.payment_check_status === "pending" ? "bg-yellow-600 hover:bg-yellow-700" : ""}
                onClick={async () => {
                  try { await api.put(`/orders/${id}/payment-check`, { payment_check_status: "pending" }); toast.success("Payment marked as pending"); loadOrder(); }
                  catch (err) { toast.error(err.response?.data?.detail || "Failed"); }
                }}
                data-testid="mark-pending-btn">
                Mark Pending
              </Button>
            </div>
            {order.payment_checked_by && (
              <p className="text-xs text-muted-foreground mt-2">Last checked by: {order.payment_checked_by} on {order.payment_checked_at ? new Date(order.payment_checked_at).toLocaleString("en-IN") : "-"}</p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Payment Check Status (view only for telecaller) */}
      {user?.role === "telecaller" && order.payment_check_status && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Payment Verification</CardTitle>
              <Badge className={`text-xs ${
                order.payment_check_status === "received" ? "bg-green-100 text-green-800" :
                order.payment_check_status === "pending_recheck" ? "bg-red-100 text-red-800" :
                "bg-yellow-100 text-yellow-800"
              }`}>
                {order.payment_check_status === "received" ? "Received" : order.payment_check_status === "pending_recheck" ? "Pending Re-check" : "Pending"}
              </Badge>
            </div>
          </CardHeader>
        </Card>
      )}

      {/* Tax Invoice */}
      {!order.tax_invoice_url && order.gst_applicable && ["admin", "accounts"].includes(user?.role) && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base">Tax Invoice</CardTitle>
                <p className={`text-xs mt-1 ${order.tally_attach?.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                  {order.tally_attach?.status === "working" ? "Attaching from Tally…" : order.tally_attach?.status === "failed" ? `Tally: ${order.tally_attach.message}` : "Not uploaded yet"}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setTallyOpen(true)} data-testid="tally-fetch-btn">
                <FileText className="w-4 h-4 mr-1" /> Fetch from Tally
              </Button>
            </div>
          </CardHeader>
        </Card>
      )}
      <TallyFetchDialog order={order} open={tallyOpen} onOpenChange={setTallyOpen} onAttached={() => [800, 3000, 7000, 15000].forEach((ms) => setTimeout(loadOrder, ms))} />
      {order.tax_invoice_url && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base">Tax Invoice</CardTitle>
                {order.tally_bills?.length > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">From Tally: {order.tally_bills.map((b) => b.number).join(", ")}</p>
                )}
              </div>
              <div className="flex gap-2">
                {order.gst_applicable && ["admin", "accounts"].includes(user?.role) && (
                  <Button variant="outline" size="sm" onClick={() => setTallyOpen(true)} data-testid="tally-update-btn"
                    title="Rebuild the invoice from Tally, e.g. when Tally has another bill for this order">
                    <RefreshCw className="w-4 h-4 mr-1" /> Update from Tally
                  </Button>
                )}
                <a href={`${process.env.REACT_APP_BACKEND_URL}${order.tax_invoice_url}`} target="_blank" rel="noopener noreferrer">
                  <Button variant="outline" size="sm" data-testid="view-invoice-btn"><FileText className="w-4 h-4 mr-1" /> View</Button>
                </a>
                {canSharePI && (
                  <Button variant="outline" size="sm" onClick={shareInvoice} data-testid="share-invoice-btn">
                    <Share2 className="w-4 h-4 mr-1 text-green-600" /> Share
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
        </Card>
      )}

      {/* Free Samples */}
      {order.free_samples?.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">Free Samples</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-1" data-testid="free-samples-list">
              {order.free_samples.map((s, i) => (
                <div key={i} className="text-sm p-2 rounded bg-secondary/50 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-muted-foreground">{i + 1}.</span>
                    <span className="font-medium">{s.item_name}</span>
                    {s.description && <span className="text-muted-foreground">- {s.description}</span>}
                  </div>
                  {showFormulations && s.formulation && (
                    <p className="text-xs text-amber-600 ml-6">{s.formulation}</p>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Photo recycle bin: anything a packaging save removed can be put back */}
      {order.packaging?.image_trash?.length > 0 && ["admin", "packaging"].includes(user?.role) && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/20 p-3 text-sm" data-testid="order-image-trash">
          <span className="text-amber-800 dark:text-amber-300">
            {order.packaging.image_trash.length} packing photo{order.packaging.image_trash.length === 1 ? " was" : "s were"} removed
            {order.packaging.image_trash[order.packaging.image_trash.length - 1]?.by ? ` (last by ${order.packaging.image_trash[order.packaging.image_trash.length - 1].by})` : ""}.
          </span>
          <Button size="sm" variant="outline" data-testid="order-image-restore" onClick={async () => {
            try {
              const r = await api.post(`/orders/${order.id}/packaging/restore-images`, {});
              toast.success(`${r.data.restored} photo(s) restored`);
              loadOrder();
            } catch (err) { toast.error(err.response?.data?.detail || "Could not restore"); }
          }}>Restore photos</Button>
        </div>
      )}

      {/* Packing Images */}
      {(order.packaging?.item_images && Object.keys(order.packaging.item_images).length > 0) || order.packaging?.order_images?.length > 0 || order.packaging?.packed_box_images?.length > 0 ? (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Packing Images</CardTitle>
              {canShareImages && allPackingImageUrls.length > 0 && (
                <div className="flex gap-2 flex-wrap">
                  <Button variant="outline" size="sm" onClick={sharePackingImages} data-testid="share-packing-images-btn">
                    <Share2 className="w-4 h-4 mr-1 text-green-600" /> Share All Images
                  </Button>
                  {(packedBoxImageUrls.length > 0 || order.dispatch?.dispatch_slip_images?.length > 0) && (
                    <Button variant="outline" size="sm" onClick={sharePackedBoxImages} data-testid="share-packed-box-images-btn">
                      <Share2 className="w-4 h-4 mr-1 text-blue-600" /> Share Packed Box Images
                    </Button>
                  )}
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {order.packaging?.item_images && Object.entries(order.packaging.item_images).map(([key, urls]) => (
              urls?.length > 0 && (
                <div key={key}>
                  <p className={`text-xs font-medium uppercase mb-2 ${key.startsWith("free_sample__") ? "text-purple-600" : "text-muted-foreground"}`}>
                    {key.startsWith("free_sample__") ? `Free: ${key.split("__")[1]}` : `Item: ${key.includes("__") ? key.split("__")[0] : key}`}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {urls.map((url, i) => (
                      <div key={i} className="relative w-20 h-20 rounded-lg border overflow-hidden group">
                        <button className="w-full h-full" onClick={() => setPreviewImage(`${process.env.REACT_APP_BACKEND_URL}${url}`)}>
                          <img src={`${process.env.REACT_APP_BACKEND_URL}${url}`} alt={`Item ${key}`} className="w-full h-full object-cover" />
                        </button>
                        {canEditPackaging && (
                          <button className="absolute top-0 right-0 bg-red-500 text-white rounded-bl-lg p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={async () => {
                              try {
                                await api.delete(`/orders/${id}/images?image_type=item_image&image_url=${encodeURIComponent(url)}&item_name=${encodeURIComponent(key)}`);
                                toast.success("Image removed"); loadOrder();
                              } catch { toast.error("Failed"); }
                            }}>
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )
            ))}
            {order.packaging?.order_images?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase mb-2">Full Order Images</p>
                <div className="flex flex-wrap gap-2">
                  {order.packaging.order_images.map((url, i) => (
                    <div key={i} className="relative w-20 h-20 rounded-lg border overflow-hidden group">
                      <button className="w-full h-full" onClick={() => setPreviewImage(`${process.env.REACT_APP_BACKEND_URL}${url}`)}>
                        <img src={`${process.env.REACT_APP_BACKEND_URL}${url}`} alt={`Order img ${i + 1}`} className="w-full h-full object-cover" />
                      </button>
                      {canEditPackaging && (
                        <button className="absolute top-0 right-0 bg-red-500 text-white rounded-bl-lg p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={async () => { try { await api.delete(`/orders/${id}/images?image_type=order_image&image_url=${encodeURIComponent(url)}`); toast.success("Image removed"); loadOrder(); } catch { toast.error("Failed"); } }}>
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {order.packaging?.packed_box_images?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase mb-2">Packed Box Images</p>
                <div className="flex flex-wrap gap-2">
                  {order.packaging.packed_box_images.map((url, i) => (
                    <div key={i} className="relative w-20 h-20 rounded-lg border overflow-hidden group">
                      <button className="w-full h-full" onClick={() => setPreviewImage(`${process.env.REACT_APP_BACKEND_URL}${url}`)}>
                        <img src={`${process.env.REACT_APP_BACKEND_URL}${url}`} alt={`Box img ${i + 1}`} className="w-full h-full object-cover" />
                      </button>
                      {canEditPackaging && (
                        <button className="absolute top-0 right-0 bg-red-500 text-white rounded-bl-lg p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={async () => { try { await api.delete(`/orders/${id}/images?image_type=packed_box_image&image_url=${encodeURIComponent(url)}`); toast.success("Image removed"); loadOrder(); } catch { toast.error("Failed"); } }}>
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Packaging, Dispatch, Remark */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Packaging */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Packaging</CardTitle>
              {canEditPackaging && (
                <Button variant="outline" size="sm" onClick={openPackaging} data-testid="update-packaging-btn"><Package className="w-4 h-4 mr-1" /> Update</Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {order.packaging?.weight_kg && <div><span className="text-muted-foreground">Weight:</span> <span className="font-medium">{order.packaging.weight_kg} KG</span>{order.packaging?.num_boxes ? ` · ${order.packaging.num_boxes} box(es)` : ""}</div>}
            {order.packaging?.item_packed_by?.length > 0 && <div><span className="text-muted-foreground">Packed By:</span> {order.packaging.item_packed_by.join(", ")}</div>}
            {order.packaging?.box_packed_by?.length > 0 && <div><span className="text-muted-foreground">Box Packed By:</span> {order.packaging.box_packed_by.join(", ")}</div>}
            {order.packaging?.checked_by?.length > 0 && <div><span className="text-muted-foreground">Checked By:</span> {order.packaging.checked_by.join(", ")}</div>}
            {order.packaging?.packed_at && <div><span className="text-muted-foreground">Packed At:</span> {new Date(order.packaging.packed_at).toLocaleString("en-IN")}</div>}
            {!order.packaging?.packed_at && <p className="text-muted-foreground">Not yet packed.</p>}
          </CardContent>
        </Card>

        {/* Dispatch */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CardTitle className="text-base">Dispatch</CardTitle>
                {order.dispatch?.dispatched_at && (order.dispatch.courier_name || order.dispatch.lr_no) && (
                  <button
                    className="text-muted-foreground hover:text-primary transition-colors"
                    onClick={() => {
                      const parts = [];
                      if (activeShippingMethod === "courier" && order.dispatch.courier_name) parts.push(`Courier: ${order.dispatch.courier_name}`);
                      if (activeShippingMethod === "transport" && order.dispatch.transporter_name) parts.push(`Transporter: ${order.dispatch.transporter_name}`);
                      if (order.dispatch.lr_no) parts.push(`LR No: ${order.dispatch.lr_no}`);
                      copyToClipboard(parts.join("\n"), "Dispatch details");
                    }}
                    data-testid="copy-dispatch-details-btn"
                  >
                    <ClipboardCopy className="w-4 h-4" />
                  </button>
                )}
              </div>
              {["admin", "dispatch", "packaging", "media", "accounts"].includes(user?.role) && (order.status === "packed" || order.status === "dispatched") && (
                <Button variant="outline" size="sm" onClick={openDispatch} data-testid="dispatch-order-btn">
                  <Truck className="w-4 h-4 mr-1" /> {order.status === "dispatched" ? "Edit Dispatch" : "Dispatch"}
                </Button>
              )}
              {user?.role === "admin" && order.status === "dispatched" && (
                <Button variant="outline" size="sm"
                        className="ml-2 border-destructive/50 text-destructive hover:bg-destructive/10"
                        onClick={() => setUndispatchStep(1)} data-testid="undispatch-btn">
                  Un-dispatch
                </Button>
              )}
              {["admin", "dispatch"].includes(user?.role) && order.status !== "cancelled"
                && (order.status === "dispatched" || liveLabels.length > 0) && (
                <Button variant="outline" size="sm" disabled={rtoBusy}
                        className="ml-2 border-amber-500/60 text-amber-600 hover:bg-amber-500/10"
                        onClick={doRtoReceived} data-testid="rto-received-btn"
                        title="The parcel came back to us: move the old label to history and book again">
                  <RotateCcw className="w-4 h-4 mr-1" /> RTO received, book again
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {order.dispatch?.dispatched_at ? (
              <>
                <div><span className="text-muted-foreground">Dispatched:</span> {new Date(order.dispatch.dispatched_at).toLocaleString("en-IN")}</div>
                {activeShippingMethod === "courier" && order.dispatch.courier_name && <div><span className="text-muted-foreground">Courier:</span> {order.dispatch.courier_name}</div>}
                {activeShippingMethod === "transport" && order.dispatch.transporter_name && <div><span className="text-muted-foreground">Transporter:</span> {order.dispatch.transporter_name}</div>}
                {order.dispatch.lr_no && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-muted-foreground">LR No:</span>
                    <span className="font-mono">{order.dispatch.lr_no}</span>
                    {(() => {
                      const cn = order.dispatch?.courier_name || order.courier_name;
                      const url = getTrackingUrl(cn, order.dispatch.lr_no);
                      return url ? (
                        <a href={url} target="_blank" rel="noopener noreferrer">
                          <Button variant="outline" size="sm" className="h-6 text-xs px-2" data-testid="dispatch-track-btn">
                            <ExternalLink className="w-3 h-3 mr-1" /> Track
                          </Button>
                        </a>
                      ) : null;
                    })()}
                    {supportsLiveTracking(order.dispatch?.courier_name || order.courier_name) && (
                      <CourierStatusDialog
                        orderId={id}
                        orderNumber={order.order_number}
                        courier={order.dispatch?.courier_name || order.courier_name}
                        docket={order.dispatch?.lr_no}
                        variant="button"
                      />
                    )}
                  </div>
                )}
                {order.dispatch?.porter_link && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-muted-foreground">Porter:</span>
                    <a href={order.dispatch.porter_link} target="_blank" rel="noopener noreferrer">
                      <Button variant="outline" size="sm" className="h-6 text-xs px-2" data-testid="dispatch-porter-track-btn">
                        <ExternalLink className="w-3 h-3 mr-1" /> Track
                      </Button>
                    </a>
                  </div>
                )}
                {order.dispatch.dispatch_slip_images?.length > 0 && (
                  <div className="pt-2">
                    <span className="text-muted-foreground text-xs uppercase font-medium">Dispatch Slip</span>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {order.dispatch.dispatch_slip_images.map((url, i) => {
                        // Courier-booked slips arrive as PDFs; an <img> renders
                        // those as a broken placeholder, so open them instead.
                        const full = `${process.env.REACT_APP_BACKEND_URL}${url}`;
                        const isPdf = String(url).toLowerCase().endsWith(".pdf");
                        return isPdf ? (
                          <a key={i} href={full} target="_blank" rel="noopener noreferrer"
                             className="w-16 h-16 rounded border flex flex-col items-center justify-center gap-1 hover:bg-accent"
                             title={`Open slip ${i + 1} (PDF)`} data-testid={`slip-pdf-${i}`}>
                            <FileText className="w-6 h-6 text-red-600" />
                            <span className="text-[9px] font-medium text-muted-foreground">PDF</span>
                          </a>
                        ) : (
                          <button key={i} className="w-16 h-16 rounded border overflow-hidden" onClick={() => setPreviewImage(full)}>
                            <img src={full} alt={`Slip ${i + 1}`} className="w-full h-full object-cover" />
                          </button>
                        );
                      })}
                    </div>
                    {["admin", "telecaller", "packaging", "dispatch"].includes(user?.role) && (
                      <Button variant="outline" size="sm" className="mt-2" onClick={shareDispatchSlip} data-testid="share-dispatch-slip-btn">
                        <Share2 className="w-4 h-4 mr-1 text-blue-600" /> Share Slip
                      </Button>
                    )}
                  </div>
                )}
                {/* Porter with link but no slip images: share tracking link */}
                {order.dispatch?.porter_link && !order.dispatch?.dispatch_slip_images?.length && ["admin", "telecaller", "packaging", "dispatch"].includes(user?.role) && (
                  <div className="pt-2">
                    <Button variant="outline" size="sm" onClick={() => {
                      const link = order.dispatch.porter_link;
                      if (navigator.share) {
                        navigator.share({ title: `Porter Tracking - ${order.order_number}`, url: link }).catch(() => {});
                      } else {
                        copyToClipboard(link, "Porter tracking link");
                      }
                    }} data-testid="share-porter-link-btn">
                      <Share2 className="w-4 h-4 mr-1 text-blue-600" /> Share Tracking Link
                    </Button>
                  </div>
                )}
              </>
            ) : <p className="text-muted-foreground">Not dispatched yet.</p>}
          </CardContent>
        </Card>
      </div>

      {order.remark && (
        <Card>
          <CardContent className="pt-6"><p className="text-sm"><span className="font-medium">Remarks:</span> {order.remark}</p></CardContent>
        </Card>
      )}

      {/* Formulation Dialog */}
      <Dialog open={showFormulation} onOpenChange={handleFormulationOpenChange}>
        <DialogContent className={`w-[95vw] max-h-[90vh] overflow-y-auto ${showHistoryPanel ? "max-w-2xl lg:max-w-5xl" : "max-w-2xl"}`}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 flex-wrap pr-8">
              Edit Formulations
              <Button variant={showHistoryPanel ? "default" : "ghost"} size="sm" onClick={toggleHistoryPanel} data-testid="formulation-history-in-edit">
                <History className="w-4 h-4 mr-1" /> {showHistoryPanel ? "Hide History" : "History"}
              </Button>
            </DialogTitle>
            <DialogDescription>
              Set formulations for order items and free samples.{showHistoryPanel ? " Copy from past formulations alongside." : ""}
            </DialogDescription>
          </DialogHeader>
          {["admin", "packaging"].includes(user?.role) && order.purpose && (
            <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Purpose: </span>
              <span className="font-medium">{order.purpose}</span>
            </div>
          )}
          <div className="flex flex-col lg:flex-row gap-4">
            {/* Edit form */}
            <div className={`space-y-4 ${showHistoryPanel ? "lg:w-1/2 lg:max-h-[60vh] lg:overflow-y-auto lg:pr-2" : "w-full"}`}>
            {formulationItems.map((item, i) => (
              <div key={i} className="space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <Label className="text-sm font-medium">{item.product_name}</Label>
                  {item.description && <span className="text-xs text-muted-foreground">— {item.description}</span>}
                  <span className="text-xs text-muted-foreground">Qty: {item.qty} {item.unit}</span>
                  {item.amount > 0 && <span className="text-xs text-muted-foreground">Amt: {"\u20B9"}{item.amount}{item.gst_applicable ? " (excl. GST)" : ""}</span>}
                </div>
                <Textarea value={item.formulation} onChange={(e) => {
                  const updated = [...formulationItems];
                  updated[i] = { ...updated[i], formulation: e.target.value };
                  setFormulationItems(updated);
                }} placeholder="Enter formulation..." className="min-h-[80px]" data-testid={`formulation-input-${i}`} />
                {stockLink?.enabled && stockLink?.flow_v2 && (
                  <FormulationChips productName={item.product_name} text={item.formulation}
                    qty={item.qty} unit={item.unit} canTeach={isAdmin} />
                )}
                {stockLink?.enabled && !stockLink?.flow_v2 && (
                  <StockCans
                    orderId={id}
                    lineIndex={i}
                    productName={item.product_name}
                    formulationText={item.formulation}
                    lineQty={item.qty}
                    lineUnit={item.unit}
                    rows={order?.items?.[i]?.formulation_cans || []}
                    stock={stockLink}
                    takes={stockTakes}
                    onChanged={loadOrder}
                  />
                )}
              </div>
            ))}
            {formulationFreeSamples.length > 0 && (
              <>
                <Separator />
                <Label className="text-sm font-medium text-muted-foreground">Free Samples</Label>
                {formulationFreeSamples.map((sample, i) => (
                  <div key={`fs-${i}`} className="space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      <Label className="text-sm font-medium">{sample.item_name}</Label>
                      {sample.description && <span className="text-xs text-muted-foreground">{sample.description}</span>}
                      <Badge variant="outline" className="text-xs">Free Sample</Badge>
                    </div>
                    <Textarea value={sample.formulation} onChange={(e) => {
                      const updated = [...formulationFreeSamples];
                      updated[i] = { ...updated[i], formulation: e.target.value };
                      setFormulationFreeSamples(updated);
                    }} placeholder="Enter formulation for free sample..." className="min-h-[80px]" data-testid={`fs-formulation-input-${i}`} />
                  </div>
                ))}
              </>
            )}
            </div>

            {/* History side panel */}
            {showHistoryPanel && (
              <div className="lg:w-1/2 border-t pt-3 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4 lg:max-h-[60vh] lg:overflow-y-auto">
                <p className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                  <History className="w-4 h-4" /> Past Formulations
                </p>
                {historyLoading ? (
                  <p className="text-sm text-muted-foreground py-4">Loading…</p>
                ) : formulationHistory.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4">No past formulations for this customer.</p>
                ) : (
                  <div className="space-y-3">
                    {formulationHistory.map((h, i) => (
                      <div key={i} className="border rounded-lg p-3 space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="font-medium text-sm">{h.order_number}</span>
                          <span className="text-xs text-muted-foreground">{new Date(h.created_at).toLocaleDateString("en-IN")}</span>
                        </div>
                        {h.items?.filter(it => it.formulation).map((it, j) => (
                          <div key={j} className="border-l-2 border-amber-400 pl-3">
                            <div className="flex items-start justify-between gap-2">
                              {/* Same fields the editor shows for the current order */}
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <span className="text-sm font-medium">{it.product_name}</span>
                                {it.description && <span className="text-xs text-muted-foreground">— {it.description}</span>}
                                <span className="text-xs text-muted-foreground">Qty: {it.qty} {it.unit}</span>
                                {it.amount > 0 && (
                                  <span className="text-xs text-muted-foreground">
                                    Amt: {"₹"}{it.amount}{h.gst_applicable ? " (excl. GST)" : ""}
                                  </span>
                                )}
                              </div>
                              <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => copyToClipboard(it.formulation, "Formulation")} title="Copy formulation">
                                <ClipboardCopy className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                            <p className="text-xs text-amber-600 whitespace-pre-wrap select-text">{it.formulation}</p>
                          </div>
                        ))}
                        {h.free_samples?.filter(s => s.formulation).map((s, j) => (
                          <div key={`fs-${j}`} className="border-l-2 border-emerald-500 pl-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <span className="text-sm font-medium">{s.item_name}</span>
                                <Badge variant="outline" className="text-[9px] px-1 py-0 h-4">Free sample</Badge>
                                {s.description && <span className="text-xs text-muted-foreground">— {s.description}</span>}
                              </div>
                              <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => copyToClipboard(s.formulation, "Formulation")} title="Copy formulation">
                                <ClipboardCopy className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                            <p className="text-xs text-amber-600 whitespace-pre-wrap select-text">{s.formulation}</p>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleFormulationOpenChange(false)}>Cancel</Button>
            <Button onClick={saveFormulation} disabled={saving}>{saving ? "Saving..." : "Save Formulations"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Packaging Dialog - Simplified */}
      <Dialog open={showPackaging} onOpenChange={handlePackagingOpenChange}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Update Packaging</DialogTitle></DialogHeader>
          <PackagingForm order={order} staffList={packagingStaff} onSave={savePackaging} onCancel={() => handlePackagingOpenChange(false)} saving={saving} onDirtyChange={setPackagingDirty} />
        </DialogContent>
      </Dialog>

      {/* Un-dispatch: three explicit warnings before the call is made */}
      <Dialog open={undispatchStep > 0} onOpenChange={(o) => { if (!o && !undispatching) setUndispatchStep(0); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              Un-dispatch {order?.order_number} — warning {undispatchStep} of 3
            </DialogTitle>
          </DialogHeader>
          <div className="text-sm space-y-2">
            {undispatchStep === 1 && (
              <p>This order is marked <b>dispatched</b>. Un-dispatching moves it back to
              <b> Packaging</b> and clears the dispatch record (LR/docket, slip links) from
              the order. The cleared record is archived, not deleted.</p>
            )}
            {undispatchStep === 2 && (
              <p>If a courier shipment was actually booked (Amazon, DTDC, India Post), this
              does <b>NOT cancel the booking</b> — the courier may still pick up and bill it.
              Cancel with the courier separately if a real consignment exists.
              If the parcel <b>came back (RTO)</b>, close this and use <b>RTO received, book again</b> instead.</p>
            )}
            {undispatchStep === 3 && (
              <p>Final confirmation: the order leaves dispatch reports and reappears in the
              packaging queue. This is meant only for a dispatch marked <b>by mistake</b>.
              Proceed?</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={undispatching}
                    onClick={() => setUndispatchStep(0)}>Cancel</Button>
            {undispatchStep < 3 ? (
              <Button variant="destructive" onClick={() => setUndispatchStep(undispatchStep + 1)}
                      data-testid={`undispatch-warn-${undispatchStep}`}>
                I understand — continue
              </Button>
            ) : (
              <Button variant="destructive" onClick={doUndispatch} disabled={undispatching}
                      data-testid="undispatch-confirm">
                {undispatching ? "Reverting…" : "Un-dispatch now"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dispatch Dialog */}
      <Dialog open={showDispatch} onOpenChange={setShowDispatch}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Dispatch Order</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><Label>Dispatch Type</Label>
              <Select value={dispatchData.dispatch_type} onValueChange={(v) => { setDispatchData({ ...dispatchData, dispatch_type: v }); setLrValidationError(""); }}>
                <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
                <SelectContent><SelectItem value="courier">Courier</SelectItem><SelectItem value="transport">Transport</SelectItem><SelectItem value="porter">Porter</SelectItem><SelectItem value="self_arranged">Self-Arranged</SelectItem><SelectItem value="office_collection">Office Collection</SelectItem></SelectContent>
              </Select>
            </div>
            {dispatchData.dispatch_type === "courier" && (
              <div><Label>Courier <span className="text-red-500">*</span></Label>
                <CourierSelect value={dispatchData.courier_name} onChange={(v) => { setDispatchData({ ...dispatchData, courier_name: v }); setLrValidationError(""); }} />
              </div>
            )}
            {dispatchData.dispatch_type === "transport" && (
              <div><Label>Transporter</Label><Input value={dispatchData.transporter_name} onChange={(e) => setDispatchData({ ...dispatchData, transporter_name: e.target.value })} /></div>
            )}
            {(dispatchData.dispatch_type === "courier" || dispatchData.dispatch_type === "transport") && (
              <>
                <div>
                  <Label>LR / Tracking No. {dispatchData.dispatch_type === "courier" && isOtherCourier(dispatchData.courier_name) ? null : <span className="text-red-500">*</span>}</Label>
                  <Input
                    value={dispatchData.lr_no}
                    onChange={(e) => { setDispatchData({ ...dispatchData, lr_no: e.target.value }); setLrValidationError(""); }}
                    data-testid="dispatch-lr-input"
                    className={lrValidationError ? "border-red-500" : ""}
                    placeholder={dispatchData.dispatch_type === "courier" && dispatchData.courier_name
                      ? `Format: ${(COURIER_LR_PATTERNS[dispatchData.courier_name]?.label || "Enter tracking number")}`
                      : "LR / Docket No."}
                  />
                  {lrValidationError && <p className="text-xs text-red-500 mt-1" data-testid="lr-validation-error">{lrValidationError}</p>}
                </div>
                <div>
                  <Label className="mb-2 block">Courier / Transport Slip</Label>
                  <SlipScanner
                    onBarcodeDetected={(code) => { setDispatchData(prev => ({ ...prev, lr_no: code })); setLrValidationError(""); }}
                    slipImages={dispatchSlipImages}
                    onSlipImagesChange={setDispatchSlipImages}
                  />
                </div>
              </>
            )}
            {dispatchData.dispatch_type === "porter" && (
              <div>
                <Label>Porter Tracking Link / Message</Label>
                <Textarea
                  value={porterPasteText}
                  onChange={(e) => {
                    const text = e.target.value;
                    setPorterPasteText(text);
                    const link = extractPorterLink(text);
                    setDispatchData(prev => ({ ...prev, porter_link: link || "" }));
                  }}
                  placeholder="Paste Porter message or tracking link here..."
                  className="min-h-[80px]"
                  data-testid="porter-link-input"
                />
                {dispatchData.porter_link && (
                  <p className="text-xs text-green-600 mt-1 flex items-center gap-1" data-testid="porter-link-extracted">
                    <ExternalLink className="w-3 h-3" /> Extracted: <a href={dispatchData.porter_link} target="_blank" rel="noopener noreferrer" className="underline truncate max-w-[300px]">{dispatchData.porter_link}</a>
                  </p>
                )}
                {porterPasteText && !dispatchData.porter_link && (
                  <p className="text-xs text-amber-600 mt-1">No porter.in link found in pasted text</p>
                )}
              </div>
            )}
            {["self_arranged", "office_collection"].includes(dispatchData.dispatch_type) && (
              <p className="text-sm text-muted-foreground p-3 rounded bg-secondary">
                No LR number or courier details required. Click dispatch to mark as dispatched.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDispatch(false)}>Cancel</Button>
            <Button onClick={saveDispatch} disabled={saving} data-testid="confirm-dispatch-btn">{saving ? "Dispatching..." : "Dispatch"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Make PI/Quotation Dialog */}
      <Dialog open={showMakePiDialog} onOpenChange={setShowMakePiDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Make PI / Quotation</DialogTitle>
            <DialogDescription>
              Create a Proforma Invoice or Quotation copy of this order. Chemical formulation columns will not be included.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label>Document Type</Label>
              <Select value={piGstApplicable ? "gst" : "nongst"} onValueChange={(v) => setPiGstApplicable(v === "gst")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="gst">GST (Proforma Invoice)</SelectItem>
                  <SelectItem value="nongst">Non-GST (Quotation)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-1">
              <Label>PI / Quotation Date</Label>
              <Input
                type="date"
                value={piDate}
                onChange={(e) => setPiDate(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">This sets the date printed on the PI, with no impact on the original order details.</p>
            </div>

            <div className="flex items-center gap-2 py-1">
              <Checkbox
                id="makePiShowRate"
                checked={piShowRate}
                onCheckedChange={setPiShowRate}
              />
              <Label htmlFor="makePiShowRate" className="cursor-pointer text-sm font-medium">
                Show Rate in PDF
              </Label>
            </div>
          </div>
          <DialogFooter className="flex gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setShowMakePiDialog(false)} disabled={generatingPi}>
              Cancel
            </Button>
            <Button variant="outline" className="border-green-600 text-green-600 hover:bg-green-50 hover:text-green-700" onClick={handleMakePiShare} disabled={generatingPi}>
              {generatingPi ? "Generating..." : "Share via WhatsApp"}
            </Button>
            <Button onClick={handleMakePiDownload} disabled={generatingPi}>
              {generatingPi ? "Generating..." : "Download PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Dialog */}
      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete Order</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground mb-2">Type <span className="font-bold text-foreground">{order.order_number}</span> to confirm deletion. This action is permanent.</p>
          <Input value={deleteConfirmText} onChange={(e) => setDeleteConfirmText(e.target.value)} placeholder={order.order_number} data-testid="delete-confirm-input" />
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowDeleteConfirm(false); setDeleteConfirmText(""); }}>Cancel</Button>
            <Button variant="destructive" onClick={deleteOrder} disabled={deleteConfirmText !== order.order_number} data-testid="confirm-delete-order">Delete Permanently</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Formulation History Dialog */}
      <Dialog open={showHistory} onOpenChange={setShowHistory}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Formulation History</DialogTitle></DialogHeader>
          {formulationHistory.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">No formulation history found.</p>
          ) : (
            <div className="space-y-4">
              {formulationHistory.map((h, i) => (
                <div key={i} className="border rounded-lg p-3 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-medium text-sm">{h.order_number}</span>
                    <span className="text-xs text-muted-foreground">{new Date(h.created_at).toLocaleDateString("en-IN")}</span>
                  </div>
                  {h.items?.filter(it => it.formulation).map((it, j) => (
                    <div key={j} className="border-l-2 border-amber-400 pl-3">
                      <p className="text-sm">{it.product_name} ({it.qty} {it.unit})</p>
                      <p className="text-xs text-amber-600">{it.formulation}</p>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Image Preview Modal */}
      <Dialog open={!!previewImage} onOpenChange={() => setPreviewImage(null)}>
        <DialogContent className="max-w-3xl p-2">
          <DialogHeader><DialogTitle className="sr-only">Image Preview</DialogTitle></DialogHeader>
          {previewImage && <img src={previewImage} alt="Preview" className="w-full h-auto rounded-lg max-h-[80vh] object-contain" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PaymentSection({ order, user, canEditPayment, isDispatched, isAdmin, orderId, onReload, setPreviewImage }) {
  const [editing, setEditing] = useState(false);
  const [payStatus, setPayStatus] = useState(order.payment_status || "unpaid");
  const [modeOfPayment, setModeOfPayment] = useState(order.mode_of_payment || "");
  const [paymentModeDetails, setPaymentModeDetails] = useState(order.payment_mode_details || "");
  const [amountPaid, setAmountPaid] = useState(order.amount_paid || 0);
  const [screenshots, setScreenshots] = useState(order.payment_screenshots || []);
  const [splitRows, setSplitRows] = useState(order.payments?.length ? order.payments.map(r => ({ ...r, amount: String(r.amount) })) : blankSplitRows());
  const [saving, setSaving] = useState(false);

  const PAYMENT_MODES = ["Cash", "Online", "Other", SPLIT_MODE];
  const isSplit = modeOfPayment === SPLIT_MODE;
  const grandTotal = order.grand_total || 0;
  const balanceAmount = payStatus === "full" ? 0 : payStatus === "partial" ? Math.max(0, grandTotal - amountPaid) : grandTotal;

  const handleScreenshotUpload = async (e) => {
    const files = e.target.files;
    if (!files?.length) return;
    for (const file of files) {
      const compressed = await compressImage(file);
      const formData = new FormData();
      formData.append("file", compressed);
      try {
        const res = await api.post("/upload", formData, { headers: { "Content-Type": "multipart/form-data" } });
        setScreenshots(prev => [...prev, res.data.url]);
      } catch { toast.error("Upload failed"); }
    }
    e.target.value = "";
  };

  const savePayment = async () => {
    if (isSplit && splitTotal(splitRows) <= 0) return toast.error("Enter the amount of each payment received");
    setSaving(true);
    try {
      await api.put(`/orders/${orderId}`, {
        payment_status: isSplit ? splitStatus(splitRows, grandTotal) : payStatus,
        payments: isSplit ? splitRows.filter(r => parseFloat(r.amount) > 0) : [],
        mode_of_payment: modeOfPayment,
        payment_mode_details: paymentModeDetails,
        amount_paid: isSplit ? splitTotal(splitRows) : (payStatus === "full" ? grandTotal : amountPaid),
        balance_amount: balanceAmount,
        payment_screenshots: screenshots,
      });
      toast.success("Payment details updated");
      setEditing(false);
      onReload();
    } catch (err) { toast.error(err.response?.data?.detail || "Failed to update"); }
    finally { setSaving(false); }
  };

  if (editing) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Edit Payment Details</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <Label className="text-sm">Payment Status</Label>
              <Select value={isSplit ? splitStatus(splitRows, grandTotal) : payStatus} onValueChange={setPayStatus} disabled={isSplit}>
                <SelectTrigger data-testid="edit-pay-status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unpaid">Unpaid</SelectItem>
                  <SelectItem value="partial">Partial</SelectItem>
                  <SelectItem value="full">Full</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-sm">Mode of Payment</Label>
              <Select value={modeOfPayment} onValueChange={setModeOfPayment}>
                <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{PAYMENT_MODES.map(m => <SelectItem key={m} value={m}>{m === SPLIT_MODE ? SPLIT_LABEL : m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {modeOfPayment === "Other" && (
              <div><Label className="text-sm">Payment Details</Label><Input value={paymentModeDetails} onChange={e => setPaymentModeDetails(e.target.value)} /></div>
            )}
          </div>
          {isSplit && <SplitPayments rows={splitRows} onChange={setSplitRows} grandTotal={grandTotal} />}
          {!isSplit && payStatus === "partial" && (
            <div className="grid grid-cols-2 gap-4">
              <div><Label className="text-sm">Amount Paid</Label><Input type="number" value={amountPaid || ""} onChange={e => setAmountPaid(+e.target.value)} data-testid="edit-pay-amount" /></div>
              <div><Label className="text-sm">Balance</Label><Input type="number" value={balanceAmount} readOnly className="bg-muted" /></div>
            </div>
          )}
          <ImageDropPaste testId="pay-screenshot-drop" onFiles={files => handleScreenshotUpload({ target: { files, value: "" } })}>
            <Label className="text-sm">Payment Screenshots</Label>
            <div className="flex flex-wrap gap-2 mt-1">
              <label className="cursor-pointer inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90">
                Gallery / Files
                <input type="file" multiple accept="image/*" onChange={handleScreenshotUpload} className="hidden" data-testid="pay-screenshot-input" />
              </label>
              <label className="cursor-pointer inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-medium bg-secondary text-secondary-foreground hover:bg-secondary/80">
                Camera
                <input type="file" accept="image/*" capture="environment" onChange={handleScreenshotUpload} className="hidden" data-testid="pay-screenshot-camera" />
              </label>
            </div>
            {screenshots.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {screenshots.map((url, i) => (
                  <div key={i} className="relative w-16 h-16 rounded border overflow-hidden group">
                    <img src={`${process.env.REACT_APP_BACKEND_URL}${url}`} alt="" className="w-full h-full object-cover" />
                    <button className="absolute inset-0 bg-red-500/80 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
                      onClick={() => setScreenshots(prev => prev.filter((_, j) => j !== i))}>
                      <X className="w-4 h-4 text-white" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </ImageDropPaste>
          <div className="flex justify-end">
            <Button onClick={savePayment} disabled={saving} data-testid="save-payment-btn">{saving ? "Saving..." : "Save Payment"}</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">Payment Details</CardTitle>
          {canEditPayment && (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)} data-testid="edit-payment-btn"><Edit className="w-4 h-4 mr-1" /> Edit</Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex justify-between"><span className="text-sm text-muted-foreground">Status</span><Badge variant="outline">{order.payment_status}</Badge></div>
        {order.payments?.length > 0 ? (
          <div className="space-y-1" data-testid="split-payments-view">
            <span className="text-sm text-muted-foreground">Payments (split)</span>
            {order.payments.map((p, i) => (
              <div key={i} className="flex justify-between text-sm pl-3">
                <span>{p.mode}{p.note ? <span className="text-muted-foreground"> · {p.note}</span> : ""}</span>
                <span className="font-mono">{"₹"}{Number(p.amount).toLocaleString("en-IN")}</span>
              </div>
            ))}
          </div>
        ) : order.mode_of_payment && <div className="flex justify-between"><span className="text-sm text-muted-foreground">Mode</span><span className="text-sm">{order.mode_of_payment}{order.payment_mode_details ? ` (${order.payment_mode_details})` : ""}</span></div>}
        {order.amount_paid > 0 && <div className="flex justify-between"><span className="text-sm text-muted-foreground">Amount Paid</span><span className="text-sm font-mono">{"\u20B9"}{order.amount_paid}</span></div>}
        {order.balance_amount > 0 && <div className="flex justify-between"><span className="text-sm text-muted-foreground">Balance</span><span className="text-sm font-mono text-red-500">{"\u20B9"}{order.balance_amount}</span></div>}
        {order.payment_screenshots?.length > 0 && (
          <div>
            <p className="text-sm font-medium mb-2">Payment Proof</p>
            <div className="flex flex-wrap gap-2" data-testid="payment-proof-images">
              {order.payment_screenshots.map((url, i) => (
                <div key={i} className="relative w-20 h-20 rounded-lg border overflow-hidden group">
                  <button className="w-full h-full" onClick={() => setPreviewImage(`${process.env.REACT_APP_BACKEND_URL}${url}`)}>
                    <img src={`${process.env.REACT_APP_BACKEND_URL}${url}`} alt={`Payment proof ${i + 1}`} className="w-full h-full object-cover" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function PackagingForm({ order, staffList, onSave, onCancel, saving, onDirtyChange }) {
  const { user: formUser } = useAuth();
  const canPickNames = formUser?.role === "admin";     // everyone else: names come from My Work only
  const [itemPackedBy, setItemPackedBy] = useState(order.packaging?.item_packed_by || []);
  const [boxPackedBy, setBoxPackedBy] = useState(order.packaging?.box_packed_by || []);
  const [checkedBy, setCheckedBy] = useState(order.packaging?.checked_by || []);
  // Live names from the My Work tracker; merged in so nobody selects by hand.
  const [trackedBy, setTrackedBy] = useState({ item_packed_by: [], box_packed_by: [], checked_by: [] });
  useEffect(() => {
    let alive = true;
    api.get(`/work/packed-by/${order.id}`).then(r => {
      if (!alive) return;
      const t = r.data || {};
      setTrackedBy({ item_packed_by: t.item_packed_by || [], box_packed_by: t.box_packed_by || [], checked_by: t.checked_by || [] });
      const merge = (cur, add) => [...cur, ...(add || []).filter(n => !cur.includes(n))];
      const now = listsRef.current;
      const next = [merge(now.itemPackedBy, t.item_packed_by), merge(now.boxPackedBy, t.box_packed_by), merge(now.checkedBy, t.checked_by)];
      if (next[0].length === now.itemPackedBy.length && next[1].length === now.boxPackedBy.length && next[2].length === now.checkedBy.length) return;
      autoFill.current = true;      // not a user edit: must not raise the unsaved-changes warning
      setItemPackedBy(next[0]); setBoxPackedBy(next[1]); setCheckedBy(next[2]);
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);
  const autoFill = useRef(false);
  const listsRef = useRef({ itemPackedBy, boxPackedBy, checkedBy });
  listsRef.current = { itemPackedBy, boxPackedBy, checkedBy };
  const [itemImages, setItemImages] = useState(order.packaging?.item_images || {});
  const [orderImages, setOrderImages] = useState(order.packaging?.order_images || []);
  const [packedBoxImages, setPackedBoxImages] = useState(order.packaging?.packed_box_images || []);
  const [weightKg, setWeightKg] = useState(order.packaging?.weight_kg || "");
  const [numBoxes, setNumBoxes] = useState(order.packaging?.num_boxes || "1");
  const [uploading, setUploading] = useState(false);

  // Report unsaved changes to the parent so it can warn before an accidental close.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    if (autoFill.current) { autoFill.current = false; return; }
    onDirtyChange?.(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemPackedBy, boxPackedBy, checkedBy, itemImages, orderImages, packedBoxImages, weightKg, numBoxes]);

  const toggleStaff = (list, setList, name) => {
    setList(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]);
  };

  const uploadImage = async (file, target, itemKey) => {
    setUploading(true);
    try {
      const url = await uploadPhoto(file);      // compressed, retried on a weak connection
      if (target === "item" && itemKey) {
        setItemImages(prev => ({ ...prev, [itemKey]: [...(prev[itemKey] || []), url] }));
      } else if (target === "order") {
        setOrderImages(prev => [...prev, url]);
      } else if (target === "packed_box") {
        setPackedBoxImages(prev => [...prev, url]);
      }
    } catch { toast.error("Upload failed"); }
    finally { setUploading(false); }
  };

  const removeImage = (target, url, itemKey) => {
    if (target === "item" && itemKey) {
      setItemImages(prev => ({ ...prev, [itemKey]: (prev[itemKey] || []).filter(u => u !== url) }));
    } else if (target === "order") {
      setOrderImages(prev => prev.filter(u => u !== url));
    } else if (target === "packed_box") {
      setPackedBoxImages(prev => prev.filter(u => u !== url));
    }
  };

  const backendUrl = process.env.REACT_APP_BACKEND_URL;

  return (
    <div className="space-y-4">
      {/* Weight & number of boxes */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-sm">
            Weight (KG){order.shipping_method === "courier" && <span className="text-red-500"> *</span>}
          </Label>
          <Input type="number" step="0.001" min="0" value={weightKg} onChange={e => setWeightKg(e.target.value)} placeholder="Total weight of all boxes" data-testid="od-pkg-weight" />
        </div>
        <div>
          <Label className="text-sm">No. of Boxes</Label>
          <Input type="number" min="1" step="1" value={numBoxes} onChange={e => setNumBoxes(e.target.value)} placeholder="1" data-testid="od-pkg-boxes" />
        </div>
      </div>

      <Separator />

      {/* Staff Selection - filled by the My Work tracker; tap only to correct */}
      {Object.values(trackedBy).some(v => v.length > 0) && (
        <p className="text-xs text-emerald-700 dark:text-emerald-400">
          Names are filled automatically from My Work (PIN). They cannot be selected here.
        </p>
      )}
      {[["Item Packed By", itemPackedBy, setItemPackedBy, "item_packed_by"], ["Box Packed By", boxPackedBy, setBoxPackedBy, "box_packed_by"], ["Checked By", checkedBy, setCheckedBy, "checked_by"]].map(([label, list, setter, field]) => (
        <div key={label}>
          <Label className="text-sm">{label}
            {trackedBy[field]?.length > 0 && <span className="ml-2 text-xs font-normal text-emerald-700 dark:text-emerald-400">from My Work: {trackedBy[field].join(", ")}</span>}
          </Label>
          {canPickNames ? (
            <div className="flex flex-wrap gap-2 mt-1">
              {staffList.map(s => (
                <Button key={s.id} variant={list.includes(s.name) ? "default" : "outline"} size="sm" onClick={() => toggleStaff(list, setter, s.name)}>
                  {s.name}
                </Button>
              ))}
              <p className="w-full text-[11px] text-muted-foreground">Admin override. Staff cannot pick names.</p>
            </div>
          ) : (
            <p className="mt-1 text-sm font-medium">
              {list.length > 0 ? list.join(", ")
                : <span className="text-amber-600 font-normal">Not started in My Work yet. Start this step there with your PIN.</span>}
            </p>
          )}
        </div>
      ))}

      <Separator />

      {/* Image Upload Section */}
      <div className="space-y-4">
        <Label className="text-sm font-medium">Packaging Images</Label>

        {/* Item Images */}
        {order.items?.map((item, idx) => {
          const itemKey = `${item.product_name}__${idx}`;
          return (
          <div key={itemKey}>
            <Label className="text-xs font-medium text-muted-foreground uppercase">{item.product_name}</Label>
            <div className="flex flex-wrap gap-2 mt-1">
              {(itemImages[itemKey] || []).map((url, i) => (
                <div key={i} className="relative w-16 h-16 rounded-lg border overflow-hidden group">
                  <img src={`${backendUrl}${url}`} alt="" className="w-full h-full object-cover" />
                  <button className="absolute top-0 right-0 bg-red-500 text-white rounded-bl-lg p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={() => removeImage("item", url, itemKey)}><X className="w-3 h-3" /></button>
                </div>
              ))}
              <label className="w-16 h-16 rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer hover:bg-accent transition-colors">
                <Upload className="w-3 h-3 text-muted-foreground" />
                <span className="text-[10px] text-muted-foreground">Files</span>
                <input type="file" accept="image/*" className="sr-only" disabled={uploading}
                  onChange={e => { if (e.target.files[0]) uploadImage(e.target.files[0], "item", itemKey); e.target.value = ""; }} />
              </label>
              <label className="w-16 h-16 rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer hover:bg-accent transition-colors bg-secondary/30">
                <Upload className="w-3 h-3 text-muted-foreground" />
                <span className="text-[10px] text-muted-foreground">Camera</span>
                <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={uploading}
                  onChange={e => { if (e.target.files[0]) uploadImage(e.target.files[0], "item", itemKey); e.target.value = ""; }} />
              </label>
            </div>
          </div>
          );
        })}

        {/* Free Sample Images */}
        {order.free_samples?.filter(s => s.item_name)?.map((sample, idx) => {
          const sampleKey = `free_sample__${sample.item_name}__${idx}`;
          return (
          <div key={sampleKey}>
            <Label className="text-xs font-medium text-purple-600 uppercase">Free: {sample.item_name}</Label>
            <div className="flex flex-wrap gap-2 mt-1">
              {(itemImages[sampleKey] || []).map((url, i) => (
                <div key={i} className="relative w-16 h-16 rounded-lg border overflow-hidden group">
                  <img src={`${backendUrl}${url}`} alt="" className="w-full h-full object-cover" />
                  <button className="absolute top-0 right-0 bg-red-500 text-white rounded-bl-lg p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={() => removeImage("item", url, sampleKey)}><X className="w-3 h-3" /></button>
                </div>
              ))}
              <label className="w-16 h-16 rounded-lg border-2 border-dashed border-purple-300 flex flex-col items-center justify-center cursor-pointer hover:bg-purple-50 transition-colors">
                <Upload className="w-3 h-3 text-purple-400" />
                <span className="text-[10px] text-purple-400">Files</span>
                <input type="file" accept="image/*" className="sr-only" disabled={uploading}
                  onChange={e => { if (e.target.files[0]) uploadImage(e.target.files[0], "item", sampleKey); e.target.value = ""; }} />
              </label>
              <label className="w-16 h-16 rounded-lg border-2 border-dashed border-purple-300 flex flex-col items-center justify-center cursor-pointer hover:bg-purple-50 transition-colors bg-purple-50/30">
                <Upload className="w-3 h-3 text-purple-400" />
                <span className="text-[10px] text-purple-400">Camera</span>
                <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={uploading}
                  onChange={e => { if (e.target.files[0]) uploadImage(e.target.files[0], "item", sampleKey); e.target.value = ""; }} />
              </label>
            </div>
          </div>
          );
        })}

        {/* Order Images */}
        <div>
          <Label className="text-xs font-medium text-muted-foreground uppercase">Full Order Images</Label>
          <div className="flex flex-wrap gap-2 mt-1">
            {orderImages.map((url, i) => (
              <div key={i} className="relative w-16 h-16 rounded-lg border overflow-hidden group">
                <img src={`${backendUrl}${url}`} alt="" className="w-full h-full object-cover" />
                <button className="absolute top-0 right-0 bg-red-500 text-white rounded-bl-lg p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                  onClick={() => removeImage("order", url)}><X className="w-3 h-3" /></button>
              </div>
            ))}
            <label className="w-16 h-16 rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer hover:bg-accent transition-colors">
              <Upload className="w-3 h-3 text-muted-foreground" />
              <span className="text-[10px] text-muted-foreground">Files</span>
              <input type="file" accept="image/*" className="sr-only" disabled={uploading}
                onChange={e => { if (e.target.files[0]) uploadImage(e.target.files[0], "order"); e.target.value = ""; }} />
            </label>
            <label className="w-16 h-16 rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer hover:bg-accent transition-colors bg-secondary/30">
              <Upload className="w-3 h-3 text-muted-foreground" />
              <span className="text-[10px] text-muted-foreground">Camera</span>
              <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={uploading}
                onChange={e => { if (e.target.files[0]) uploadImage(e.target.files[0], "order"); e.target.value = ""; }} />
            </label>
          </div>
        </div>

        {/* Packed Box Images */}
        <div>
          <Label className="text-xs font-medium text-muted-foreground uppercase">Packed Box Images</Label>
          <div className="flex flex-wrap gap-2 mt-1">
            {packedBoxImages.map((url, i) => (
              <div key={i} className="relative w-16 h-16 rounded-lg border overflow-hidden group">
                <img src={`${backendUrl}${url}`} alt="" className="w-full h-full object-cover" />
                <button className="absolute top-0 right-0 bg-red-500 text-white rounded-bl-lg p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                  onClick={() => removeImage("packed_box", url)}><X className="w-3 h-3" /></button>
              </div>
            ))}
            <label className="w-16 h-16 rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer hover:bg-accent transition-colors">
              <Upload className="w-3 h-3 text-muted-foreground" />
              <span className="text-[10px] text-muted-foreground">Files</span>
              <input type="file" accept="image/*" className="sr-only" disabled={uploading}
                onChange={e => { if (e.target.files[0]) uploadImage(e.target.files[0], "packed_box"); e.target.value = ""; }} />
            </label>
            <label className="w-16 h-16 rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer hover:bg-accent transition-colors bg-secondary/30">
              <Upload className="w-3 h-3 text-muted-foreground" />
              <span className="text-[10px] text-muted-foreground">Camera</span>
              <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={uploading}
                onChange={e => { if (e.target.files[0]) uploadImage(e.target.files[0], "packed_box"); e.target.value = ""; }} />
            </label>
          </div>
        </div>
      </div>

      {uploading && <p className="text-xs text-muted-foreground">Uploading...</p>}

      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button onClick={() => {
          // Weight drives the courier charge, so flag improbable entries.
          const wt = parseFloat(weightKg);
          if (Number.isFinite(wt) && wt > 50 && !window.confirm(
            `The weight is ${wt} KG, which is unusually high.\n\n` +
            `Please confirm this is correct — it decides what the courier charges us.\n\n` +
            `OK to continue, Cancel to correct it.`
          )) return;
          onSave({
            item_packed_by: itemPackedBy, box_packed_by: boxPackedBy, checked_by: checkedBy,
            item_images: itemImages, order_images: orderImages, packed_box_images: packedBoxImages,
            weight_kg: String(weightKg).trim(), num_boxes: String(numBoxes).trim() || "1",
          });
        }} disabled={saving || uploading}>
          {saving ? "Saving..." : "Save Packaging"}
        </Button>
      </DialogFooter>
    </div>
  );
}

// ── Stock cans on a formulation line (additive; behind the stock-link flag) ──
// Fast entry: type oil / supplier / can code → Enter picks → type amount → Enter adds →
// ready for the next can; Enter on an empty box jumps to the next item. Cans of the
// line's own oil are ranked first, and the line's formulation text ("cit 2 20+ 2.5
// citrus tp") is read into ready-made can rows that can be added in one go.
const STOCK_UNIT_WORDS = { ml: "mL", l: "L", lt: "L", ltr: "L", lit: "L", litre: "L", liter: "L", kg: "kg", kgs: "kg", g: "g", gm: "g", gms: "g" };
function stockLineBase(qty, unit) {
  const u = String(unit || "").trim().toLowerCase();
  const q = Number(qty) || 0;
  if (u === "ml") return { lq: q / 1000 || null, mass: false };
  if (u === "l") return { lq: q || null, mass: false };
  if (u === "kg" || u === "kgs") return { lq: q || null, mass: true };
  if (u === "g" || u === "gm") return { lq: q / 1000 || null, mass: true };
  return { lq: null, mass: false };
}
function stockGuessUnit(n, line) {
  const big = line.mass ? "kg" : "L", small = line.mass ? "g" : "mL";
  if (line.lq) return n <= line.lq * 1.05 ? big : small;
  return n < 1 ? big : small;
}
// "500ml" / "1.5 L" / "2" → { n, unit|null }
function stockParseQty(s) {
  const m = String(s || "").trim().toLowerCase().match(/^(\d*\.?\d+)\s*([a-z]*)$/);
  if (!m) return { n: NaN, unit: null };
  return { n: Number(m[1]), unit: STOCK_UNIT_WORDS[m[2]] || null };
}

function StockCans({ orderId, lineIndex, productName, formulationText, lineQty, lineUnit, rows, stock, takes, onChanged }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [hl, setHl] = useState(0);
  const [picked, setPicked] = useState(null);
  const [qtyText, setQtyText] = useState("");
  const [unit, setUnit] = useState("");
  const [unitTouched, setUnitTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sugg, setSugg] = useState(null);          // { components, usual }
  const [review, setReview] = useState(null);      // [{on, canIdx, qty, unit, ...component}]
  const [takeFor, setTakeFor] = useState(null);    // row_id being subtracted
  const [tQty, setTQty] = useState(""); const [tUnit, setTUnit] = useState("kg");
  const [cam, setCam] = useState(false);
  const videoRef = useRef(null); const streamRef = useRef(null);
  const nameRef = useRef(null); const qtyRef = useRef(null);
  const seqRef = useRef(0); const doneQRef = useRef(null);   // query the shown results belong to
  const units = stock?.units || ["g", "kg", "mL", "L"];
  const canManage = !!stock?.can_manage;
  const line = stockLineBase(lineQty, lineUnit);
  const defaultUnit = line.mass ? "kg" : "L";

  const time = (iso) => { try { return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };

  // ── search (ranked by this line's oil on the server) ──
  const runSearch = (q) => {
    const seq = ++seqRef.current;
    const p = api.get("/stock/search", { params: { q: q.trim(), product: productName || "", text: formulationText || "" } })
      .then(r => { if (seq === seqRef.current) { setResults(r.data || []); setHl(0); doneQRef.current = q.trim(); } return r.data || []; })
      .catch(() => { if (seq === seqRef.current) setResults([]); return []; });
    return p;
  };
  const debRef = useRef(null);
  const onQuery = (v) => {
    setQuery(v); setPicked(null); setOpen(true);
    clearTimeout(debRef.current);
    debRef.current = setTimeout(() => runSearch(v), 120);
  };
  const choose = (c) => {
    if (!c) return;
    setPicked(c); setQuery(c.item_name || ""); setOpen(false); setResults([]);
    setTimeout(() => qtyRef.current?.focus(), 0);
  };
  const focusNextLine = () => {
    const nx = document.querySelector(`[data-can-input="${lineIndex + 1}"]`);
    if (nx) nx.focus();
  };
  const onNameKey = async (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHl(h => Math.min(h + 1, Math.max(results.length - 1, 0))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHl(h => Math.max(h - 1, 0)); }
    else if (e.key === "Escape") { setOpen(false); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (picked) { qtyRef.current?.focus(); return; }
      if (!query.trim()) { focusNextLine(); return; }
      clearTimeout(debRef.current);
      // make sure the list matches what was typed before picking from it
      const fresh = doneQRef.current === query.trim();
      const list = fresh ? results : await runSearch(query);
      if (!list.length) { toast.error("No can in stock matches that"); return; }
      choose(list[fresh ? Math.min(hl, list.length - 1) : 0]);
    }
  };
  const onQtyChange = (v) => {
    setQtyText(v);
    const { n, unit: u } = stockParseQty(v);
    if (u) { setUnit(u); setUnitTouched(true); }
    else if (!unitTouched && n > 0) setUnit(stockGuessUnit(n, line));
  };
  const resetEntry = () => { setPicked(null); setQuery(""); setQtyText(""); setUnit(""); setUnitTouched(false); setResults([]); };
  const addPicked = async () => {
    if (!picked) { nameRef.current?.focus(); return; }
    const { n, unit: u } = stockParseQty(qtyText);
    const qty = n > 0 ? n : 0;
    const un = u || unit || (qty ? stockGuessUnit(qty, line) : defaultUnit);
    setBusy(true);
    try {
      await api.post(`/orders/${orderId}/formulation/cans`, { line_index: lineIndex, tag: picked.tag, planned_qty: qty, planned_unit: un });
      toast.success(`${picked.item_name} added`);
      resetEntry(); onChanged && onChanged();
      setTimeout(() => nameRef.current?.focus(), 0);
    } catch (e) { toast.error(e.response?.data?.detail || "Could not add can"); }
    finally { setBusy(false); }
  };
  const onQtyKey = (e) => {
    if (e.key === "Enter") { e.preventDefault(); addPicked(); }
    else if (e.key === "Escape") { resetEntry(); nameRef.current?.focus(); }
  };

  // ── read the formulation text into can rows (debounced while typing) ──
  useEffect(() => {
    if (!canManage) return;
    const t = setTimeout(() => {
      api.post("/stock/suggest", { product_name: productName || "", formulation: formulationText || "", qty: Number(lineQty) || null, unit: lineUnit || "" })
        .then(r => setSugg(r.data)).catch(() => setSugg(null));
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formulationText, productName, canManage]);

  const linked = new Set(rows.map(r => r.item_name));
  const fromText = (sugg?.components || []).filter(c => c.item_name && c.cans?.length && !linked.has(c.item_name));
  const notInStock = (sugg?.components || []).filter(c => !c.item_name);
  const startReview = () => setReview(fromText.map(c => ({ ...c, on: true, canIdx: 0, qtyS: c.qty != null ? String(c.qty) : "", unitS: c.unit || defaultUnit })));
  const addReviewed = async (list) => {
    const todo = list.filter(c => c.on);
    if (!todo.length) return;
    setBusy(true);
    let ok = 0;
    for (const c of todo) {
      const can = c.cans[c.canIdx || 0];
      try {
        await api.post(`/orders/${orderId}/formulation/cans`, { line_index: lineIndex, tag: can.tag, planned_qty: Number(c.qtyS ?? c.qty) || 0, planned_unit: c.unitS || c.unit || defaultUnit });
        ok++;
      } catch (e) { toast.error(`${c.item_name}: ${e.response?.data?.detail || "could not add"}`); }
    }
    setBusy(false); setReview(null);
    if (ok) { toast.success(`${ok} can${ok > 1 ? "s" : ""} added`); onChanged && onChanged(); }
  };
  const pickUsual = async (itemName) => {
    const list = await runSearch(itemName);
    const c = list.find(x => x.item_name === itemName) || list[0];
    if (c) choose(c); else toast.error("None in stock");
  };

  // ── existing rows ──
  const removeRow = async (row) => {
    if (!window.confirm("Remove this can from the formulation?")) return;
    try { await api.delete(`/orders/${orderId}/formulation/cans/${row.row_id}`); toast.success("Removed"); onChanged && onChanged(); }
    catch (e) { toast.error(e.response?.data?.detail || "Could not remove"); }
  };
  const doTake = async (row) => {
    setBusy(true);
    try {
      await api.post(`/orders/${orderId}/formulation/cans/${row.row_id}/take`, { qty: Number(tQty) || 0, unit: tUnit });
      toast.success("Subtracted from stock"); setTakeFor(null); onChanged && onChanged();
    } catch (e) { toast.error(e.response?.data?.detail || "Subtraction failed"); }
    finally { setBusy(false); }
  };
  const pendingTake = rows.filter(r => !r.group_id && Number(r.planned_qty) > 0);
  const takeAll = async () => {
    const lines = pendingTake.map(r => `• ${r.item_name} (${r.tag}): ${r.planned_qty} ${r.planned_unit}`).join("\n");
    if (!window.confirm(`Subtract these planned amounts from stock?\n\n${lines}`)) return;
    setBusy(true);
    let ok = 0;
    for (const r of pendingTake) {
      try { await api.post(`/orders/${orderId}/formulation/cans/${r.row_id}/take`, { qty: Number(r.planned_qty), unit: r.planned_unit || defaultUnit }); ok++; }
      catch (e) { toast.error(`${r.item_name}: ${e.response?.data?.detail || "subtraction failed"}`); }
    }
    setBusy(false);
    if (ok) { toast.success(`Subtracted ${ok} can${ok > 1 ? "s" : ""}`); onChanged && onChanged(); }
  };
  const undo = async (row) => {
    if (!window.confirm("Undo this subtraction? The oil goes back into the can.")) return;
    try { await api.post(`/orders/${orderId}/formulation/cans/${row.row_id}/undo`); toast.success("Undone"); onChanged && onChanged(); }
    catch (e) { toast.error(e.response?.data?.detail || "Undo failed"); }
  };

  // optional camera scan via BarcodeDetector (graceful if unsupported)
  const camSupported = typeof window !== "undefined" && "BarcodeDetector" in window && navigator.mediaDevices?.getUserMedia;
  const stopCam = () => {
    setCam(false);
    if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
  };
  const startCam = async () => {
    if (!camSupported) return;
    setCam(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      const det = new window.BarcodeDetector({ formats: ["qr_code"] });
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await det.detect(videoRef.current);
          if (codes && codes[0]) {
            stopCam();
            const raw = codes[0].rawValue || "";
            try { const r = await api.get(`/stock/scan/${encodeURIComponent(raw)}`);
              if (!r.data.available) toast.error("That can is not in stock."); else choose(r.data);
            } catch (e) { toast.error(e.response?.data?.detail || "Can not found"); }
            return;
          }
        } catch {}
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch { toast.error("Camera unavailable"); stopCam(); }
  };
  useEffect(() => () => stopCam(), []); // cleanup on unmount

  // external takes (recorded in the stock app itself) for this line.
  // /oms/orders returns an array of orders, each with lines[].index + .taken[].
  const orders = Array.isArray(takes) ? takes : (takes?.rows || takes?.orders || []);
  const extTakes = [];
  orders.forEach(o => (o.lines || []).forEach(ln => {
    if (ln.index === lineIndex || (productName && ln.product_name === productName)) {
      (ln.taken || []).forEach(t => extTakes.push(t));
    }
  }));

  const fmtQ = (c) => c.qty != null ? `${c.qty} ${c.unit || ""}` : "amount?";

  return (
    <div className="mt-2 rounded-md border border-cyan-200 bg-cyan-50/40 dark:bg-cyan-950/10 p-2 space-y-2" data-testid={`stock-cans-${lineIndex}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-cyan-800 dark:text-cyan-300">Stock cans</span>
        {!canManage && <span className="text-[11px] text-muted-foreground">View only</span>}
        {canManage && pendingTake.length > 1 && (
          <Button type="button" size="sm" className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700" disabled={busy} onClick={takeAll} data-testid={`take-all-${lineIndex}`}>
            Subtract all planned ({pendingTake.length})
          </Button>
        )}
      </div>

      {/* cans read from the formulation text */}
      {canManage && fromText.length > 0 && !review && (
        <div className="rounded-md border border-violet-200 bg-violet-50/70 dark:bg-violet-950/20 p-1.5 text-[11px] flex items-center gap-2 flex-wrap" data-testid={`from-text-${lineIndex}`}>
          <span className="font-semibold text-violet-700 dark:text-violet-300">From formulation:</span>
          {fromText.map((c, k) => <span key={k} className="rounded bg-white/80 dark:bg-slate-900 border px-1.5 py-0.5">{c.item_name} · {fmtQ(c)}</span>)}
          <span className="ml-auto flex gap-1">
            <Button type="button" size="sm" className="h-6 text-[11px]" disabled={busy || fromText.some(c => c.qty == null)} onClick={() => addReviewed(fromText.map(c => ({ ...c, on: true, canIdx: 0 })))} data-testid={`add-from-text-${lineIndex}`}>Add all</Button>
            <Button type="button" variant="outline" size="sm" className="h-6 text-[11px]" onClick={startReview}>Review</Button>
          </span>
        </div>
      )}
      {canManage && notInStock.length > 0 && !review && (
        <div className="text-[10px] text-muted-foreground">Not in stock app: {notInStock.map(c => c.label).join(", ")}</div>
      )}
      {review && (
        <div className="rounded-md border border-violet-200 bg-white dark:bg-slate-900 p-2 space-y-1.5" data-testid={`review-${lineIndex}`}>
          {review.map((c, k) => (
            <div key={k} className="flex items-center gap-1.5 flex-wrap text-xs">
              <input type="checkbox" checked={c.on} onChange={e => setReview(rv => rv.map((x, j) => j === k ? { ...x, on: e.target.checked } : x))} />
              <span className="font-medium min-w-[90px]">{c.item_name}</span>
              <select className="h-7 rounded border bg-transparent px-1 text-[11px] max-w-[190px]" value={c.canIdx}
                onChange={e => setReview(rv => rv.map((x, j) => j === k ? { ...x, canIdx: Number(e.target.value) } : x))}>
                {c.cans.map((cn, ci) => <option key={cn.tag} value={ci}>{cn.supplier_code} · {cn.tag} · {cn.current_qty}{cn.base_unit}</option>)}
              </select>
              <input className="h-7 w-16 rounded border bg-transparent px-1 text-xs" inputMode="decimal" value={c.qtyS}
                onChange={e => setReview(rv => rv.map((x, j) => j === k ? { ...x, qtyS: e.target.value } : x))} />
              <select className="h-7 rounded border bg-transparent px-1 text-xs" value={c.unitS}
                onChange={e => setReview(rv => rv.map((x, j) => j === k ? { ...x, unitS: e.target.value } : x))}>
                {units.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
              {c.filled && <span className="text-[10px] text-muted-foreground">(rest of the line)</span>}
            </div>
          ))}
          <div className="flex gap-1.5 pt-1">
            <Button type="button" size="sm" className="h-7 text-xs" disabled={busy || !review.some(c => c.on)} onClick={() => addReviewed(review)}>Add {review.filter(c => c.on).length} cans</Button>
            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setReview(null)}>Cancel</Button>
          </div>
        </div>
      )}

      {/* existing rows */}
      {rows.length === 0 && !canManage && <div className="text-[11px] text-muted-foreground">No cans linked. Text formulation above still applies.</div>}
      {rows.map(row => {
        const taken = !!row.group_id;
        return (
          <div key={row.row_id} className="rounded-md border bg-white dark:bg-slate-900 px-2 py-1.5 text-xs" data-testid={`can-row-${row.row_id}`}>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold">{row.item_name}</span>
              {row.supplier_code && <Badge variant="outline" className="text-[10px]">{row.supplier_code}</Badge>}
              <span className="font-mono text-[11px] text-muted-foreground">{row.tag}</span>
              {!taken && row.planned_qty ? <span className="text-[11px]">· {row.planned_qty} {row.planned_unit || ""}</span> : null}
              {row.location && <span className="text-[11px] text-muted-foreground">📍 {row.location}</span>}
              <span className="text-[11px] text-muted-foreground">books {row.books_qty != null ? `${row.books_qty} ${row.base_unit || ""}` : "—"}</span>
              {taken ? <Badge className="bg-emerald-600 text-[10px]">Subtracted ✓</Badge> : null}
              <span className="ml-auto flex items-center gap-1">
                {taken ? (
                  stock?.can_undo
                    ? <Button type="button" variant="ghost" size="sm" className="h-6 text-[11px] text-amber-600" onClick={() => undo(row)}>Undo</Button>
                    : <span className="text-[10px] text-muted-foreground">Undo: admin only</span>
                ) : canManage && takeFor !== row.row_id ? (
                  <>
                    <Button type="button" size="sm" className="h-6 text-[11px] bg-emerald-600 hover:bg-emerald-700" onClick={() => { setTakeFor(row.row_id); setTQty(String(row.planned_qty || "")); setTUnit(row.planned_unit || defaultUnit); }} data-testid={`use-can-${row.row_id}`}>Used</Button>
                    <Button type="button" variant="ghost" size="sm" className="h-6 text-[11px] text-muted-foreground" onClick={() => removeRow(row)}>✕</Button>
                  </>
                ) : !canManage ? <span className="text-[10px] text-muted-foreground">Not yet used</span> : null}
              </span>
            </div>
            {taken && <div className="text-[11px] text-emerald-700 dark:text-emerald-400">Used {row.taken_qty} {row.taken_unit} · {row.taken_by} · {time(row.taken_at)}</div>}
            {!taken && canManage && takeFor === row.row_id && (
              <div className="flex items-end gap-1.5 flex-wrap mt-1">
                <div><div className="text-[10px] text-muted-foreground">Actual used</div>
                  <Input autoFocus value={tQty} onChange={e => setTQty(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && Number(tQty) > 0) { e.preventDefault(); doTake(row); } if (e.key === "Escape") setTakeFor(null); }} inputMode="decimal" className="h-7 w-20 text-xs" /></div>
                <select className="h-7 rounded border bg-transparent px-1 text-xs" value={tUnit} onChange={e => setTUnit(e.target.value)}>
                  {units.map(u => <option key={u} value={u}>{u}</option>)}
                </select>
                <Button type="button" size="sm" className="h-7 text-xs" disabled={busy || !(Number(tQty) > 0)} onClick={() => doTake(row)}>Subtract</Button>
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setTakeFor(null)}>Cancel</Button>
              </div>
            )}
          </div>
        );
      })}

      {/* external takes from the stock app */}
      {extTakes.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50/60 dark:bg-amber-950/10 p-1.5 text-[11px]">
          <span className="font-semibold text-amber-700">Also taken in stock app:</span>
          {extTakes.map((t, k) => <div key={k} className="text-muted-foreground">{t.item_name || ""} {t.qty}{t.unit} · {t.user_name || ""} · {time(t.timestamp)}</div>)}
        </div>
      )}

      {/* quick entry: name → Enter → amount → Enter → next can */}
      {canManage && (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Input ref={nameRef} value={query} data-can-input={lineIndex} data-testid={`can-input-${lineIndex}`}
                onChange={e => onQuery(e.target.value)}
                onFocus={() => { setOpen(true); if (!query.trim() && !picked) runSearch(""); }}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                onKeyDown={onNameKey}
                placeholder="Can: type oil, supplier or code…" className="h-8 text-xs" autoComplete="off" />
              {open && !picked && results.length > 0 && (
                <div className="absolute z-50 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-md border bg-white dark:bg-slate-900 shadow-lg">
                  {!query.trim() && <div className="px-2 pt-1 text-[10px] text-muted-foreground">For {productName || "this item"}</div>}
                  {results.map((c, k) => (
                    <button type="button" key={c.id} onMouseDown={e => { e.preventDefault(); choose(c); }} onMouseEnter={() => setHl(k)}
                      className={`w-full text-left px-2 py-1 text-xs flex items-center gap-2 ${k === hl ? "bg-cyan-100 dark:bg-cyan-900/40" : ""}`}>
                      <span className="font-medium truncate">{c.item_name}</span>
                      <span className="text-[10px] rounded border px-1">{c.supplier_code}</span>
                      {c.line_match >= 4 ? <span className="text-[10px] text-violet-600">in formulation</span>
                        : c.line_match >= 3 ? <span className="text-[10px] text-cyan-700">this oil</span>
                        : c.line_match > 0 ? <span className="text-[10px] text-violet-600">usually</span> : null}
                      <span className="ml-auto text-[10px] text-muted-foreground whitespace-nowrap">{c.current_qty}{c.base_unit} · <span className="font-mono">{c.tag}</span></span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Input ref={qtyRef} value={qtyText} onChange={e => onQtyChange(e.target.value)} onKeyDown={onQtyKey}
              inputMode="decimal" placeholder="Amount" className="h-8 w-20 text-xs" data-testid={`can-qty-${lineIndex}`} />
            <select className="h-8 rounded-md border bg-transparent px-1 text-xs" value={unit || defaultUnit}
              onChange={e => { setUnit(e.target.value); setUnitTouched(true); }} tabIndex={-1}>
              {units.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
            <Button type="button" size="sm" className="h-8 text-xs" disabled={busy || !picked} onClick={addPicked}>Add</Button>
            {camSupported && <Button type="button" variant="outline" size="sm" className="h-8 text-xs px-2" onClick={cam ? stopCam : startCam} title="Scan can QR">{cam ? "Stop" : "Scan"}</Button>}
          </div>
          {cam && <video ref={videoRef} className="w-full max-h-48 rounded-md bg-black" muted playsInline />}
          {picked && (
            <div className="text-[11px] text-muted-foreground">
              <span className="font-mono">{picked.tag}</span> · {picked.supplier_code} · 📍 {picked.location || "—"} · in books {picked.current_qty} {picked.base_unit}
            </div>
          )}
          {!picked && (sugg?.usual || []).length > 0 && (
            <div className="flex items-center gap-1 flex-wrap text-[10px]">
              <span className="text-muted-foreground">Usually:</span>
              {sugg.usual.map(u => (
                <button type="button" key={u.item_name} onClick={() => pickUsual(u.item_name)}
                  className="rounded-full border px-2 py-0.5 hover:bg-cyan-100 dark:hover:bg-cyan-900/40" title={`Used in ${u.count} past orders`}>{u.item_name}</button>
              ))}
            </div>
          )}
          <div className="text-[10px] text-muted-foreground">Enter picks · Enter adds · Enter on an empty box goes to the next item</div>
        </div>
      )}
    </div>
  );
}
