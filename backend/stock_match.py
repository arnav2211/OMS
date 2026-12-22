"""Match the team's formulation shorthand to stock-app cans.

The team writes formulations like ``cit 2 20+ 2.5 citrus tp`` or
``lav j 600+ 400 daisy``: a name (often abbreviated, sometimes with a grade or
supplier letter), a quantity before or after it, pieces joined with ``+``.
This module parses that text into components and matches each one to a stock
item, and learns from past orders which stock items each product usually uses.

Pure functions only (no DB, no HTTP) so it can be tested on its own.
"""
import re
from collections import Counter, defaultdict

# Shorthand seen in past orders that is not a plain prefix of the stock name.
ALIAS = {
    "lg": "lemongrass", "lemon grass": "lemongrass",
    "gerinol": "geraniol", "geranol": "geraniol", "gernol": "geraniol",
    "1556": "1566",                 # orders write Mogra 1556, the stock item is "Mogra 1566"
    "safron": "saffron", "kesar": "kesar", "havan": "hawan",
    "nilgiri": "eucalyptus", "kapoor": "camphor", "alphox": "alfox",
    "chandan": "sandal", "sandalwood": "sandal", "jasmin": "jasmine", "jas": "jasmine",
    "lavander": "lavender", "lavendar": "lavender", "citronela": "citronella",
    "ajwan": "ajwain", "mogara": "mogra", "lobhan": "loban", "dhm": "dhoom",
}
# Words that never identify a can by themselves.
NAME_STOP = {"oil", "oils", "essential", "pure", "natural", "the", "and", "with", "for"}
# Words in a product name that don't say which oil it is.
PRODUCT_STOP = NAME_STOP | {"fragrance", "fragrances", "aroma", "organic", "perfume", "car", "room",
                            "freshener", "flavour", "flavor", "sweet", "cold", "pressed", "virgin",
                            "extra", "therapeutic", "grade", "attar", "blend", "blended"}
UNIT_WORDS = {"ml": "mL", "l": "L", "lt": "L", "ltr": "L", "ltrs": "L", "lit": "L", "litre": "L", "liter": "L",
              "kg": "kg", "kgs": "kg", "g": "g", "gm": "g", "gms": "g", "gram": "g", "grams": "g"}
# A piece containing these is a note to the packer, not an ingredient.
NOTE_WORDS = {"container", "bottle", "bottles", "sample", "label", "labels", "sticker", "packing", "pack", "box"}

_NUM = re.compile(r"^\d+(?:\.\d+)?$")


def _words(text: str):
    """Lower-case tokens; splits letter/digit runs (``lg2`` -> lg, 2; ``tp5`` -> tp, 5; ``.5`` -> 0.5)."""
    t = (text or "").lower().replace("&", " ")
    t = re.sub(r"[()\[\]{},;:*\"'`]", " ", t)
    t = re.sub(r"\bt\s*-?\s*80\b", " tween 80 ", t)      # "t80" / "t 80" = Tween 80 (diluent)
    out = []
    for raw in t.split():
        for part in re.findall(r"\d*\.\d+|\d+|[a-z]+", raw):
            out.append("0" + part if part.startswith(".") else part)
    return out


def item_tokens(item_name: str):
    return [w for w in _words(item_name) if w not in NAME_STOP]


def _canon(tok: str) -> str:
    return ALIAS.get(tok, tok)


def _tok_match(q: str, w: str) -> bool:
    """Does query token q name item word w? (exact, alias, or a 3+ letter prefix)"""
    q = _canon(q)
    if q == w:
        return True
    if _NUM.match(q) or _NUM.match(w):
        return False
    return len(q) >= 3 and q not in NO_PREFIX and w.startswith(q)


# Shorthand that is a supplier/brand tag in their writing, never the start of a name
# ("camphor pin" is not Pine 1).
NO_PREFIX = {"pin", "khs", "ash", "rak"}

# Words that ride along in a piece without naming anything ("daisy rest", "pin new").
FILLER = {"rest", "new", "old", "drp", "drop", "drops", "retail", "bott", "half", "only", "sir", "made", "by"}


