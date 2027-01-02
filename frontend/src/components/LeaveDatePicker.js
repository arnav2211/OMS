import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";

// Leave dates in three ways: one day, a from/to range, or separate days
// (e.g. 5th, 9th and 14th). value = { mode, from, to, dates }.
export const emptyLeaveDates = { mode: "one", from: "", to: "", dates: [] };

// Body for /leave/apply and /work/leave/apply.
export function leaveDatesPayload(v) {
  if (v.mode === "many") return { dates: v.dates };
  if (v.mode === "one") return { start_date: v.from, end_date: v.from };
  return { start_date: v.from, end_date: v.to || v.from };
}

// Empty string when the dates are fine, otherwise what is missing.
export function leaveDatesProblem(v) {
  if (v.mode === "many") return v.dates.length ? "" : "Add at least one date";
  if (!v.from) return v.mode === "one" ? "Pick the date" : "Pick the From date";
  if (v.mode === "range") {
    if (!v.to) return "Pick the To date";
    if (v.to < v.from) return "To date is before From date";
  }
  return "";
}

const fmt = (d) => {
  try { return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }); }
  catch { return d; }
};

export default function LeaveDatePicker({ value, onChange, big = false }) {
  const [pick, setPick] = useState("");
  const set = (patch) => onChange({ ...value, ...patch });
  const h = big ? "h-12 text-lg" : "";
  const modes = [["one", "One day"], ["range", "From – To"], ["many", "Pick dates"]];

  const addDate = (d) => {
    if (!d || value.dates.includes(d)) return;
    set({ dates: [...value.dates, d].sort() });
    setPick("");
  };

  return (
    <div className="space-y-2" data-testid="leave-date-picker">
      <div className="grid grid-cols-3 gap-1 rounded-lg border p-1 bg-muted/40">
        {modes.map(([m, label]) => (
          <button key={m} type="button" data-testid={`leave-mode-${m}`}
                  onClick={() => set({ mode: m })}
                  className={`rounded-md py-1.5 text-sm font-medium transition-colors ${big ? "py-2.5 text-base" : ""} ${
                    value.mode === m ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground hover:bg-muted"}`}>
            {label}
          </button>
        ))}
      </div>

      {value.mode === "one" && (
        <div><label className="text-xs text-muted-foreground">Date</label>
          <Input type="date" className={h} data-testid="leave-one-date" value={value.from} onChange={e => set({ from: e.target.value })} /></div>
      )}

      {value.mode === "range" && (
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-muted-foreground">From</label>
            <Input type="date" className={h} data-testid="leave-from" value={value.from} onChange={e => set({ from: e.target.value })} /></div>
          <div><label className="text-xs text-muted-foreground">To</label>
            <Input type="date" className={h} data-testid="leave-to" value={value.to} min={value.from || undefined} onChange={e => set({ to: e.target.value })} /></div>
        </div>
      )}

      {value.mode === "many" && (
        <div className="space-y-2">
          <div className="flex gap-2 items-end">
            <div className="flex-1"><label className="text-xs text-muted-foreground">Pick a date, then Add. Repeat for each day.</label>
              <Input type="date" className={h} data-testid="leave-many-input" value={pick}
                     onChange={e => setPick(e.target.value)} /></div>
            <Button type="button" variant="secondary" className={h} data-testid="leave-many-add"
                    disabled={!pick} onClick={() => addDate(pick)}>Add</Button>
          </div>
          <div className="flex flex-wrap gap-1.5 min-h-[28px]">
            {value.dates.map(d => (
              <span key={d} className="inline-flex items-center gap-1 rounded-full border bg-secondary text-secondary-foreground px-2.5 py-0.5 text-sm">
                {fmt(d)}
                <button type="button" aria-label={`Remove ${d}`} onClick={() => set({ dates: value.dates.filter(x => x !== d) })}
                        className="opacity-60 hover:opacity-100"><X className="w-3.5 h-3.5" /></button>
              </span>
            ))}
            {value.dates.length === 0 && <span className="text-xs text-muted-foreground">No dates added yet</span>}
          </div>
        </div>
      )}
    </div>
  );
}
