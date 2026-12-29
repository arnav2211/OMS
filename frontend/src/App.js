import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import Layout from "@/components/Layout";
import LoginPage from "@/pages/LoginPage";
import TelecallerDashboard from "@/pages/telecaller/TelecallerDashboard";
import CreateOrder from "@/pages/telecaller/CreateOrder";
import Customers from "@/pages/telecaller/Customers";
import PackagingDashboard from "@/pages/packaging/PackagingDashboard";
import DispatchDashboard from "@/pages/dispatch/DispatchDashboard";
import AdminDashboard from "@/pages/admin/AdminDashboard";
import UserManagement from "@/pages/admin/UserManagement";
import AccountsDashboard from "@/pages/accounts/AccountsDashboard";
import OrderDetail from "@/pages/OrderDetail";
import EditOrder from "@/pages/EditOrder";
import PIBuilder from "@/pages/PIBuilder";
import ItemAnalytics from "@/pages/ItemAnalytics";
import AllOrders from "@/pages/AllOrders";
import AmazonOrders from "@/pages/amazon/AmazonOrders";
import AmazonOrderDetail from "@/pages/amazon/AmazonOrderDetail";
import AmazonPacking from "@/pages/amazon/AmazonPacking";
import AmazonDispatch from "@/pages/amazon/AmazonDispatch";
import AdminAccounts from "@/pages/admin/AdminAccounts";
import AdminAlerts from "@/pages/admin/AdminAlerts";
import DTDCCalculator from "@/pages/DTDCCalculator";
import AnjaniChecker from "@/pages/AnjaniChecker";
import AmazonChecker from "@/pages/AmazonChecker";
import ShiprocketChecker from "@/pages/ShiprocketChecker";
import IndiaPostCalculator from "@/pages/IndiaPostCalculator";
import CourierExpenses from "@/pages/CourierExpenses";
import DTDCBillCheck from "@/pages/DTDCBillCheck";
import FieldHome from "@/pages/field/FieldHome";
import FieldVisits from "@/pages/field/FieldVisits";
import FieldLayout, { FIELD_PATHS } from "@/pages/field/FieldLayout";
import MyWork from "@/pages/packaging/MyWork";
import PackingLive from "@/pages/admin/PackingLive";
import MyLeave from "@/pages/MyLeave";
import SecurityLog from "@/pages/admin/SecurityLog";
import CourierCompare from "@/pages/CourierCompare";
import BookShipments from "@/pages/BookShipments";
import Stickers from "@/pages/media/Stickers";
import ProductDocuments from "@/pages/media/ProductDocuments";
import StickerSheets from "@/pages/media/StickerSheets";

function ProtectedRoute({ children, allowedRoles }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex items-center justify-center h-screen text-muted-foreground">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  // Field sales login: its own mobile app with only its own orders/PIs/customers.
  if (user.role === "field_executive") {
    const path = window.location.pathname;
    if (!FIELD_PATHS.some((re) => re.test(path))) return <Navigate to="/" replace />;
    return <FieldLayout>{children}</FieldLayout>;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) return <Navigate to="/" replace />;
  return <Layout>{children}</Layout>;
}

