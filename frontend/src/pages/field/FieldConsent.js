import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, LogOut } from "lucide-react";

/** Shown at every login on the field app. The phone belongs to the company and,
 *  once accepted, location is shared the whole time he stays logged in. */
export default function FieldConsent({ onAccept, onLogout }) {
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-md space-y-4 rounded-2xl border bg-card p-5 shadow-sm" data-testid="field-consent">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-primary/10 p-2.5 text-primary"><ShieldCheck className="h-6 w-6" /></div>
        <h2 className="text-lg font-bold">Location sharing at work</h2>
      </div>
      <ul className="space-y-2.5 text-sm text-muted-foreground">
        <li>• This phone belongs to the company and is for work.</li>
        <li>• While you are <b className="text-foreground">logged in</b> to this app, the phone's location is shared with management <b className="text-foreground">all the time</b>.</li>
        <li>• The top of the app shows <b className="text-emerald-700">Tracking ON</b> whenever your location is being shared.</li>
        <li>• Each visit you log is tagged with the place where you logged it.</li>
        <li>• Management uses this for route, visit and attendance reports.</li>
        <li>• Logging out stops the sharing. This notice is shown at every login.</li>
      </ul>
      <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
        <Checkbox checked={ok} onCheckedChange={(v) => setOk(!!v)} className="mt-0.5" data-testid="consent-check" />
        <span>I understand and agree that my location is shared while I am logged in.</span>
      </label>
      <Button className="h-11 w-full" disabled={!ok || busy} data-testid="consent-accept"
        onClick={async () => { setBusy(true); try { await onAccept(); } catch { toast.error("Could not save, try again"); } setBusy(false); }}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Accept and continue
      </Button>
      <button onClick={onLogout} className="flex w-full items-center justify-center gap-1.5 text-xs text-muted-foreground" data-testid="consent-logout">
        <LogOut className="h-3.5 w-3.5" /> Log out instead
      </button>
    </div>
  );
}
