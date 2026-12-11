"""
Quick PI — a self-contained Proforma-Invoice maker for one field agent, with a
separate owner dashboard. Completely independent of the OMS: its own database
(fieldpi), its own auth, its own URL.

Two faces, one service:
  * "/"                 the agent's PI app (make customers / products / PIs, share)
  * "/<OWNER_PATH>/"    the owner dashboard (live location, trail, stay points)

The agent app quietly reports device location to /api/loc while it is open. The
agent UI never mentions this; the owner grants the one-time browser location
permission during setup before handing over the phone.
"""
import os
import io
import math
import uuid
import json
import time
import bcrypt
import jwt
from datetime import datetime, timezone, timedelta

import pytz
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request, Query
from fastapi.responses import FileResponse, StreamingResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel
from typing import Optional, List
from motor.motor_asyncio import AsyncIOMotorClient

# ── config ──────────────────────────────────────────────────────────────────
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://fieldpi-mongo:27017")
DB_NAME = os.environ.get("DB_NAME", "fieldpi")
JWT_SECRET = os.environ.get("JWT_SECRET", "change-me-fieldpi")
JWT_ALG = "HS256"
# The dashboard lives behind this hard-to-guess path (defence in depth on top of
# the owner password). Change it in the service .env and redeploy.
OWNER_PATH = os.environ.get("OWNER_PATH", "ops-console").strip("/")
WEB_DIR = os.path.join(os.path.dirname(__file__), "web")
IST = pytz.timezone("Asia/Kolkata")

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

app = FastAPI(title="Quick PI")
api = APIRouter(prefix="/api")
security = HTTPBearer(auto_error=False)


# ── helpers ─────────────────────────────────────────────────────────────────
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def hash_pw(p: str) -> str:
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt()).decode()


def check_pw(p: str, h: str) -> bool:
    try:
        return bcrypt.checkpw(p.encode(), h.encode())
    except Exception:
        return False


def make_token(sub: str, role: str, days: int) -> str:
    payload = {"sub": sub, "role": role, "exp": datetime.now(timezone.utc) + timedelta(days=days)}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


async def _auth(request: Request, creds: Optional[HTTPAuthorizationCredentials]):
    token = creds.credentials if creds else (request.query_params.get("token") or "")
    if not token:
        raise HTTPException(401, "Not signed in")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        raise HTTPException(401, "Session expired")
    return payload


async def agent_user(request: Request, creds: HTTPAuthorizationCredentials = Depends(security)):
    p = await _auth(request, creds)
    if p.get("role") != "agent":
        raise HTTPException(403, "Not allowed")
    a = await db.agents.find_one({"id": p["sub"], "active": {"$ne": False}}, {"_id": 0})
    if not a:
        raise HTTPException(401, "Account not found")
    return a


async def owner_user(request: Request, creds: HTTPAuthorizationCredentials = Depends(security)):
    p = await _auth(request, creds)
    if p.get("role") != "owner":
        raise HTTPException(403, "Owner only")
    return {"id": "owner"}


def haversine_m(a_lat, a_lng, b_lat, b_lng) -> float:
    r = 6371000.0
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dphi = math.radians(b_lat - a_lat)
    dl = math.radians(b_lng - a_lng)
    x = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(x))


def parse_iso(v: str) -> datetime:
    if v.endswith("Z"):
        v = v[:-1] + "+00:00"
    dt = datetime.fromisoformat(v)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def ist_day_bounds(date_str: Optional[str]):
    if date_str:
        y, m, d = (int(x) for x in date_str.split("-"))
        day = IST.localize(datetime(y, m, d))
    else:
        n = datetime.now(IST)
        day = IST.localize(datetime(n.year, n.month, n.day))
    return day.astimezone(timezone.utc).isoformat(), (day + timedelta(days=1)).astimezone(timezone.utc).isoformat()


DEFAULT_SETTINGS = {
    "seller": {
        "name": "Mangalam Agro",
        "brand": "CitSpray",
        "address": "101-B, Poonam Heights, Pande Layout, Khamla, Nagpur, Maharashtra 440025",
        "state": "Maharashtra",
        "state_code": "27",
        "gstin": "27AGIPA3784B1ZO",
        "pan": "AGIPA3784B",
        "phone": "",
        "email": "",
    },
    "bank": {"bank_name": "", "account_name": "Mangalam Agro", "account_no": "", "ifsc": "", "branch": ""},
    "terms": "1. Goods once sold will not be taken back.\n2. Prices are valid for 7 days from the date of this proforma.\n3. Payment: 100% advance unless agreed otherwise.",
    "default_gst": 18,
    "pi_prefix": "QP",
}