function DashboardRouter() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.is_field) return <FieldHome />;      // field layout shows him as "telecaller"
  switch (user.role) {
    case "admin": return <AdminDashboard />;
    case "telecaller": return <TelecallerDashboard />;
    case "packaging": return <PackagingDashboard />;
    case "dispatch": return <DispatchDashboard />;
    case "accounts": return <AccountsDashboard />;
    case "media": return <Stickers />;
    case "field_executive": return <FieldHome />;
    default: return <TelecallerDashboard />;
  }
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) return <div className="flex items-center justify-center h-screen text-muted-foreground">Loading...</div>;

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/" element={<ProtectedRoute><DashboardRouter /></ProtectedRoute>} />
      <Route path="/create-order" element={<ProtectedRoute allowedRoles={["telecaller", "admin"]}><CreateOrder /></ProtectedRoute>} />
      <Route path="/customers" element={<ProtectedRoute allowedRoles={["telecaller", "admin", "accounts"]}><Customers /></ProtectedRoute>} />
      <Route path="/packaging" element={<ProtectedRoute allowedRoles={["packaging", "admin"]}><PackagingDashboard /></ProtectedRoute>} />
      <Route path="/dispatch" element={<ProtectedRoute allowedRoles={["dispatch", "packaging", "admin"]}><DispatchDashboard /></ProtectedRoute>} />
      <Route path="/all-orders" element={<ProtectedRoute><AllOrders /></ProtectedRoute>} />
      <Route path="/orders/:orderId/edit" element={<ProtectedRoute><EditOrder /></ProtectedRoute>} />
      <Route path="/orders/:orderId" element={<ProtectedRoute><OrderDetail /></ProtectedRoute>} />
      <Route path="/pi/:piId/convert" element={<ProtectedRoute allowedRoles={["telecaller", "admin"]}><CreateOrder /></ProtectedRoute>} />
      <Route path="/proforma" element={<ProtectedRoute allowedRoles={["telecaller", "admin"]}><PIBuilder /></ProtectedRoute>} />
      <Route path="/item-analytics" element={<ProtectedRoute allowedRoles={["admin"]}><ItemAnalytics /></ProtectedRoute>} />
      <Route path="/stickers" element={<ProtectedRoute allowedRoles={["admin", "media"]}><Stickers /></ProtectedRoute>} />
      <Route path="/sticker-sheets" element={<ProtectedRoute allowedRoles={["admin", "accounts", "media"]}><StickerSheets /></ProtectedRoute>} />
      <Route path="/documents" element={<ProtectedRoute allowedRoles={["admin", "media"]}><ProductDocuments /></ProtectedRoute>} />
      <Route path="/users" element={<ProtectedRoute allowedRoles={["admin"]}><UserManagement /></ProtectedRoute>} />
      <Route path="/visits" element={<ProtectedRoute allowedRoles={["field_executive"]}><FieldVisits /></ProtectedRoute>} />
      <Route path="/amazon-orders" element={<ProtectedRoute allowedRoles={["admin", "packaging", "media", "accounts"]}><AmazonOrders /></ProtectedRoute>} />
      <Route path="/amazon-orders/:id" element={<ProtectedRoute allowedRoles={["admin", "packaging", "dispatch", "media", "accounts"]}><AmazonOrderDetail /></ProtectedRoute>} />
      <Route path="/amazon-packing" element={<ProtectedRoute allowedRoles={["admin", "packaging"]}><AmazonPacking /></ProtectedRoute>} />
      <Route path="/amazon-dispatch" element={<ProtectedRoute allowedRoles={["admin", "packaging", "dispatch"]}><AmazonDispatch /></ProtectedRoute>} />
      <Route path="/accounts" element={<ProtectedRoute allowedRoles={["admin"]}><AdminAccounts /></ProtectedRoute>} />
      <Route path="/admin-alerts" element={<ProtectedRoute allowedRoles={["admin"]}><AdminAlerts /></ProtectedRoute>} />
      <Route path="/compare-rates" element={<ProtectedRoute><CourierCompare /></ProtectedRoute>} />
      <Route path="/book-shipments" element={<ProtectedRoute allowedRoles={["admin", "dispatch", "packaging", "accounts", "media"]}><BookShipments /></ProtectedRoute>} />
      {/* Old single-courier pages: out of the nav, still reachable by URL as a fallback. */}
      <Route path="/dtdc" element={<ProtectedRoute><DTDCCalculator /></ProtectedRoute>} />
      <Route path="/anjani" element={<ProtectedRoute><AnjaniChecker /></ProtectedRoute>} />
      <Route path="/amazon-check" element={<ProtectedRoute><AmazonChecker /></ProtectedRoute>} />
      <Route path="/shiprocket" element={<ProtectedRoute><ShiprocketChecker /></ProtectedRoute>} />
      <Route path="/indiapost" element={<ProtectedRoute allowedRoles={["admin"]}><IndiaPostCalculator /></ProtectedRoute>} />
      <Route path="/courier-expenses" element={<ProtectedRoute allowedRoles={["admin","dispatch","packaging","accounts","media"]}><CourierExpenses /></ProtectedRoute>} />
      <Route path="/dtdc-bill-check" element={<ProtectedRoute allowedRoles={["admin","dispatch","accounts"]}><DTDCBillCheck /></ProtectedRoute>} />
      <Route path="/my-work" element={<ProtectedRoute allowedRoles={["packaging", "admin", "dispatch"]}><MyWork /></ProtectedRoute>} />
      <Route path="/packing-live" element={<ProtectedRoute allowedRoles={["admin", "dispatch", "accounts"]}><PackingLive /></ProtectedRoute>} />
      <Route path="/security-log" element={<ProtectedRoute allowedRoles={["admin"]}><SecurityLog /></ProtectedRoute>} />
      <Route path="/my-leave" element={<ProtectedRoute allowedRoles={["accounts", "telecaller", "dispatch"]}><MyLeave /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <ThemeProvider defaultTheme="light">
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
          <Toaster position="top-right" richColors />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
