#!/usr/bin/env python3
"""
Reproducible Test Dataset Fetcher — Automated Evidence Orchestrator
====================================================================

Populates ``datasets/en/`` (Enron Scandal, 2001-2004) and ``datasets/ro/``
(Cazul Hexi Pharma, 2016-2018) from verified public primary sources defined in
each folder's ``manifest.json``.

Usage:
    python scripts/fetch_datasets.py              # Fetch both EN and RO
    python scripts/fetch_datasets.py --lang en    # Fetch EN only
    python scripts/fetch_datasets.py --lang ro    # Fetch RO only
    python scripts/fetch_datasets.py --force      # Re-download existing files
"""

from __future__ import annotations

import argparse
import csv
import datetime
import html
import io
import json
import os
import re
import sys
import textwrap
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from email.message import EmailMessage
from email.utils import format_datetime
from pathlib import Path

from bs4 import BeautifulSoup
from docx import Document as DocxDocument
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent
DATASETS_DIR = REPO_ROOT / "datasets"

# SEC EDGAR requires a descriptive User-Agent with contact info.
USER_AGENT = "AutomatedEvidenceOrchestrator-AcademicEval/1.0 (disertatie-research@university.edu)"

# Cache large remote text blobs within a single run (e.g., Congressional hearing text)
_URL_CACHE: dict[str, bytes] = {}


def fetch_bytes(url: str, retries: int = 3, timeout: int = 60) -> bytes:
    """Download raw bytes from a URL with retry & polite User-Agent."""
    if url in _URL_CACHE:
        return _URL_CACHE[url]

    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "*/*",
    }
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
                if len(data) < 20_000_000:
                    _URL_CACHE[url] = data
                return data
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = exc
            wait_s = attempt * 2
            print(f"    [retry {attempt}/{retries}] {exc} — sleeping {wait_s}s...")
            time.sleep(wait_s)

    raise RuntimeError(f"Failed to download {url}: {last_err}")


def clean_html_to_text(raw_html: str) -> str:
    """Convert HTML into clean, readable plain text preserving paragraphs and UTF-8."""
    soup = BeautifulSoup(raw_html, "html.parser")
    for tag in soup(["script", "style", "noscript", "nav", "footer", "aside"]):
        tag.decompose()
    text = soup.get_text(separator="\n")
    text = html.unescape(text)
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    cleaned = "\n".join(line for line in lines if line)
    return re.sub(r"\n{3,}", "\n\n", cleaned).strip()


def format_header(entry: dict) -> str:
    return (
        f"Title: {entry['title']}\n"
        f"Source: {entry['source_name']}\n"
        f"Source URL: {entry['source_url']}\n"
        f"Publication Date: {entry['publication_date']}\n"
        f"Language: {entry['language']}\n"
        f"{'=' * 72}\n\n"
    )


def handle_direct_download(entry: dict, dest: Path) -> None:
    data = fetch_bytes(entry["source_url"], timeout=120)
    dest.write_bytes(data)


def handle_html_to_text(entry: dict, dest: Path) -> None:
    raw = fetch_bytes(entry["source_url"]).decode("utf-8", errors="replace")
    body = clean_html_to_text(raw)
    dest.write_text(format_header(entry) + body + "\n", encoding="utf-8")


def handle_sec_edgar_excerpt(entry: dict, dest: Path) -> None:
    raw = fetch_bytes(entry["source_url"]).decode("utf-8", errors="replace")
    max_chars = int(entry.get("excerpt_max_chars", 14000))

    # Strip SGML wrapper tags & HTML if present, keeping the filing body
    # Prefer the main <TEXT>...</TEXT> block when available
    text_match = re.search(r"<TEXT>(.*?)</TEXT>", raw, flags=re.IGNORECASE | re.DOTALL)
    body = text_match.group(1) if text_match else raw
    if "<html" in body.lower() or "<p>" in body.lower() or "<div" in body.lower():
        body = clean_html_to_text(body)
    else:
        body = re.sub(r"<PAGE>", "\n--- PAGE ---\n", body, flags=re.IGNORECASE)
        body = re.sub(r"<[^>]+>", "", body)
        lines = [line.rstrip() for line in body.splitlines()]
        body = "\n".join(line for line in lines if line.strip())
        body = re.sub(r"\n{3,}", "\n\n", body)

    # For Q2 2001 10-Q, jump past the Table of Contents directly to Related-Party or MD&A disclosures
    fname_lower = entry["filename"].lower()
    if "10-q" in fname_lower or "10q" in fname_lower:
        search_offset = min(3500, len(body))
        tail = body[search_offset:]
        anchor = (
            re.search(r"RELATED PARTY TRANSACTIONS?", tail, flags=re.IGNORECASE)
            or re.search(r"MANAGEMENT'S DISCUSSION|RESULTS OF OPERATIONS", tail, flags=re.IGNORECASE)
        )
        if anchor:
            intro = body[:2500]
            start_pos = search_offset + anchor.start()
            section = body[start_pos : start_pos + (max_chars - 2600)]
            body = intro + "\n\n[... EXCERPT JUMP TO FINANCIAL & RELATED-PARTY DISCLOSURES ...]\n\n" + section
        else:
            body = body[:max_chars]
    else:
        body = body[:max_chars]

    dest.write_text(format_header(entry) + body.strip() + "\n", encoding="utf-8")


