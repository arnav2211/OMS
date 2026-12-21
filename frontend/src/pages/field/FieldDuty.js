import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import api from "@/lib/api";
import { toast } from "sonner";

/**
 * On-duty state + location sharing for the field sales login.
 * Location is sent ONLY between Start Day and End Day (the server also refuses
 * pings when no day is open). Fixes that fail to send (no signal) are queued
 * in localStorage and sent later in one batch.
 */
const FieldDutyContext = createContext(null);
const QUEUE_KEY = "field_ping_queue";
const SEND_EVERY_MS = 60 * 1000;      // at most one ping a minute...
const SEND_IF_MOVED_M = 75;           // ...unless he has moved this far
const HEARTBEAT_MS = 2 * 60 * 1000;   // fresh fix every 2 min even when standing still

function distM(a, b) {
  const R = 6371000, toR = (x) => (x * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function readQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]"); } catch { return []; }
}
function writeQueue(q) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-2000)));
}

/** One location fix as a promise: {lat, lng, accuracy} or null. */
export function getFix(timeout = 15000) {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy ?? null }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout, maximumAge: 30000 }
    );
  });
}

export function FieldDutyProvider({ children }) {
  const [me, setMe] = useState(null);
  const [gps, setGps] = useState("idle");        // idle | waiting | on | denied | error
  const [lastSent, setLastSent] = useState(null);
  const [queued, setQueued] = useState(readQueue().length);
  const lastSentRef = useRef({ at: 0, pos: null });
  const battery = useRef(null);
  const onDuty = !!me?.duty;

  const refresh = useCallback(async () => {
    try {
      const r = await api.get("/field/me");
      setMe(r.data);
      return r.data;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (navigator.getBattery) {
      navigator.getBattery().then((b) => {
        const upd = () => { battery.current = Math.round(b.level * 100); };
        upd();
        b.addEventListener("levelchange", upd);
      }).catch(() => {});
    }
  }, []);

  const flush = useCallback(async () => {
    const q = readQueue();
    if (!q.length) return;
    try {
      await api.post("/location/batch", { pings: q.slice(0, 500) });
      writeQueue(q.slice(500));
      setQueued(Math.max(0, q.length - 500));
    } catch (e) {
      if (e.response?.status === 409) { writeQueue([]); setQueued(0); }
    }
  }, []);

  const send = useCallback(async (pos, force = false) => {
    const c = pos.coords;
    const here = { lat: c.latitude, lng: c.longitude };
    const now = Date.now();
    const last = lastSentRef.current;
    const moved = last.pos ? distM(last.pos, here) : Infinity;
    if (!force && now - last.at < SEND_EVERY_MS && moved < SEND_IF_MOVED_M) return;
    lastSentRef.current = { at: now, pos: here };
    const ping = {
      lat: here.lat, lng: here.lng, accuracy: c.accuracy ?? null, altitude: c.altitude ?? null,
      speed: c.speed ?? null, heading: c.heading ?? null, battery: battery.current,
      ts: new Date(pos.timestamp || now).toISOString(),
    };
    try {
      await api.post("/location/ping", ping);
      setLastSent(new Date());
      flush();
    } catch (e) {
      if (e.response?.status === 409) { refresh(); return; }       // day was ended (e.g. on another phone)
      const q = readQueue(); q.push(ping); writeQueue(q); setQueued(q.length);
    }
  }, [flush, refresh]);

  // Share location while on duty.
  useEffect(() => {
    if (!onDuty) { setGps("idle"); return undefined; }
    if (!("geolocation" in navigator)) { setGps("error"); return undefined; }
    setGps("waiting");
    const ok = (p) => { setGps("on"); send(p); };
    const fail = (err) => setGps(err.code === err.PERMISSION_DENIED ? "denied" : "error");
    const opts = { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 };
    const id = navigator.geolocation.watchPosition(ok, fail, opts);
    const beat = setInterval(() => {
      navigator.geolocation.getCurrentPosition((p) => { setGps("on"); send(p, Date.now() - lastSentRef.current.at >= HEARTBEAT_MS); }, fail, opts);
    }, HEARTBEAT_MS);
    const back = () => { if (document.visibilityState === "visible") { flush(); refresh(); } };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", flush);
    return () => {
      navigator.geolocation.clearWatch(id);
      clearInterval(beat);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", flush);
    };
  }, [onDuty, send, flush, refresh]);

  const startDay = useCallback(async () => {
    const fix = await getFix();
    if (!fix) {
      toast.error("Turn on location (GPS) and allow it for this site, then try again.");
      return false;
    }
    try {
      await api.post("/field/day/start", fix);
      lastSentRef.current = { at: Date.now(), pos: fix };
      await refresh();
      toast.success("Day started. Location sharing is ON.");
      return true;
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not start the day");
      return false;
    }
  }, [refresh]);

  const endDay = useCallback(async () => {
    const fix = await getFix(8000);
    try {
      await flush();
      await api.post("/field/day/end", fix || {});
      await refresh();
      toast.success("Day ended. Location sharing is OFF.");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not end the day");
    }
  }, [flush, refresh]);

  const acceptConsent = useCallback(async () => {
    await api.post("/field/consent");
    await refresh();
  }, [refresh]);

  return (
    <FieldDutyContext.Provider value={{ me, refresh, onDuty, gps, lastSent, queued, startDay, endDay, acceptConsent }}>
      {children}
    </FieldDutyContext.Provider>
  );
}

export function useFieldDuty() {
  return useContext(FieldDutyContext);
}
