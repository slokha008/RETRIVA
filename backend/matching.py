import math
import re
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Set, Tuple

STOPWORDS: Set[str] = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has",
    "have", "in", "is", "it", "its", "lost", "found", "my", "near", "of",
    "on", "or", "some", "someone", "something", "that", "the", "this",
    "to", "was", "were", "with", "very", "item", "belonging", "missing",
}

SYNONYM_GROUPS: List[Set[str]] = [
    {"backpack", "rucksack", "knapsack", "daypack", "bag", "schoolbag"},
    {"handbag", "purse", "tote", "clutch", "satchel"},
    {"wallet", "billfold", "cardholder", "pouch"},
    {"phone", "smartphone", "mobile", "cellphone", "iphone", "android", "handset"},
    {"laptop", "notebook", "macbook", "ultrabook", "chromebook", "computer"},
    {"tablet", "ipad", "tab"},
    {"earbuds", "airpods", "earphones", "headphones", "headset", "pods"},
    {"glasses", "eyeglasses", "spectacles", "sunglasses", "shades", "specs"},
    {"watch", "smartwatch", "timepiece", "wristband", "fitbit"},
    {"key", "keys", "keychain", "keyring", "fob", "keyfob"},
    {"card", "id", "passport", "license", "badge", "permit", "document", "documents"},
    {"bottle", "flask", "thermos", "tumbler", "hydroflask"},
    {"umbrella", "parasol"},
    {"charger", "adapter", "cable", "powerbank"},
    {"jacket", "coat", "hoodie", "sweater", "windbreaker"},
    {"ring", "jewelry", "bracelet", "necklace", "chain", "earring"},
    {"black", "dark", "charcoal", "ebony", "jet"},
    {"white", "ivory", "cream", "offwhite"},
    {"blue", "navy", "cobalt", "azure", "denim"},
    {"red", "crimson", "maroon", "burgundy"},
    {"green", "olive", "sage", "emerald", "forest"},
    {"brown", "tan", "khaki", "beige", "camel", "leather"},
    {"grey", "gray", "silver", "slate", "metallic"},
    {"yellow", "gold", "golden", "mustard"},
    {"university", "college", "campus", "school", "institute"},
    {"station", "metro", "subway", "train", "railway", "platform"},
    {"airport", "terminal", "gate", "flight", "lounge"},
    {"cafe", "coffee", "restaurant", "diner", "canteen", "cafeteria"},
    {"library", "study", "reading"},
    {"park", "garden", "playground"},
    {"mall", "shopping", "store", "market"},
]

SYNONYM_MAP: Dict[str, str] = {}
for idx, group in enumerate(SYNONYM_GROUPS):
    canonical = f"__syn_{idx}_{sorted(group)[0]}"
    for word in group:
        SYNONYM_MAP[word] = canonical


def normalize_token(token: str) -> str:
    token = token.lower().strip()
    if len(token) > 3 and token.endswith("ies"):
        token = token[:-3] + "y"
    elif len(token) > 3 and token.endswith("es") and not token.endswith(("ses", "xes", "zes")):
        token = token[:-2]
    elif len(token) > 3 and token.endswith("s") and not token.endswith(("ss", "us", "is")):
        token = token[:-1]
    return token


def tokenize(text: Optional[str]) -> List[str]:
    if not text:
        return []
    raw_tokens = re.findall(r"[a-z0-9]+", text.lower())
    result = []
    for raw in raw_tokens:
        norm = normalize_token(raw)
        if len(norm) >= 2 and norm not in STOPWORDS:
            result.append(norm)
    return result


def canonicalize_tokens(tokens: List[str]) -> Set[str]:
    return {SYNONYM_MAP.get(tok, tok) for tok in tokens}


def fuzzy_text_ratio(a: Optional[str], b: Optional[str]) -> float:
    a_clean = " ".join(tokenize(a))
    b_clean = " ".join(tokenize(b))
    if not a_clean or not b_clean:
        return 0.0
    return SequenceMatcher(None, a_clean, b_clean).ratio()