def handle_enron_watkins_eml(entry: dict, dest: Path) -> None:
    raw = fetch_bytes(entry["source_url"], timeout=90).decode("utf-8", errors="replace")

    # Locate Sherron Watkins's August 2001 memo inside the U.S. House Hearing record
    start_match = re.search(
        r"Has Enron become a risky place to work\?",
        raw,
        flags=re.IGNORECASE,
    )
    if start_match:
        snippet = raw[max(0, start_match.start() - 120) : start_match.start() + 9500]
        # Clean OCR page artifacts gently
        snippet = re.sub(r"\r\n?", "\n", snippet)
        snippet = re.sub(r"\n{3,}", "\n\n", snippet).strip()
    else:
        # Fallback: locate 'Dear Mr. Lay' or 'implode in a wave of accounting scandals'
        alt = re.search(r"implode in a wave of accounting scandals", raw, flags=re.IGNORECASE)
        if alt:
            snippet = raw[max(0, alt.start() - 400) : alt.start() + 8500].strip()
        else:
            snippet = raw[:8000].strip()

    msg = EmailMessage()
    msg["From"] = "Sherron Watkins <sherron.watkins@enron.com>"
    msg["To"] = "Kenneth L. Lay <kenneth.lay@enron.com>"
    msg["Date"] = "Wed, 15 Aug 2001 09:00:00 -0500"
    msg["Subject"] = "Accounting Concerns — Condor and Raptor Transactions (Congressional Hearing Exhibit)"
    msg["X-Source-Archive"] = entry["source_url"]
    msg.set_content(
        "Source: Public Domain U.S. House Committee on Energy & Commerce Hearing Record "
        "(CHRG-107hhrg77991, Feb 14, 2002).\n"
        "Document Date: 2001-08-15\n\n"
        + snippet
        + "\n",
        charset="utf-8",
    )
    dest.write_bytes(msg.as_bytes())


def _parse_iso_datetime(date_str: str | None) -> datetime.datetime | None:
    if not date_str:
        return None
    try:
        d = datetime.date.fromisoformat(date_str[:10])
        return datetime.datetime(d.year, d.month, d.day, 12, 0, 0, tzinfo=datetime.timezone.utc)
    except ValueError:
        return None


def _set_docx_metadata(doc: DocxDocument, entry: dict) -> None:
    pub_dt = _parse_iso_datetime(entry.get("publication_date"))
    if pub_dt is not None:
        naive = pub_dt.replace(tzinfo=None)
        doc.core_properties.created = naive
        doc.core_properties.modified = naive
    doc.core_properties.title = entry.get("title", "")
    doc.core_properties.author = entry.get("source_name", "")


def _excel_serial_to_iso(val: str) -> str:
    """Convert an Excel serial date float (e.g. '42459.386') into YYYY-MM-DD."""
    try:
        num = float(val)
    except ValueError:
        return val
    if 25000.0 <= num <= 65000.0:
        dt = datetime.datetime(1899, 12, 30) + datetime.timedelta(days=num)
        return dt.strftime("%Y-%m-%d")
    return val