def score_item(qtoks, item_name: str, supplier_code: str = ""):
    """Score one stock item against a piece's tokens.
    Returns dict(hits, coverage, sup, used, first, loose) or None when it doesn't name the item.
    first = the item's first word was hit; loose = unknown words left over in the piece."""
    words = item_tokens(item_name)
    if not words:
        return None
    used, hit_words, strong = set(), set(), False
    for wi, w in enumerate(words):
        if wi in hit_words:
            continue
        for qi, q in enumerate(qtoks):
            if qi in used:
                continue
            nxt = words[wi + 1] if wi + 1 < len(words) else None
            if nxt and not _NUM.match(nxt) and len(q) >= 6 and q == w + nxt:
                used.add(qi); hit_words.update({wi, wi + 1}); strong = True   # "aloevera" = Aloe Vera
                break
            if _tok_match(q, w):
                used.add(qi); hit_words.add(wi)
                # a lone 1-2 letter token ("t" of t80, "as") is too weak to name a can;
                # a 4-digit code (Mogra 1566, DPT 1185) is strong on its own.
                if (not _NUM.match(w) and len(_canon(q)) >= 3) or (_NUM.match(w) and len(w) >= 4):
                    strong = True
                break
    if len(hit_words) >= 2 and any(not _NUM.match(words[i]) for i in hit_words):
        strong = True
    if len(words) == 1 and hit_words:
        strong = True                                  # "pg", "poly", "dew": the whole name
    if not strong:
        return None
    sup = (supplier_code or "").lower()
    sup_hit = 0
    if sup:
        for qi, q in enumerate(qtoks):
            if qi not in used and q == sup:
                used.add(qi); sup_hit = 1
                break
    return {"hits": len(hit_words), "coverage": len(hit_words) / len(words), "sup": sup_hit,
            "used": used, "first": 0 in hit_words,
            "loose": [q for qi, q in enumerate(qtoks) if qi not in used and not _NUM.match(q)
                      and len(q) >= 3 and q not in UNIT_WORDS and q not in FILLER]}


def best_items(qtoks, catalog, limit=5, related=None, suppliers=()):
    """Rank (item_name, supplier) pairs for a piece's tokens, dropping weak guesses:
    - matching only a later word of the name ("king" -> Sandal King) counts only on a
      line of that oil;
    - an unknown word left over ("real rose", "ocean blue") blocks a partial match.
    related: {item_name: weight} for the order line — also breaks ties toward its oil."""
    related = related or {}
    scored = []
    for name, sup in catalog:
        s = score_item(qtoks, name, sup)
        if not s:
            continue
        loose = [q for q in s["loose"] if q not in suppliers]
        if not s["first"] and related.get(name, 0) < 2:
            continue
        if loose and s["coverage"] < 1:
            continue
        scored.append((s, name, sup))
    scored.sort(key=lambda x: (-x[0]["hits"], -x[0]["sup"], -related.get(x[1], 0), -x[0]["coverage"], x[1].lower()))
    return scored[:limit]


def norm_unit(u: str):
    u = (u or "").strip().lower()
    m = re.match(r"^(\d+(?:\.\d+)?)?\s*([a-z]+)", u)
    w = m.group(2) if m else u
    return UNIT_WORDS.get(w)


def line_base_qty(qty, unit):
    """Line quantity in L or kg (None when unknown, e.g. pcs). Returns (qty, family) family in {'vol','mass'}."""
    u = norm_unit(unit)
    try:
        q = float(qty or 0)
    except (TypeError, ValueError):
        q = 0
    if u in ("L", "mL"):
        return ((q / 1000 if u == "mL" else q) or None, "vol")
    if u in ("kg", "g"):
        return ((q / 1000 if u == "g" else q) or None, "mass")
    return (None, "vol")


def guess_unit(n: float, line_qty, family: str):
    """Amounts in the text carry no unit. If it fits inside the line's size it's L/kg,
    otherwise mL/g (``600+400`` on a 1 L line = mL; ``20+5`` on a 25 L line = L)."""
    big, small = ("kg", "g") if family == "mass" else ("L", "mL")
    if line_qty:
        return big if n <= line_qty * 1.05 else small
    return big if n < 1 else small


def split_pieces(text: str):
    pieces = []
    for seg in re.split(r"[\n/]|\+|(?<=%)", text or ""):
        seg = re.sub(r"^\s*\d+\)\s*", "", seg)       # "1) e tp"
        if seg.strip():
            pieces.append(seg.strip())
    return pieces


def _to_base(qty, unit):
    """qty in L/kg."""
    return qty / 1000 if unit in ("mL", "g") else qty


def word_key(text: str) -> str:
    """The words of a piece without its numbers/units: the key a taught word is saved under
    ("200 t80" -> "tween", "cho bs 1800" -> "cho bs")."""
    toks = [t for t in _words(text) if not _NUM.match(t) and t not in UNIT_WORDS]
    return " ".join(toks)


