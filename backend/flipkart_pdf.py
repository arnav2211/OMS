"""Read Flipkart "invoice + label" PDFs (one shipment per page: the shipping
label on top, the tax invoice below). Pure text parsing, no DB, so it can be
tested on its own. Everything is read from what pypdf extracts."""
import re

_FK_OID = re.compile(r"\bOD\d{15,21}\b")

STATE_CODES = {
    "AN": "Andaman and Nicobar Islands", "AP": "Andhra Pradesh", "AR": "Arunachal Pradesh", "AS": "Assam",
    "BR": "Bihar", "CH": "Chandigarh", "CT": "Chhattisgarh", "CG": "Chhattisgarh", "DN": "Dadra and Nagar Haveli and Daman and Diu",
    "DD": "Dadra and Nagar Haveli and Daman and Diu", "DL": "Delhi", "GA": "Goa", "GJ": "Gujarat", "HR": "Haryana",
    "HP": "Himachal Pradesh", "JK": "Jammu and Kashmir", "JH": "Jharkhand", "KA": "Karnataka", "KL": "Kerala",
    "LA": "Ladakh", "LD": "Lakshadweep", "MP": "Madhya Pradesh", "MH": "Maharashtra", "MN": "Manipur",
    "ML": "Meghalaya", "MZ": "Mizoram", "NL": "Nagaland", "OR": "Odisha", "OD": "Odisha", "PY": "Puducherry",
    "PB": "Punjab", "RJ": "Rajasthan", "SK": "Sikkim", "TN": "Tamil Nadu", "TG": "Telangana", "TS": "Telangana",
    "TR": "Tripura", "UP": "Uttar Pradesh", "UT": "Uttarakhand", "UK": "Uttarakhand", "WB": "West Bengal",
}
_COURIERS = [("e-kart", "Ekart"), ("ekart", "Ekart"), ("delhivery", "Delhivery"), ("xpressbees", "Xpressbees"),
             ("ecom express", "Ecom Express"), ("shadowfax", "Shadowfax"), ("blue dart", "Blue Dart"),
             ("bluedart", "Blue Dart"), ("dtdc", "DTDC"), ("india post", "India Post")]
# invoice rows that are charges, not products
_CHARGE_ROW = re.compile(r"handling fee|shipping charge|delivery charge|convenience fee|cod charge", re.I)


def looks_like_flipkart(text: str) -> bool:
    t = text or ""
    return bool(_FK_OID.search(t)) and bool(re.search(r"AWB No|Ordered [Tt]hrough|Flipkart", t))


def _one(text):
    return " ".join((text or "").split())


def _num(s):
    try:
        return float(str(s).replace(",", ""))
    except (TypeError, ValueError):
        return 0.0


_SIZE = re.compile(r"(\d+(?:\.\d+)?)\s*(ml|ltr|litre|liter|l|kg|gm|gms|g)\b", re.I)


def full_name(name, sku):
    """Flipkart cuts the product title on the invoice (e.g. "... Oil 500" with no unit).
    Put the pack size back from the SKU ("...-500ML") so the name says "500 ml"."""
    name = re.sub(r"\s+", " ", (name or "")).strip(" |")
    m = _SIZE.search(sku or "")
    if not m or _SIZE.search(name):
        return name
    num, unit = m.group(1), m.group(2).lower()
    unit = {"ltr": "L", "litre": "L", "liter": "L", "l": "L", "gms": "g", "gm": "g"}.get(unit, unit)
    if re.search(r"\b" + re.escape(num) + r"$", name):
        return name + " " + unit
    return f"{name} {num} {unit}"


