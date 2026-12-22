import { useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import { AuthContext, useAuth } from "@/contexts/AuthContext";
import { Home, ClipboardList, MapPinned, FileText, Users, LogOut, Loader2 } from "lucide-react";
import { FieldDutyProvider, useFieldDuty } from "@/pages/field/FieldDuty";
import FieldConsent from "@/pages/field/FieldConsent";

const TABS = [
  { label: "Home", icon: Home, path: "/" },
  { label: "Visits", icon: MapPinned, path: "/visits" },
  { label: "Orders", icon: ClipboardList, path: "/all-orders" },
  { label: "PI", icon: FileText, path: "/proforma" },
  { label: "Customers", icon: Users, path: "/customers" },
];

// Routes the field login may open; everything else falls back to Home.
export const FIELD_PATHS = [/^\/$/, /^\/visits$/, /^\/all-orders$/, /^\/proforma$/, /^\/customers$/,
  /^\/create-order$/, /^\/orders\/[^/]+(\/edit)?$/, /^\/pi\/[^/]+\/convert$/];

/** Just a light: green = location is being shared, amber = a problem, grey = not sharing. */
function DutyDot() {
  const { onDuty, gps } = useFieldDuty() || {};
  const bad = gps === "denied" || gps === "error" || gps === "background";
  const state = !onDuty ? "off" : bad ? "bad" : "on";
  const label = state === "on" ? "Location sharing is on" : state === "bad" ? "Location problem" : "Location not shared";
  return (
    <span className="relative flex h-3 w-3" title={label} aria-label={label} role="img" data-testid={`duty-dot-${state}`}>
      {state === "on" && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />}
      <span className={`relative inline-flex h-3 w-3 rounded-full ${state === "on" ? "bg-emerald-500" : state === "bad" ? "bg-amber-500" : "bg-gray-400"}`} />
    </span>
  );
}

function Shell({ children }) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const { me, consentOk, acceptConsent } = useFieldDuty() || {};
  // The whole app waits for the location notice, asked at every login.
  const body = !me
    ? <div className="flex h-60 items-center justify-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
    : consentOk ? children : <FieldConsent onAccept={acceptConsent} onLogout={logout} />;
  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-3">
          <img src="/logo.png" alt="" className="h-8 w-8 rounded-lg object-contain" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-sm font-bold">CitSpray Field</p>
            <p className="truncate text-[11px] text-muted-foreground">{user?.name}</p>
          </div>
          <DutyDot />
          <button onClick={logout} className="rounded-lg p-2 text-muted-foreground hover:bg-muted" aria-label="Sign out" data-testid="field-logout">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-3 pb-28 pt-3 sm:px-4">{body}</main>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 backdrop-blur pb-[env(safe-area-inset-bottom)]" data-testid="field-tabbar">
        <div className="mx-auto grid max-w-5xl grid-cols-5">
          {TABS.map((t) => {
            const active = t.path === "/" ? pathname === "/" : pathname.startsWith(t.path)
              || (t.path === "/all-orders" && (pathname.startsWith("/orders") || pathname === "/create-order"));
            const Icon = t.icon;
            return (
              <Link key={t.path} to={t.path} data-testid={`field-tab-${t.label.toLowerCase()}`}
                className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium ${active ? "text-primary" : "text-muted-foreground"}`}>
                <Icon className={`h-5 w-5 ${active ? "stroke-[2.5]" : ""}`} />
                {t.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

/**
 * Wraps every screen of the field login. The shared OMS pages (orders, PI,
 * customers) see him as a telecaller, so they show the telecaller's buttons;
 * the server limits him to his own records either way.
 */
export default function FieldLayout({ children }) {
  const auth = useAuth();
  const value = useMemo(() => ({
    ...auth,
    user: auth.user ? { ...auth.user, role: "telecaller", is_field: true } : auth.user,
  }), [auth]);
  return (
    <FieldDutyProvider>
      <Shell>
        <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
      </Shell>
    </FieldDutyProvider>
  );
}