def handle_enron_hearing_docx(entry: dict, dest: Path) -> None:
    raw = fetch_bytes(entry["source_url"], timeout=90).decode("utf-8", errors="replace")
    raw = re.sub(r"\r\n?", "\n", raw)

    # Locate Sherron Watkins's sworn testimony section in the Feb 14, 2002 hearing
    match = re.search(
        r"TESTIMONY OF SHERRON S\. WATKINS|STATEMENT OF SHERRON S\. WATKINS",
        raw,
        flags=re.IGNORECASE,
    )
    if match:
        excerpt = raw[match.start() : match.start() + 12000]
    else:
        excerpt = raw[1500:13500]

    doc = DocxDocument()
    _set_docx_metadata(doc, entry)
    doc.add_heading(entry["title"], level=1)
    meta_p = doc.add_paragraph()
    meta_p.add_run(f"Source: {entry['source_name']}\n").bold = True
    meta_p.add_run(f"Publication Date: {entry['publication_date']} | URL: {entry['source_url']}")

    for para in re.split(r"\n\s*\n", excerpt):
        cleaned = re.sub(r"\s+", " ", para).strip()
        if len(cleaned) > 20:
            doc.add_paragraph(cleaned)

    doc.save(str(dest))


def handle_enron_spe_csv(entry: dict, dest: Path) -> None:
    # Curated structured summary derived from SEC Form 8-K (2001-11-08), LR-17762, and Complaint comp18776
    rows = [
        {
            "entity_name": "Chewco Investments, L.P.",
            "entity_type": "Organization",
            "controller": "Michael Kopper; Andrew S. Fastow",
            "parent_entity": "Enron Corp",
            "role": "Off-balance-sheet SPE used to buy out CalPERS stake in JEDI without consolidation",
            "valid_from": "1997-11-01",
            "valid_to": "2001-03-31",
            "restatement_net_income_impact_usd_m": "-405",
            "source_filing": "SEC Form 8-K (2001-11-08) & SEC LR-17762",
        },
        {
            "entity_name": "LJM Cayman, L.P. (LJM1)",
            "entity_type": "Organization",
            "controller": "Andrew S. Fastow",
            "parent_entity": "Enron Corp",
            "role": "Related-party partnership run by Enron CFO to hedge Rhythms NetConnections stock",
            "valid_from": "1999-06-01",
            "valid_to": "2001-07-31",
            "restatement_net_income_impact_usd_m": "-95",
            "source_filing": "SEC Form 8-K (2001-11-08) & SEC LR-17762",
        },
        {
            "entity_name": "LJM2 Co-Investment, L.P. (LJM2)",
            "entity_type": "Organization",
            "controller": "Andrew S. Fastow",
            "parent_entity": "Enron Corp",
            "role": "Second CFO-controlled SPE financing Raptor hedges and quarter-end asset sales",
            "valid_from": "1999-10-01",
            "valid_to": "2001-07-31",
            "restatement_net_income_impact_usd_m": "-86",
            "source_filing": "SEC LR-17762 & SEC Complaint comp18776",
        },
        {
            "entity_name": "Southampton Place, L.P.",
            "entity_type": "Organization",
            "controller": "Andrew S. Fastow; Michael Kopper",
            "parent_entity": "LJM1",
            "role": "Secret entity routing $19M in unauthorized kickbacks to Fastow and Enron insiders",
            "valid_from": "2000-03-01",
            "valid_to": "2001-10-24",
            "restatement_net_income_impact_usd_m": "-19",
            "source_filing": "SEC LR-17762 (2002-10-02)",
        },
        {
            "entity_name": "Raptor I–IV (Talon / Timberwolf / Porcupine / Bobcat)",
            "entity_type": "Organization",
            "controller": "Andrew S. Fastow; Richard A. Causey; Jeffrey K. Skilling",
            "parent_entity": "Enron Corp",
            "role": "Four SPEs backed by Enron stock to conceal >$1B in merchant investment losses",
            "valid_from": "2000-04-01",
            "valid_to": "2001-09-30",
            "restatement_net_income_impact_usd_m": "-710",
            "source_filing": "SEC Complaint comp18776 & Watkins Memo (2001-08-15)",
        },
        {
            "entity_name": "JEDI (Joint Energy Development Investments)",
            "entity_type": "Organization",
            "controller": "Enron Corp; CalPERS; Chewco",
            "parent_entity": "Enron Corp",
            "role": "Joint venture retroactively consolidated in Nov 2001 restatement",
            "valid_from": "1993-06-01",
            "valid_to": "2001-11-08",
            "restatement_net_income_impact_usd_m": "-405",
            "source_filing": "SEC Form 8-K (2001-11-08)",
        },
        {
            "entity_name": "Arthur Andersen LLP",
            "entity_type": "Organization",
            "controller": "David Duncan (Lead Engagement Partner)",
            "parent_entity": "External Auditor for Enron Corp",
            "role": "External auditor that approved SPE structures before restatement and later collapsed",
            "valid_from": "1985-01-01",
            "valid_to": "2002-01-17",
            "restatement_net_income_impact_usd_m": "0",
            "source_filing": "SEC Form 8-K (2001-11-08) & CHRG-107hhrg77991",
        },
    ]

    with dest.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)