def parse_page(text: str):
    """One label+invoice page -> order dict, or None when the page has no Flipkart order."""
    flat = _one(text)
    m = _FK_OID.search(flat)
    if not m:
        return None
    oid = m.group(0)
    label = flat.split("Tax Invoice")[0]          # the label part, above the invoice
    out = {"flipkart_order_id": oid}
    a = re.search(r"AWB No\.?\s*:?\s*([A-Z0-9]{8,25})", flat)
    out["awb"] = a.group(1) if a else ""
    low = label.lower()
    out["courier"] = next((name for key, name in _COURIERS if key in low), "")
    out["is_cod"] = bool(re.search(r"\bCOD\b", label)) and not re.search(r"\bPREPAID\b", label, re.I)
    d = re.search(r"Order Date:\s*(\d{2})-(\d{2})-(\d{4}),?\s*(\d{1,2}):(\d{2})\s*([AP]M)", flat)
    if d:
        dd, mm, yy, hh, mi, ap = d.groups()
        h = int(hh) % 12 + (12 if ap == "PM" else 0)
        out["order_date"] = f"{yy}-{mm}-{dd}T{h:02d}:{mi}:00+05:30"
    inv = re.search(r"Invoice No:\s*([A-Z0-9]+)", flat)
    out["invoice_no"] = inv.group(1) if inv else ""
    for key, tag in (("handover_by", "HBD"), ("promise_date", "CPD")):
        x = re.search(tag + r":\s*(\d{1,2})\s*-\s*(\d{1,2})", flat)
        out[key] = f"{int(x.group(1)):02d}-{int(x.group(2)):02d}" if x else ""
    # Buyer: the label's address block (the invoice copy breaks words mid-line)
    b = re.search(r"Shipping/Customer address:\s*(?:Name:\s*)?(.*?)(?:Not for resale|Printed at|Sold By|$)", text or "", re.S)
    block = _one((b.group(1) if b else "").replace("\n", " "))
    block = re.sub(r"\s+,", ",", block)
    pm = re.search(r"(.*?)\s*-\s*(\d{6})\s*,?\s*IN-([A-Z]{2})", block)
    name, street, city, pin, state = "", "", "", "", ""
    if pm:
        before, pin, sc = pm.group(1), pm.group(2), pm.group(3)
        state = STATE_CODES.get(sc, sc)
        parts = [p.strip() for p in before.split(",") if p.strip()]
        if parts:
            name = parts[0]
            city = parts[-1] if len(parts) > 1 else ""
            street = ", ".join(parts[1:-1]) if len(parts) > 2 else ""
    out.update({"name": name, "street": street, "city": city, "pincode": pin, "state": state})
    lines = [x for x in [street, f"{city}, {state} - {pin}" if city else (f"{state} - {pin}" if pin else "")] if x]
    out["address"] = ", ".join(lines)
    out["address_public"] = ", ".join(x for x in [city, state] if x) + (f" - {pin}" if pin else "")
    # Items: invoice rows end with "HSN: n | tax% | CESS: n%" then qty and the money columns
    items = []
    tbl = flat
    h = re.search(r"\bCESS\s+Total\b", flat)
    if h:
        tbl = flat[h.end():]
    tbl = tbl.split("TOTAL QTY")[0]
    pos = 0
    for r in re.finditer(r"HSN:\s*(\d+)\s*\|.*?CESS:\s*[\d.]+%\s*((?:-?[\d,]+(?:\.\d+)?\s*){4,9})", tbl):
        desc = _one(tbl[pos:r.start()])
        pos = r.end()
        nums = r.group(2).split()
        # a charge row ("Handling Fee 1 0.00 ...") can sit before the product text
        desc = re.sub(r"^.*?(?:Handling Fee|Shipping Charges?)\s+(?:-?[\d.]+\s+)+", "", desc)
        if _CHARGE_ROW.search(desc):
            continue
        parts = [p.strip() for p in desc.split("|") if p.strip()]
        parts = [p for p in parts if not re.match(r"(Not eligible for return|IMEI/SrNo)", p, re.I)]
        qty = int(_num(nums[0])) or 1
        total = _num(nums[-1])
        sku = parts[1] if len(parts) > 1 else ""
        items.append({"product_name": full_name(parts[0] if parts else desc, sku), "sku": sku,
                      "hsn": r.group(1), "quantity": qty, "unit": "pcs",
                      "unit_price": round(total / qty, 2), "amount": round(total, 2)})
    if not items:
        # fall back to the label's "SKU ID | Description QTY" table
        s = re.search(r"SKU ID \| Description\s*QTY\s*(.*?)\s*" + re.escape(out["awb"] or "Tax Invoice"), flat)
        if s:
            for it in re.finditer(r"(\d+)\s+(.+?)\s+(\d+)(?=\s+\d+\s|\s*$)", s.group(1)):
                sku, _, title = it.group(2).partition("|")
                items.append({"product_name": full_name(title.strip() or sku.strip(), sku.strip()), "sku": sku.strip(), "quantity": int(it.group(3)),
                              "unit": "pcs", "unit_price": 0, "amount": 0})
    out["items"] = items
    tp = re.search(r"TOTAL PRICE:\s*([\d,]+(?:\.\d+)?)", flat)
    out["grand_total"] = _num(tp.group(1)) if tp else round(sum(i["amount"] for i in items), 2)
    return out


def parse_flipkart_pdf_pages(pages):
    """pages: list of page texts. Returns orders keyed by AWB (one per shipment),
    falling back to the order id when a page has no AWB."""
    found = {}
    for t in pages:
        o = parse_page(t)
        if o:
            found.setdefault(o["awb"] or o["flipkart_order_id"], o)
    return list(found.values())