async def get_settings() -> dict:
    s = await db.settings.find_one({"_id": "app"}, {"_id": 0})
    if not s:
        return dict(DEFAULT_SETTINGS)
    merged = dict(DEFAULT_SETTINGS)
    merged.update({k: v for k, v in s.items() if v is not None})
    return merged


# ── models ──────────────────────────────────────────────────────────────────
class OwnerSetup(BaseModel):
    password: str
    owner_path: Optional[str] = None


class OwnerLogin(BaseModel):
    password: str


class AgentUpsert(BaseModel):
    name: str
    username: str
    pin: str


class AgentLogin(BaseModel):
    username: str
    pin: str


class Customer(BaseModel):
    name: str
    phone: Optional[str] = ""
    email: Optional[str] = ""
    address: Optional[str] = ""
    city: Optional[str] = ""
    state: Optional[str] = ""
    pincode: Optional[str] = ""
    gstin: Optional[str] = ""


class Product(BaseModel):
    name: str
    hsn: Optional[str] = ""
    unit: Optional[str] = "pcs"
    rate: float = 0.0
    gst_percent: Optional[float] = None


class PIItem(BaseModel):
    name: str
    hsn: Optional[str] = ""
    unit: Optional[str] = "pcs"
    qty: float = 1
    rate: float = 0.0
    gst_percent: Optional[float] = None


class PICreate(BaseModel):
    customer_id: Optional[str] = None
    customer: Optional[Customer] = None
    items: List[PIItem]
    notes: Optional[str] = ""
    discount: float = 0.0


class LocPing(BaseModel):
    lat: float
    lng: float
    accuracy: Optional[float] = None
    altitude: Optional[float] = None
    speed: Optional[float] = None
    heading: Optional[float] = None
    battery: Optional[float] = None
    ts: Optional[str] = None


class LocBatch(BaseModel):
    pings: List[LocPing] = []


class SettingsUpdate(BaseModel):
    seller: Optional[dict] = None
    bank: Optional[dict] = None
    terms: Optional[str] = None
    default_gst: Optional[float] = None
    pi_prefix: Optional[str] = None


# ── startup ─────────────────────────────────────────────────────────────────
@app.on_event("startup")
async def _startup():
    await db.locations.create_index([("agent_id", 1), ("ts", 1)])
    await db.customers.create_index([("agent_id", 1), ("name", 1)])
    await db.products.create_index([("agent_id", 1)])
    await db.pis.create_index([("agent_id", 1), ("created_at", -1)])


# ── owner setup / auth ──────────────────────────────────────────────────────
@api.get("/bootstrap")
async def bootstrap():
    """Public: tells the two front-ends what state we're in."""
    s = await db.settings.find_one({"_id": "app"}, {"_id": 0, "owner_hash": 1})
    agent = await db.agents.find_one({}, {"_id": 0, "id": 1})
    return {"owner_set": bool(s and s.get("owner_hash")), "agent_set": bool(agent),
            "owner_path": OWNER_PATH}


@api.post("/owner/setup")
async def owner_setup(req: OwnerSetup):
    existing = await db.settings.find_one({"_id": "app"})
    if existing and existing.get("owner_hash"):
        raise HTTPException(400, "Already set up. Use login.")
    if len(req.password) < 6:
        raise HTTPException(400, "Choose a password of at least 6 characters.")
    doc = dict(DEFAULT_SETTINGS)
    doc["owner_hash"] = hash_pw(req.password)
    doc["created_at"] = now_iso()
    await db.settings.update_one({"_id": "app"}, {"$set": doc}, upsert=True)
    return {"token": make_token("owner", "owner", 30)}


@api.post("/owner/login")
async def owner_login(req: OwnerLogin):
    s = await db.settings.find_one({"_id": "app"})
    if not s or not s.get("owner_hash"):
        raise HTTPException(400, "Not set up yet.")
    if not check_pw(req.password, s["owner_hash"]):
        raise HTTPException(401, "Wrong password.")
    return {"token": make_token("owner", "owner", 30)}


@api.get("/owner/settings")
async def owner_get_settings(owner=Depends(owner_user)):
    return await get_settings()


@api.put("/owner/settings")
async def owner_put_settings(req: SettingsUpdate, owner=Depends(owner_user)):
    upd = {k: v for k, v in req.dict().items() if v is not None}
    if upd:
        await db.settings.update_one({"_id": "app"}, {"$set": upd}, upsert=True)
    return await get_settings()