def token_similarity(tokens_a: List[str], tokens_b: List[str]) -> Tuple[float, List[str]]:
    if not tokens_a or not tokens_b:
        return 0.0, []

    set_a = set(tokens_a)
    set_b = set(tokens_b)
    canon_a = canonicalize_tokens(tokens_a)
    canon_b = canonicalize_tokens(tokens_b)

    exact_overlap = set_a & set_b
    canon_overlap = canon_a & canon_b

    # Dice-like + containment blend so short queries match richer descriptions fairly
    min_len = min(len(canon_a), len(canon_b))
    containment = len(canon_overlap) / min_len if min_len > 0 else 0.0
    jaccard = len(canon_overlap) / len(canon_a | canon_b) if (canon_a | canon_b) else 0.0

    # Fuzzy token fallback for typos (e.g., "tourister" vs "touristr")
    fuzzy_hits = 0.0
    unmatched_a = set_a - exact_overlap
    unmatched_b = set_b - exact_overlap
    for ta in unmatched_a:
        if len(ta) < 4 or SYNONYM_MAP.get(ta) in canon_overlap:
            continue
        best = max((SequenceMatcher(None, ta, tb).ratio() for tb in unmatched_b if len(tb) >= 4), default=0.0)
        if best >= 0.82:
            fuzzy_hits += best * 0.8

    fuzzy_bonus = fuzzy_hits / max(min_len, 1)
    score = min(1.0, 0.58 * containment + 0.32 * jaccard + 0.15 * fuzzy_bonus)

    matched_terms = sorted(exact_overlap)
    for tok in tokens_a:
        if tok not in exact_overlap and SYNONYM_MAP.get(tok) in canon_overlap:
            matched_terms.append(tok)
    return score, list(dict.fromkeys(matched_terms))


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lam = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lam / 2) ** 2
    return 2 * radius * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def get_location_text(report: Dict[str, Any]) -> str:
    ai_attrs = report.get("ai_attributes") or {}
    parts = [
        report.get("location_name"),
        report.get("city"),
        ai_attrs.get("location_text"),
        ai_attrs.get("city"),
    ]
    return " ".join(str(p).strip() for p in parts if p and str(p).strip())


