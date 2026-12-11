"""Clean, professional Proforma Invoice PDF (reportlab, one page)."""
import io
from datetime import datetime, timezone, timedelta

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.platypus import (SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_RIGHT, TA_CENTER, TA_LEFT

IST = timezone(timedelta(hours=5, minutes=30))
INK = colors.HexColor("#0f172a")
MUTE = colors.HexColor("#64748b")
LINE = colors.HexColor("#e2e8f0")
BAND = colors.HexColor("#f1f5f9")
BRAND = colors.HexColor("#0e7490")

_ss = getSampleStyleSheet()


def _p(text, size=9, color=INK, bold=False, align=TA_LEFT, leading=None):
    st = ParagraphStyle("x", parent=_ss["Normal"], fontName="Helvetica-Bold" if bold else "Helvetica",
                        fontSize=size, textColor=color, alignment=align, leading=leading or size + 3)
    return Paragraph(str(text or "").replace("\n", "<br/>"), st)


def _money(v):
    try:
        return f"{float(v):,.2f}"
    except Exception:
        return "0.00"


def _num_words(n):
    # Indian numbering words for the rupee amount.
    n = int(round(float(n or 0)))
    if n == 0:
        return "Zero Rupees Only"
    ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
            "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen",
            "Eighteen", "Nineteen"]
    tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]

    def two(x):
        if x < 20:
            return ones[x]
        return tens[x // 10] + ((" " + ones[x % 10]) if x % 10 else "")

    def three(x):
        h = x // 100
        r = x % 100
        s = ""
        if h:
            s += ones[h] + " Hundred"
            if r:
                s += " "
        if r:
            s += two(r)
        return s

    parts = []
    crore = n // 10000000; n %= 10000000
    lakh = n // 100000; n %= 100000
    thou = n // 1000; n %= 1000
    hund = n
    if crore:
        parts.append(two(crore) + " Crore")
    if lakh:
        parts.append(two(lakh) + " Lakh")
    if thou:
        parts.append(two(thou) + " Thousand")
    if hund:
        parts.append(three(hund))
    return " ".join(parts).strip() + " Rupees Only"


def render_pi_pdf(pi: dict) -> io.BytesIO:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm,
                            topMargin=12 * mm, bottomMargin=12 * mm, title=pi.get("pi_number", "PI"))
    seller = pi.get("seller", {})
    cust = pi.get("customer", {})
    bank = pi.get("bank", {})
    story = []

    # ── header: seller block + PI meta ──
    brand = seller.get("brand") or seller.get("name") or "Proforma Invoice"
    seller_lines = [
        _p(brand, size=18, bold=True, color=BRAND, leading=20),
        _p(seller.get("name", ""), size=9, bold=True),
        _p(seller.get("address", ""), size=8.5, color=MUTE),
    ]
    sl = []
    if seller.get("gstin"):
        sl.append(f"GSTIN: {seller['gstin']}")
    if seller.get("phone"):
        sl.append(f"Ph: {seller['phone']}")
    if seller.get("email"):
        sl.append(seller["email"])
    if sl:
        seller_lines.append(_p("  |  ".join(sl), size=8.5, color=MUTE))

    created = pi.get("created_at")
    try:
        dstr = datetime.fromisoformat(str(created).replace("Z", "+00:00")).astimezone(IST).strftime("%d %b %Y")
    except Exception:
        dstr = datetime.now(IST).strftime("%d %b %Y")
    meta = Table([
        [_p("PROFORMA INVOICE", size=12, bold=True, align=TA_RIGHT, color=INK)],
        [_p(f"No: <b>{pi.get('pi_number','')}</b>", size=9.5, align=TA_RIGHT)],
        [_p(f"Date: {dstr}", size=9.5, align=TA_RIGHT, color=MUTE)],
    ], colWidths=[62 * mm])
    meta.setStyle(TableStyle([("TOPPADDING", (0, 0), (-1, -1), 1), ("BOTTOMPADDING", (0, 0), (-1, -1), 1)]))

    header = Table([[seller_lines, meta]], colWidths=[116 * mm, 62 * mm])
    header.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                                ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))
    story.append(header)
    story.append(Spacer(1, 8))
    story.append(Table([[""]], colWidths=[178 * mm], style=TableStyle([("LINEBELOW", (0, 0), (-1, -1), 1.2, BRAND)])))
    story.append(Spacer(1, 8))

    # ── bill to ──
    cl = [_p("BILL TO", size=8, bold=True, color=MUTE), _p(cust.get("name", ""), size=11, bold=True)]
    addr = ", ".join(x for x in [cust.get("address"), cust.get("city"), cust.get("state"), cust.get("pincode")] if x)
    if addr:
        cl.append(_p(addr, size=9, color=INK))
    cc = []
    if cust.get("phone"):
        cc.append(f"Ph: {cust['phone']}")
    if cust.get("gstin"):
        cc.append(f"GSTIN: {cust['gstin']}")
    if cust.get("email"):
        cc.append(cust["email"])
    if cc:
        cl.append(_p("  |  ".join(cc), size=8.5, color=MUTE))
    billto = Table([[cl]], colWidths=[178 * mm])
    billto.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), BAND), ("LEFTPADDING", (0, 0), (-1, -1), 8),
                                ("RIGHTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 6),
                                ("BOTTOMPADDING", (0, 0), (-1, -1), 6), ("ROUNDEDCORNERS", [4, 4, 4, 4])]))
    story.append(billto)
    story.append(Spacer(1, 10))

    # ── items table ──
    head = ["#", "Item", "HSN", "Qty", "Rate", "GST%", "Amount"]
    rows = [[_p(h, size=8.5, bold=True, color=colors.white,
               align=TA_RIGHT if h in ("Qty", "Rate", "GST%", "Amount") else TA_LEFT) for h in head]]
    for idx, it in enumerate(pi.get("items", []), 1):
        rows.append([
            _p(idx, size=9, align=TA_CENTER),
            _p(it.get("name", ""), size=9),
            _p(it.get("hsn", "") or "-", size=8.5, color=MUTE),
            _p(f"{it.get('qty', 0):g} {it.get('unit','') or ''}".strip(), size=9, align=TA_RIGHT),
            _p(_money(it.get("rate")), size=9, align=TA_RIGHT),
            _p(f"{it.get('gst_percent', 0):g}", size=9, align=TA_RIGHT),
            _p(_money(it.get("amount")), size=9, align=TA_RIGHT),
        ])
    items = Table(rows, colWidths=[8 * mm, 74 * mm, 18 * mm, 20 * mm, 22 * mm, 14 * mm, 22 * mm], repeatRows=1)
    items.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), BRAND),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("LINEBELOW", (0, 1), (-1, -1), 0.5, LINE),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
    ]))
    story.append(items)
    story.append(Spacer(1, 8))

    # ── totals ──
    same_state = pi.get("same_state", True)
    tax = float(pi.get("tax_total") or 0)
    tot_rows = [["Subtotal", _money(pi.get("subtotal"))]]
    if float(pi.get("discount") or 0) > 0:
        tot_rows.append(["Discount", "- " + _money(pi.get("discount"))])
        tot_rows.append(["Taxable", _money(pi.get("taxable_total"))])
    if same_state:
        tot_rows.append(["CGST", _money(tax / 2)])
        tot_rows.append(["SGST", _money(tax / 2)])
    else:
        tot_rows.append(["IGST", _money(tax)])
    tdata = [[_p(a, size=9, align=TA_RIGHT, color=MUTE), _p("Rs " + b, size=9, align=TA_RIGHT)] for a, b in tot_rows]
    tdata.append([_p("Grand Total", size=10.5, bold=True, align=TA_RIGHT),
                  _p("Rs " + _money(pi.get("grand_total")), size=10.5, bold=True, align=TA_RIGHT)])
    totals = Table(tdata, colWidths=[40 * mm, 34 * mm])
    totals.setStyle(TableStyle([("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                                ("LINEABOVE", (0, -1), (-1, -1), 0.8, INK),
                                ("TOPPADDING", (0, -1), (-1, -1), 5)]))
    story.append(Table([["", totals]], colWidths=[104 * mm, 74 * mm],
                       style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])))
    story.append(Spacer(1, 4))
    story.append(_p("Amount in words: <b>" + _num_words(pi.get("grand_total")) + "</b>", size=8.5, color=MUTE))
    story.append(Spacer(1, 12))

    # ── bank + terms + sign ──
    left = []
    bank_lines = [x for x in [
        ("Bank: " + bank.get("bank_name", "")) if bank.get("bank_name") else "",
        ("A/c Name: " + bank.get("account_name", "")) if bank.get("account_name") else "",
        ("A/c No: " + bank.get("account_no", "")) if bank.get("account_no") else "",
        ("IFSC: " + bank.get("ifsc", "")) if bank.get("ifsc") else "",
        ("Branch: " + bank.get("branch", "")) if bank.get("branch") else "",
    ] if x]
    if bank_lines:
        left.append(_p("BANK DETAILS", size=8, bold=True, color=MUTE))
        left.append(_p("\n".join(bank_lines), size=8.5))
        left.append(Spacer(1, 6))
    if pi.get("notes"):
        left.append(_p("NOTE", size=8, bold=True, color=MUTE))
        left.append(_p(pi["notes"], size=8.5))
        left.append(Spacer(1, 6))
    if pi.get("terms"):
        left.append(_p("TERMS", size=8, bold=True, color=MUTE))
        left.append(_p(pi["terms"], size=8, color=MUTE))

    right = [Spacer(1, 30), _p("For " + (seller.get("name") or brand), size=9, bold=True, align=TA_CENTER),
             Spacer(1, 22), _p("Authorised Signatory", size=8.5, color=MUTE, align=TA_CENTER)]
    foot = Table([[left, right]], colWidths=[118 * mm, 60 * mm])
    foot.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                              ("LINEABOVE", (1, 0), (1, 0), 0, colors.white)]))
    story.append(foot)
    story.append(Spacer(1, 8))
    story.append(_p("This is a proforma invoice and not a tax invoice. It does not constitute a demand for payment.",
                    size=7.5, color=MUTE, align=TA_CENTER))

    doc.build(story)
    buf.seek(0)
    return buf