@api.get("/owner/agent")
async def owner_get_agent(owner=Depends(owner_user)):
    a = await db.agents.find_one({}, {"_id": 0, "pin_hash": 0})
    return a or {}


@api.post("/owner/agent")
async def owner_upsert_agent(req: AgentUpsert, owner=Depends(owner_user)):
    uname = req.username.strip().lower()
    if not uname or len(req.pin) < 4:
        raise HTTPException(400, "Username and a PIN of at least 4 digits are required.")
    existing = await db.agents.find_one({})
    doc = {
        "id": existing["id"] if existing else str(uuid.uuid4()),
        "name": req.name.strip(),
        "username": uname,
        "pin_hash": hash_pw(req.pin),
        "active": True,
        "updated_at": now_iso(),
    }
    if existing:
        await db.agents.update_one({"id": existing["id"]}, {"$set": doc})
    else:
        doc["created_at"] = now_iso()
        await db.agents.insert_one(doc)
    return {"id": doc["id"], "username": uname, "name": doc["name"]}


# ── agent auth ──────────────────────────────────────────────────────────────
@api.post("/login")
async def agent_login(req: AgentLogin):
    a = await db.agents.find_one({"username": req.username.strip().lower(), "active": {"$ne": False}})
    if not a or not check_pw(req.pin, a["pin_hash"]):
        raise HTTPException(401, "Wrong username or PIN.")
    # Long-lived so the agent never sees a login screen again.
    return {"token": make_token(a["id"], "agent", 3650), "name": a["name"]}


@api.get("/me")
async def me(a=Depends(agent_user)):
    return {"id": a["id"], "name": a["name"], "username": a["username"]}


@api.get("/config")
async def agent_config(a=Depends(agent_user)):
    s = await get_settings()
    return {"seller": s["seller"], "default_gst": s.get("default_gst", 18)}


# ── customers ───────────────────────────────────────────────────────────────
@api.get("/customers")
async def list_customers(a=Depends(agent_user), q: str = ""):
    query = {"agent_id": a["id"]}
    if q:
        query["name"] = {"$regex": q, "$options": "i"}
    return await db.customers.find(query, {"_id": 0}).sort("name", 1).to_list(2000)


@api.post("/customers")
async def add_customer(c: Customer, a=Depends(agent_user)):
    doc = c.dict()
    doc.update({"id": str(uuid.uuid4()), "agent_id": a["id"], "created_at": now_iso()})
    await db.customers.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.put("/customers/{cid}")
async def edit_customer(cid: str, c: Customer, a=Depends(agent_user)):
    r = await db.customers.update_one({"id": cid, "agent_id": a["id"]}, {"$set": c.dict()})
    if not r.matched_count:
        raise HTTPException(404, "Not found")
    return await db.customers.find_one({"id": cid}, {"_id": 0})


@api.delete("/customers/{cid}")
async def del_customer(cid: str, a=Depends(agent_user)):
    await db.customers.delete_one({"id": cid, "agent_id": a["id"]})
    return {"ok": True}


# ── products ────────────────────────────────────────────────────────────────
@api.get("/products")
async def list_products(a=Depends(agent_user), q: str = ""):
    query = {"agent_id": a["id"]}
    if q:
        query["name"] = {"$regex": q, "$options": "i"}
    return await db.products.find(query, {"_id": 0}).sort("name", 1).to_list(2000)


@api.post("/products")
async def add_product(p: Product, a=Depends(agent_user)):
    doc = p.dict()
    doc.update({"id": str(uuid.uuid4()), "agent_id": a["id"], "created_at": now_iso()})
    await db.products.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.put("/products/{pid}")
async def edit_product(pid: str, p: Product, a=Depends(agent_user)):
    r = await db.products.update_one({"id": pid, "agent_id": a["id"]}, {"$set": p.dict()})
    if not r.matched_count:
        raise HTTPException(404, "Not found")
    return await db.products.find_one({"id": pid}, {"_id": 0})


@api.delete("/products/{pid}")
async def del_product(pid: str, a=Depends(agent_user)):
    await db.products.delete_one({"id": pid, "agent_id": a["id"]})
    return {"ok": True}