def extract_ai_attributes(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Extract normalized keywords and location metadata stored on the report."""
    item_name = payload.get("item_name") or ""
    description = payload.get("description") or ""
    category = payload.get("category") or ""
    brand = payload.get("brand") or ""
    color = payload.get("color") or ""
    location_text = (payload.get("location_name") or "").strip()
    city = (payload.get("city") or "").strip()

    combined_tokens = tokenize(f"{item_name} {brand} {color} {description} {category}")
    keywords = list(dict.fromkeys(combined_tokens))[:20]

    attrs: Dict[str, Any] = {
        "keywords": keywords,
    }
    if location_text:
        attrs["location_text"] = location_text
    if city:
        attrs["city"] = city
    if payload.get("incident_date"):
        attrs["incident_date"] = payload.get("incident_date")
    return attrs


def compute_report_match(lost: Dict[str, Any], found: Dict[str, Any]) -> Dict[str, Any]:
    """
    Compute a deterministic, explainable similarity score (0-100) between
    a lost item report and a found item report across name, description,
    category, brand/color, and location/proximity.
    """
    reasons: List[str] = []
    matched_terms: List[str] = []

    # 1. Item name similarity (0 - 30 pts)
    lost_name_tokens = tokenize(lost.get("item_name"))
    found_name_tokens = tokenize(found.get("item_name"))
    name_tok_sim, name_terms = token_similarity(lost_name_tokens, found_name_tokens)
    name_seq_sim = fuzzy_text_ratio(lost.get("item_name"), found.get("item_name"))
    name_ratio = max(name_tok_sim, 0.7 * name_tok_sim + 0.3 * name_seq_sim)
    name_score = round(name_ratio * 30.0, 1)
    matched_terms.extend(name_terms)
    if name_score >= 12:
        reasons.append(f"similar item name ('{lost.get('item_name')}' ↔ '{found.get('item_name')}')")

    # 2. Combined description & semantic context similarity (0 - 25 pts)
    lost_full_tokens = tokenize(
        f"{lost.get('item_name') or ''} {lost.get('brand') or ''} {lost.get('color') or ''} {lost.get('description') or ''}"
    )
    found_full_tokens = tokenize(
        f"{found.get('item_name') or ''} {found.get('brand') or ''} {found.get('color') or ''} {found.get('description') or ''}"
    )
    desc_tok_sim, desc_terms = token_similarity(lost_full_tokens, found_full_tokens)
    desc_score = round(desc_tok_sim * 25.0, 1)
    for t in desc_terms:
        if t not in matched_terms:
            matched_terms.append(t)
    if desc_score >= 9 and desc_terms:
        reasons.append(f"matching details ({', '.join(desc_terms[:4])})")

    # 3. Category match (0 - 15 pts)
    lost_cat = (lost.get("category") or "").strip().lower()
    found_cat = (found.get("category") or "").strip().lower()
    category_score = 0.0
    if lost_cat and found_cat:
        if lost_cat == found_cat:
            category_score = 15.0
            reasons.append(f"same category ({found.get('category')})")
        elif lost_cat in found_cat or found_cat in lost_cat:
            category_score = 10.0
    elif not lost_cat or not found_cat:
        # Neutral small baseline if one report omitted category
        category_score = 4.0

    # 4. Brand & Color match (0 - 15 pts: 8 brand + 7 color)
    brand_score = 0.0
    lost_brand = (lost.get("brand") or "").strip()
    found_brand = (found.get("brand") or "").strip()
    lost_text_blob = f"{lost.get('item_name') or ''} {lost.get('description') or ''} {lost_brand}".lower()
    found_text_blob = f"{found.get('item_name') or ''} {found.get('description') or ''} {found_brand}".lower()

    if lost_brand and found_brand:
        b_sim = max(
            fuzzy_text_ratio(lost_brand, found_brand),
            token_similarity(tokenize(lost_brand), tokenize(found_brand))[0],
        )
        if b_sim >= 0.75:
            brand_score = 8.0
            reasons.append(f"matching brand ({found_brand})")
    elif lost_brand and lost_brand.lower() in found_text_blob:
        brand_score = 7.0
        reasons.append(f"brand '{lost_brand}' mentioned")
    elif found_brand and found_brand.lower() in lost_text_blob:
        brand_score = 7.0
        reasons.append(f"brand '{found_brand}' mentioned")

    color_score = 0.0
    lost_color_toks = tokenize(lost.get("color"))
    found_color_toks = tokenize(found.get("color"))
    if lost_color_toks and found_color_toks:
        c_sim, _ = token_similarity(lost_color_toks, found_color_toks)
        if c_sim >= 0.5:
            color_score = round(7.0 * c_sim, 1)
            reasons.append(f"matching color ({found.get('color')})")
    elif lost_color_toks:
        c_sim, _ = token_similarity(lost_color_toks, found_full_tokens)
        if c_sim >= 0.5:
            color_score = 5.5
            reasons.append(f"color '{lost.get('color')}' noted in report")
    elif found_color_toks:
        c_sim, _ = token_similarity(found_color_toks, lost_full_tokens)
        if c_sim >= 0.5:
            color_score = 5.5
            reasons.append(f"color '{found.get('color')}' noted in report")

    # 5. Location & Spatial Proximity (0 - 15 pts)
    location_score = 0.0
    distance_km: Optional[float] = None
    lat1, lon1 = lost.get("latitude"), lost.get("longitude")
    lat2, lon2 = found.get("latitude"), found.get("longitude")
    coord_score = 0.0
    if lat1 is not None and lon1 is not None and lat2 is not None and lon2 is not None:
        try:
            distance_km = round(haversine_km(float(lat1), float(lon1), float(lat2), float(lon2)), 2)
            if distance_km <= 1.0:
                coord_score = 15.0
            elif distance_km <= 5.0:
                coord_score = 12.0
            elif distance_km <= 15.0:
                coord_score = 8.5
            elif distance_km <= 50.0:
                coord_score = 4.5
        except (TypeError, ValueError):
            distance_km = None

    lost_loc_text = get_location_text(lost) or (lost.get("description") or "")
    found_loc_text = get_location_text(found) or (found.get("description") or "")
    loc_sim, loc_terms = token_similarity(tokenize(lost_loc_text), tokenize(found_loc_text))
    loc_text_score = round(loc_sim * 15.0, 1)

    location_score = max(coord_score, loc_text_score)
    if distance_km is not None and coord_score >= 8.5:
        reasons.append(f"nearby coordinates (~{distance_km} km apart)")
    elif loc_text_score >= 7.0 and loc_terms:
        reasons.append(f"shared location cues ({', '.join(loc_terms[:3])})")

    total_score = round(min(100.0, name_score + desc_score + category_score + brand_score + color_score + location_score), 1)

    # Guard against unrelated categories getting inflated solely by generic location/color
    if lost_cat and found_cat and lost_cat != found_cat and name_score < 8.0 and desc_score < 8.0:
        total_score = round(total_score * 0.65, 1)

    if total_score >= 70:
        tier = "Strong Match"
    elif total_score >= 50:
        tier = "Good Match"
    else:
        tier = "Possible Match"

    if reasons:
        joined = "; ".join(reasons)
        explanation = f"{tier} ({total_score}%): {joined[0].upper()}{joined[1:]}."
    else:
        explanation = f"{tier} ({total_score}%): Partial overlap across item attributes."

    return {
        "match_score": total_score,
        "match_explanation": explanation,
        "match_attributes": {
            "confidence_tier": tier,
            "name_score": name_score,
            "description_score": desc_score,
            "category_score": category_score,
            "brand_score": brand_score,
            "color_score": color_score,
            "location_score": location_score,
            "distance_km": distance_km,
            "matched_terms": matched_terms[:10],
        },
    }