def _col_letters_to_idx(ref: str) -> int:
    letters = "".join(ch for ch in ref if ch.isalpha())
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch.upper()) - ord("A") + 1)
    return idx - 1


def handle_datagovro_hexi_csv(entry: dict, dest: Path) -> None:
    """Stream official Romania data.gov.ro 2016 healthcare procurement XLSX and extract Hexi Pharma / biocide rows."""
    print("    Downloading official data.gov.ro 2016 healthcare procurement XLSX (~43 MB)...")
    raw_xlsx = fetch_bytes(entry["source_url"], timeout=180)

    with zipfile.ZipFile(io.BytesIO(raw_xlsx)) as zf:
        # 1. Load shared strings table
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            with zf.open("xl/sharedStrings.xml") as ss_file:
                for event, elem in ET.iterparse(ss_file, events=("end",)):
                    if elem.tag.endswith("}si"):
                        parts = [t.text or "" for t in elem.iter() if t.tag.endswith("}t")]
                        shared_strings.append("".join(parts))
                        elem.clear()

        # 2. Stream sheet1 rows, collecting header + Hexi Pharma & disinfectant matches
        header: list[str] = []
        hexi_rows: list[list[str]] = []
        biocide_rows: list[list[str]] = []

        sheet_name = "xl/worksheets/sheet1.xml"
        with zf.open(sheet_name) as sheet_file:
            for event, elem in ET.iterparse(sheet_file, events=("end",)):
                if not elem.tag.endswith("}row"):
                    continue
                row_vals: dict[int, str] = {}
                for cell in elem:
                    if not cell.tag.endswith("}c"):
                        continue
                    ref = cell.attrib.get("r", "")
                    col_idx = _col_letters_to_idx(ref) if ref else len(row_vals)
                    ctype = cell.attrib.get("t", "")
                    val = ""
                    if ctype == "s":
                        v_el = cell.find("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}v")
                        if v_el is not None and v_el.text is not None:
                            s_idx = int(v_el.text)
                            if 0 <= s_idx < len(shared_strings):
                                val = shared_strings[s_idx]
                    elif ctype == "inlineStr":
                        val = "".join(t.text or "" for t in cell.iter() if t.tag.endswith("}t"))
                    else:
                        v_el = cell.find("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}v")
                        if v_el is not None and v_el.text is not None:
                            val = v_el.text
                    row_vals[col_idx] = val.strip()

                if row_vals:
                    max_col = max(row_vals.keys())
                    row_list = [row_vals.get(i, "") for i in range(max_col + 1)]
                    if not header:
                        header = row_list
                    else:
                        joined = " ".join(row_list).lower()
                        if "hexi pharma" in joined or "hexio" in joined:
                            if len(hexi_rows) < 35:
                                hexi_rows.append(row_list)
                        elif ("dezinfectant" in joined or "biocid" in joined) and len(biocide_rows) < 15:
                            biocide_rows.append(row_list)

                elem.clear()
                if len(hexi_rows) >= 35 and len(biocide_rows) >= 15:
                    break

    selected = hexi_rows + biocide_rows[: max(0, 40 - len(hexi_rows))]
    if not selected:
        raise RuntimeError("No Hexi Pharma or disinfectant procurement rows found in data.gov.ro XLSX!")

    date_cols = {idx for idx, col in enumerate(header) if "data" in col.lower()}

    with dest.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(header)
        for r in selected:
            padded = r + [""] * max(0, len(header) - len(r))
            formatted = [
                _excel_serial_to_iso(val) if idx in date_cols else val
                for idx, val in enumerate(padded[: len(header)])
            ]
            writer.writerow(formatted)

    print(f"    Extracted {len(hexi_rows)} direct Hexi Pharma rows + {len(selected) - len(hexi_rows)} hospital biocide rows.")