def parse_formulation(text, catalog, line_qty=None, line_unit=None, related=None, taught=None):
    """Split formulation text into components and match each to a stock item.

    catalog: list of (item_name, supplier_code) pairs that are in stock.
    related: {item_name: weight} for this line (its oil / learned usage) — used to break
    ties and to resolve a bare supplier code ("hs") to that supplier's can of this oil.
    taught: {word_key: {"item_name", "supplier_code"} or {"none": True}} — words the admin
    taught once ("cb" -> Coconut Base; "khunkar" -> not in the stock app yet).
    Returns [{text, label, key, item_name, supplier_code, qty, unit, score, taught, none}];
    item_name None when nothing matched (shown to the user as "not in stock").
    """
    taught = taught or {}
    related = related or {}
    lq, fam = line_base_qty(line_qty, line_unit)
    big = "kg" if fam == "mass" else "L"
    suppliers = {(sup or "").lower() for _, sup in catalog if sup}
    out = []
    for piece in split_pieces(text):
        pct = None
        m = re.search(r"(\d+(?:\.\d+)?)\s*%", piece)
        if m:
            pct = float(m.group(1))
            piece_names = piece[:m.start()] + piece[m.end():]
        else:
            piece_names = piece
        toks = _words(piece_names)
        if not toks or any(t in NOTE_WORDS for t in toks):
            continue
        unit_after, name_toks = {}, []
        for i, t in enumerate(toks):
            if t in UNIT_WORDS and i > 0 and _NUM.match(toks[i - 1]):
                unit_after[i - 1] = UNIT_WORDS[t]     # "1.9 lit", "100ml"
                continue
            name_toks.append((i, t))
        qtoks = [t for _, t in name_toks]
        key = " ".join(t for t in qtoks if not _NUM.match(t))
        tw = taught.get(key) if key else None
        item, sup, used, score, none = None, None, set(), 0, False
        ranked = [] if tw else best_items(qtoks, catalog, limit=1, related=related, suppliers=suppliers)
        if tw:
            none = bool(tw.get("none"))
            if not none:
                item, sup, score = tw.get("item_name"), tw.get("supplier_code") or None, 9
            used = {qi for qi, t in enumerate(qtoks) if not _NUM.match(t)}
        elif ranked:
            (sc, item, sup) = ranked[0]
            used, score = sc["used"], sc["hits"]
        else:
            # bare supplier code ("hs 700", "able") = that supplier's can of this line's oil
            sup_toks = [qi for qi, t in enumerate(qtoks) if t in suppliers]
            if sup_toks and related:
                code = qtoks[sup_toks[0]]
                cands = sorted(((related.get(n, 0), n, s) for n, s in catalog if (s or "").lower() == code
                                and related.get(n, 0) >= 2), key=lambda x: -x[0])
                if cands:
                    item, sup, used, score = cands[0][1], cands[0][2], {sup_toks[0]}, 1
        # the number not used in the item name is the amount; prefer the one before the name
        alpha_pos = [i for i, t in name_toks if not _NUM.match(t)]
        first_name_pos = min([name_toks[qi][0] for qi in used] or alpha_pos or [len(toks)])
        free = [(name_toks[qi][0], t) for qi, (_, t) in enumerate(name_toks)
                if qi not in used and _NUM.match(t)]
        before = [x for x in free if x[0] < first_name_pos]
        after = [x for x in free if x[0] > first_name_pos]
        pick = before[-1] if before else (after[0] if after else None)
        qty, unit = None, None
        if pct is not None and lq:
            qty, unit = round(lq * pct / 100, 4), big
        elif pick:
            qty = float(pick[1])
            unit = unit_after.get(pick[0]) or guess_unit(qty, lq, fam)
        label = " ".join(t for t in qtoks if not _NUM.match(t)) or piece
        out.append({"text": piece, "label": label, "key": key, "item_name": item, "supplier_code": sup,
                    "qty": qty, "unit": unit, "score": score, "taught": bool(tw), "none": none})
    # one ingredient missing its amount: it is the rest of the line ("king 1.5 + daisy" on 3 L)
    missing = [c for c in out if c["item_name"] and c["qty"] is None]
    if lq and len(missing) == 1:
        rest = lq - sum(_to_base(c["qty"], c["unit"]) for c in out if c["qty"] is not None)
        if rest > 0:
            c = missing[0]
            if rest < 1:
                c["qty"], c["unit"] = round(rest * 1000, 2), ("g" if big == "kg" else "mL")
            else:
                c["qty"], c["unit"] = round(rest, 4), big
            c["filled"] = True
    return out


def product_key(product_name: str) -> str:
    """'Citronella oil ' / 'citronella Oil' -> 'citronella'. Groups history by the oil itself."""
    ws = [w for w in _words(product_name) if w not in PRODUCT_STOP and not _NUM.match(w)]
    return " ".join(ws[:3])


def learn(lines, catalog, taught=None):
    """lines: iterable of (product_name, formulation_text).
    Returns {product_key: [(item_name, count), ...]} — the stock items each product
    has actually used, most frequent first."""
    by_key = defaultdict(Counter)
    for product, text in lines:
        k = product_key(product)
        if not k or not (text or "").strip():
            continue
        seen = set()
        rel = related_items(product, {}, [n for n, _ in catalog])
        for c in parse_formulation(text, catalog, related=rel, taught=taught):
            if c["item_name"] and c["item_name"] not in seen:
                seen.add(c["item_name"])
                by_key[k][c["item_name"]] += 1
    return {k: cnt.most_common(8) for k, cnt in by_key.items()}


def related_items(product_name, learned, catalog_names):
    """Stock item names that belong to this line: same oil by name, then learned usage."""
    k = product_key(product_name)
    ptoks = k.split()
    rel = {}
    if ptoks:
        for name in catalog_names:
            words = item_tokens(name)
            if words and any(_tok_match(p, words[0]) for p in ptoks):
                rel[name] = max(rel.get(name, 0), 3)
    for name, cnt in (learned.get(k) or []):
        if name in rel:
            rel[name] = 3 + min(cnt, 90) / 100      # same oil AND what we actually use most
        elif cnt >= 2 or not rel:
            rel[name] = 2 if cnt >= 3 else 1
    return rel