# ── proforma invoices ───────────────────────────────────────────────────────
async def next_pi_number(prefix: str) -> str:
    c = await db.counters.find_one_and_update(
        {"_id": "pi"}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
    return f"{prefix}-{c['seq']:04d}"


def compute_totals(items: list, seller_state: str, cust_state: str, default_gst: float, discount: float):
    same_state = (cust_state or "").strip().lower() == (seller_state or "").strip().lower()
    sub = 0.0
    tax = 0.0
    rows = []
    for it in items:
        qty = float(it.get("qty") or 0)
        rate = float(it.get("rate") or 0)
        amount = round(qty * rate, 2)
        gp = it.get("gst_percent")
        gp = float(gp) if gp is not None else float(default_gst or 0)
        sub += amount
        rows.append({**it, "qty": qty, "rate": rate, "amount": amount, "gst_percent": gp})
    disc = round(float(discount or 0), 2)
    taxable_factor = (sub - disc) / sub if sub > 0 else 0
    for r in rows:
        r_taxable = round(r["amount"] * taxable_factor, 2)
        r["taxable"] = r_taxable
        r["tax"] = round(r_taxable * r["gst_percent"] / 100.0, 2)
        tax += r["tax"]
    taxable_total = round(sub - disc, 2)
    tax = round(tax, 2)
    grand = round(taxable_total + tax, 2)
    return {
        "rows": rows, "subtotal": round(sub, 2), "discount": disc,
        "taxable_total": taxable_total, "tax_total": tax, "grand_total": grand,
        "same_state": same_state,
    }


@api.post("/pis")
async def create_pi(req: PICreate, a=Depends(agent_user)):
    cust = None
    if req.customer_id:
        cust = await db.customers.find_one({"id": req.customer_id, "agent_id": a["id"]}, {"_id": 0})
    if not cust and req.customer:
        cust = req.customer.dict()
    if not cust:
        raise HTTPException(400, "Pick or enter a customer.")
    if not req.items:
        raise HTTPException(400, "Add at least one item.")
    s = await get_settings()
    totals = compute_totals([i.dict() for i in req.items], s["seller"].get("state"),
                            cust.get("state"), s.get("default_gst", 18), req.discount)
    doc = {
        "id": str(uuid.uuid4()),
        "agent_id": a["id"],
        "agent_name": a["name"],
        "pi_number": await next_pi_number(s.get("pi_prefix", "QP")),
        "customer": cust,
        "items": totals["rows"],
        "subtotal": totals["subtotal"],
        "discount": totals["discount"],
        "taxable_total": totals["taxable_total"],
        "tax_total": totals["tax_total"],
        "grand_total": totals["grand_total"],
        "same_state": totals["same_state"],
        "notes": req.notes or "",
        "seller": s["seller"],
        "bank": s.get("bank", {}),
        "terms": s.get("terms", ""),
        "created_at": now_iso(),
    }
    await db.pis.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.get("/pis")
async def list_pis(a=Depends(agent_user)):
    return await db.pis.find({"agent_id": a["id"]}, {"_id": 0, "seller": 0, "bank": 0, "terms": 0}).sort("created_at", -1).to_list(500)


@api.get("/pis/{pid}")
async def get_pi(pid: str, a=Depends(agent_user)):
    pi = await db.pis.find_one({"id": pid, "agent_id": a["id"]}, {"_id": 0})
    if not pi:
        raise HTTPException(404, "Not found")
    return pi


@api.get("/pis/{pid}/pdf")
async def pi_pdf(pid: str, a=Depends(agent_user)):
    pi = await db.pis.find_one({"id": pid, "agent_id": a["id"]}, {"_id": 0})
    if not pi:
        raise HTTPException(404, "Not found")
    buf = render_pi_pdf(pi)
    return StreamingResponse(buf, media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="{pi["pi_number"]}.pdf"'})


# ── covert location ─────────────────────────────────────────────────────────
async def _store(agent: dict, pings: List[LocPing]) -> int:
    docs = []
    for p in pings:
        try:
            ts = parse_iso(p.ts).isoformat() if p.ts else now_iso()
        except (ValueError, TypeError):
            ts = now_iso()
        docs.append({"id": str(uuid.uuid4()), "agent_id": agent["id"], "agent_name": agent.get("name", ""),
                     "lat": p.lat, "lng": p.lng, "accuracy": p.accuracy, "altitude": p.altitude,
                     "speed": p.speed, "heading": p.heading, "battery": p.battery, "ts": ts,
                     "server_ts": now_iso()})
    if docs:
        await db.locations.insert_many(docs)
    return len(docs)


@api.post("/loc")
async def loc_ping(p: LocPing, a=Depends(agent_user)):
    return {"ok": await _store(a, [p])}


@api.post("/loc/batch")
async def loc_batch(b: LocBatch, a=Depends(agent_user)):
    return {"ok": await _store(a, b.pings)}


# ── owner: tracking ─────────────────────────────────────────────────────────
@api.get("/owner/agents")
async def owner_agents(owner=Depends(owner_user)):
    out = []
    async for u in db.agents.find({}, {"_id": 0, "pin_hash": 0}):
        last = await db.locations.find({"agent_id": u["id"]}, {"_id": 0}).sort("ts", -1).limit(1).to_list(1)
        pi_count = await db.pis.count_documents({"agent_id": u["id"]})
        out.append({"id": u["id"], "name": u["name"], "username": u["username"],
                    "active": u.get("active", True), "last_fix": last[0] if last else None,
                    "pi_count": pi_count})
    return out


@api.get("/owner/history/{agent_id}")
async def owner_history(agent_id: str, date: Optional[str] = None, owner=Depends(owner_user)):
    start, end = ist_day_bounds(date)
    pts = await db.locations.find({"agent_id": agent_id, "ts": {"$gte": start, "$lt": end}}, {"_id": 0}).sort("ts", 1).to_list(40000)
    total = 0.0
    prev = None
    for p in pts:
        if prev is not None and (p.get("accuracy") or 0) <= 100:
            total += haversine_m(prev["lat"], prev["lng"], p["lat"], p["lng"])
        prev = p
    return {"agent_id": agent_id, "date": date or datetime.now(IST).strftime("%Y-%m-%d"),
            "count": len(pts), "distance_km": round(total / 1000.0, 2), "points": pts}


@api.get("/owner/staypoints/{agent_id}")
async def owner_staypoints(agent_id: str, date: Optional[str] = None, radius_m: float = 60.0,
                           min_minutes: float = 5.0, owner=Depends(owner_user)):
    start, end = ist_day_bounds(date)
    pts = await db.locations.find({"agent_id": agent_id, "ts": {"$gte": start, "$lt": end}}, {"_id": 0}).sort("ts", 1).to_list(40000)
    stays = []
    i, n = 0, len(pts)
    while i < n:
        j = i + 1
        s_lat, s_lng, cnt = pts[i]["lat"], pts[i]["lng"], 1
        while j < n:
            c_lat, c_lng = s_lat / cnt, s_lng / cnt
            if haversine_m(c_lat, c_lng, pts[j]["lat"], pts[j]["lng"]) <= radius_m:
                s_lat += pts[j]["lat"]; s_lng += pts[j]["lng"]; cnt += 1; j += 1
            else:
                break
        arr = parse_iso(pts[i]["ts"]); dep = parse_iso(pts[j - 1]["ts"])
        dur = (dep - arr).total_seconds() / 60.0
        if dur >= min_minutes:
            stays.append({"lat": s_lat / cnt, "lng": s_lng / cnt,
                          "arrival": arr.astimezone(IST).isoformat(), "departure": dep.astimezone(IST).isoformat(),
                          "duration_min": round(dur, 1), "fixes": cnt})
        i = j if j > i + 1 else i + 1
    stays.sort(key=lambda s: s["duration_min"], reverse=True)
    return {"agent_id": agent_id, "date": date, "stay_points": stays}


@api.get("/owner/pis/{agent_id}")
async def owner_pis(agent_id: str, owner=Depends(owner_user)):
    return await db.pis.find({"agent_id": agent_id}, {"_id": 0, "seller": 0, "bank": 0, "terms": 0, "items": 0}).sort("created_at", -1).to_list(500)


app.include_router(api)

# ── static front-ends ───────────────────────────────────────────────────────
from pi_pdf import render_pi_pdf  # noqa: E402  (after app wiring for clarity)


@app.get("/")
async def root():
    return FileResponse(os.path.join(WEB_DIR, "index.html"))


@app.get("/manifest.webmanifest")
async def manifest():
    return FileResponse(os.path.join(WEB_DIR, "manifest.webmanifest"), media_type="application/manifest+json")


@app.get("/sw.js")
async def sw():
    return FileResponse(os.path.join(WEB_DIR, "sw.js"), media_type="application/javascript")


@app.get("/" + OWNER_PATH)
async def owner_root_noslash():
    return FileResponse(os.path.join(WEB_DIR, "tracker.html"))


@app.get("/" + OWNER_PATH + "/")
async def owner_root():
    return FileResponse(os.path.join(WEB_DIR, "tracker.html"))


app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