def _fetch_wp_post(url: str) -> tuple[str, str, str]:
    raw = fetch_bytes(url).decode("utf-8", errors="replace")
    post = json.loads(raw)
    title = html.unescape(clean_html_to_text(post.get("title", {}).get("rendered", "")))
    pub_date = post.get("date", "")[:10]
    body = clean_html_to_text(post.get("content", {}).get("rendered", ""))
    return title, pub_date, body


def handle_wp_post_to_text(entry: dict, dest: Path) -> None:
    title, pub_date, body = _fetch_wp_post(entry["source_url"])
    header = format_header(entry)
    content = f"{header}{title} ({pub_date})\n\n{body}\n"
    dest.write_text(content, encoding="utf-8")


def handle_wp_post_to_eml(entry: dict, dest: Path) -> None:
    title, pub_date, body = _fetch_wp_post(entry["source_url"])
    effective_date = pub_date or entry.get("publication_date", "")
    dt = _parse_iso_datetime(effective_date)
    msg = EmailMessage()
    source_name = entry.get("source_name", "Archive").replace('"', "")
    msg["From"] = f"{source_name} <comunicate@arhiva-investigatii.ro>"
    msg["To"] = "Redactia Investigatii <redactie@investigatii.ro>"
    if dt is not None:
        msg["Date"] = format_datetime(dt)
    msg["Subject"] = title
    msg["X-Source-URL"] = entry["source_url"]
    msg.set_content(
        f"Sursă: {entry['source_name']}\n"
        f"URL: {entry['source_url']}\n"
        f"Data publicării: {effective_date}\n\n"
        f"{body}\n",
        charset="utf-8",
    )
    dest.write_bytes(msg.as_bytes())


def handle_wiki_extract_to_docx(entry: dict, dest: Path) -> None:
    raw = fetch_bytes(entry["source_url"]).decode("utf-8", errors="replace")
    data = json.loads(raw)
    pages = data.get("query", {}).get("pages", {})
    extract = ""
    for page in pages.values():
        extract = page.get("extract", "")
        if extract:
            break

    if not extract:
        raise RuntimeError(f"Empty Wikipedia extract from {entry['source_url']}")

    doc = DocxDocument()
    _set_docx_metadata(doc, entry)
    doc.add_heading(entry["title"], level=1)
    meta_p = doc.add_paragraph()
    meta_p.add_run(f"Sursă: {entry['source_name']} ({entry['license']})\n").bold = True
    meta_p.add_run(f"Data referință: {entry['publication_date']} | URL: {entry['source_url']}")

    for line in extract.splitlines():
        s = line.strip()
        if not s:
            continue
        if s.startswith("===") and s.endswith("==="):
            doc.add_heading(s.strip("= "), level=3)
        elif s.startswith("==") and s.endswith("=="):
            heading = s.strip("= ")
            if heading.lower() in ("note", "vezi și", "legături externe", "referințe"):
                break
            doc.add_heading(heading, level=2)
        else:
            doc.add_paragraph(s)

    doc.save(str(dest))


