import { useState, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { crm } from "@/lib/crmDocs";
import { AlertTriangle } from "lucide-react";

// Missed punch-outs for staff who have no CRM account and work from the OMS:
// the media team (media login) and the packing team (packing login). Same rule
// as the CRM's My Attendance: last 10 days, until the admin fixes it.
const fmtDay = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

export default function MissedPunchBanner() {
  const { user } = useAuth();
  const show = ["media", "packaging"].includes(user?.role);   // not admin: only the team's own login
  const [people, setPeople] = useState([]);

  useEffect(() => {
    if (!show) return;
    let stop = false;
    const load = async () => {
      try {
        const { data } = await crm.get("/attendance/oms-missed-punches");
        if (!stop) setPeople(data.people || []);
      } catch { /* attendance is optional here */ }
    };
    load();
    const t = setInterval(load, 15 * 60 * 1000);
    return () => { stop = true; clearInterval(t); };
  }, [show]);

  if (!show || people.length === 0) return null;
  return (
    <div className="bg-red-50 dark:bg-red-950/40 border-b border-red-300 dark:border-red-900 text-red-800 dark:text-red-200 px-4 py-2 text-sm flex gap-2" data-testid="missed-punch-banner">
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="space-y-0.5">
        {people.map((p) => (
          <div key={p.name}>
            <b>{p.name} — missed punch-out:</b> {p.missing_punch_out.map((m) => fmtDay(m.date)).join(", ")}.
          </div>
        ))}
        <div className="text-xs opacity-90">Each counts as a half day until it is fixed. Talk to the admin today and get it fixed immediately.</div>
      </div>
    </div>
  );
}