def _load_unicode_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Find a system TrueType font with complete Latin Extended-A/B support (ă â î ș ț)."""
    candidates = [
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\calibri.ttf",
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\times.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def handle_render_scan_from_sibling(entry: dict, dest: Path, folder: Path) -> None:
    """Render a clean 200-DPI scanned-document PNG from a sibling primary text file for OCR testing."""
    sibling = folder / entry["source_sibling"]
    if not sibling.exists():
        raise RuntimeError(f"Sibling file {sibling} must be fetched before rendering {dest.name}")

    raw_text = sibling.read_text(encoding="utf-8")
    # Drop the synthetic metadata banner before rendering the document page
    if "=" * 40 in raw_text:
        raw_text = raw_text.split("=" * 72, 1)[-1].strip()

    width, height = 1654, 2339  # A4 @ 200 DPI
    margin_x, margin_y = 120, 120
    # Subtle warm off-white paper tint like an office scanner
    img = Image.new("RGB", (width, height), color=(248, 247, 242))
    draw = ImageDraw.Draw(img)

    title_font = _load_unicode_font(34)
    meta_font = _load_unicode_font(22)
    body_font = _load_unicode_font(26)

    y = margin_y
    stamp = (
        f"EXHIBIT / SCAN COPY — DATE: {entry['publication_date']} — LANG: {entry['language'].upper()}"
    )
    draw.rectangle([margin_x, y, width - margin_x, y + 48], outline=(80, 80, 80), width=2)
    draw.text((margin_x + 16, y + 10), stamp, fill=(40, 40, 40), font=meta_font)
    y += 74

    for tline in textwrap.wrap(entry["title"], width=62):
        draw.text((margin_x, y), tline, fill=(15, 15, 15), font=title_font)
        y += 44
    y += 10
    draw.line([(margin_x, y), (width - margin_x, y)], fill=(120, 120, 120), width=2)
    y += 28

    for para in raw_text.splitlines():
        para = para.strip()
        if not para:
            y += 16
            continue
        for wline in textwrap.wrap(para, width=82):
            if y > height - margin_y - 60:
                break
            draw.text((margin_x, y), wline, fill=(20, 20, 20), font=body_font)
            y += 34
        y += 12
        if y > height - margin_y - 60:
            break

    # Footer stamp
    draw.line([(margin_x, height - 95), (width - margin_x, height - 95)], fill=(160, 160, 160), width=1)
    draw.text(
        (margin_x, height - 80),
        f"Source: {entry['source_name']} | Automated Evidence Orchestrator OCR Benchmark",
        fill=(90, 90, 90),
        font=meta_font,
    )
    img.save(str(dest), format="PNG", dpi=(200, 200))


HANDLERS = {
    "direct_download": lambda e, d, f: handle_direct_download(e, d),
    "html_to_text": lambda e, d, f: handle_html_to_text(e, d),
    "sec_edgar_excerpt": lambda e, d, f: handle_sec_edgar_excerpt(e, d),
    "enron_watkins_eml": lambda e, d, f: handle_enron_watkins_eml(e, d),
    "enron_hearing_docx": lambda e, d, f: handle_enron_hearing_docx(e, d),
    "enron_spe_csv": lambda e, d, f: handle_enron_spe_csv(e, d),
    "datagovro_hexi_csv": lambda e, d, f: handle_datagovro_hexi_csv(e, d),
    "wp_post_to_text": lambda e, d, f: handle_wp_post_to_text(e, d),
    "wp_post_to_eml": lambda e, d, f: handle_wp_post_to_eml(e, d),
    "wiki_extract_to_docx": lambda e, d, f: handle_wiki_extract_to_docx(e, d),
    "render_scan_from_sibling": lambda e, d, f: handle_render_scan_from_sibling(e, d, f),
}


def fetch_language_corpus(lang: str, force: bool = False) -> tuple[int, int]:
    folder = DATASETS_DIR / lang
    manifest_path = folder / "manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"Manifest not found: {manifest_path}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    print(f"\n=== Fetching [{lang.upper()}] {manifest['case_name']} ===")
    ok_count = 0
    fail_count = 0

    for idx, entry in enumerate(manifest["files"], start=1):
        dest = folder / entry["filename"]
        mode = entry["fetch_mode"]
        if dest.exists() and dest.stat().st_size > 0 and not force:
            print(f"  [{idx:02d}/{len(manifest['files'])}] SKIP (exists): {entry['filename']} ({dest.stat().st_size:,} B)")
            ok_count += 1
            continue

        print(f"  [{idx:02d}/{len(manifest['files'])}] {mode} -> {entry['filename']}")
        handler = HANDLERS.get(mode)
        if not handler:
            print(f"    ERROR: Unknown fetch_mode={mode!r}")
            fail_count += 1
            continue
        try:
            handler(entry, dest, folder)
            size = dest.stat().st_size
            print(f"    OK ({size:,} bytes)")
            ok_count += 1
        except Exception as exc:  # noqa: BLE001
            print(f"    FAILED: {exc}")
            fail_count += 1

    return ok_count, fail_count


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch EN & RO investigative journalism test datasets.")
    parser.add_argument("--lang", choices=["en", "ro", "all"], default="all", help="Which dataset folder to populate.")
    parser.add_argument("--force", action="store_true", help="Re-download and overwrite existing files.")
    args = parser.parse_args()

    langs = ["en", "ro"] if args.lang == "all" else [args.lang]
    total_ok = 0
    total_fail = 0
    for lang in langs:
        ok, fail = fetch_language_corpus(lang, force=args.force)
        total_ok += ok
        total_fail += fail

    print(f"\nSummary: {total_ok} succeeded, {total_fail} failed.")
    return 0 if total_fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
