#!/usr/bin/env python3
"""
Batch Ingestion & Thesis Evaluation Runner — Automated Evidence Orchestrator
=============================================================================

Uploads a curated dataset folder (``datasets/en`` or ``datasets/ro``) to the
running FastAPI backend, polls until all Celery ingestion + graph tasks finish,
runs the ground-truth benchmark queries, and writes both JSON and Markdown
evaluation reports to ``datasets/eval_reports/``.

Uses only the Python standard library so it works directly on the host machine.

Usage:
    python scripts/evaluate_dataset.py --lang en --api-url http://localhost:8000
    python scripts/evaluate_dataset.py --lang ro --api-url http://localhost:8000 --nuke
    python scripts/evaluate_dataset.py --lang en --skip-upload
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DATASETS_DIR = REPO_ROOT / "datasets"
REPORTS_DIR = DATASETS_DIR / "eval_reports"


def strip_diacritics(text: str) -> str:
    """Fold diacritics (ăâîșț -> aaist) for fuzzy alias comparison."""
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower().strip()


def api_json(
    method: str,
    url: str,
    payload: dict | None = None,
    timeout: int = 60,
) -> tuple[int, Any]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {exc.code} on {method} {url}: {body[:400]}") from exc


def upload_single_file(api_url: str, file_path: Path, mime_type: str, timeout: int = 120) -> dict:
    """Upload a single file via multipart/form-data to POST /api/v1/ingest/."""
    boundary = f"----EvidenceEval{uuid.uuid4().hex}"
    file_bytes = file_path.read_bytes()
    parts = [
        f"--{boundary}\r\n".encode("utf-8"),
        (
            f'Content-Disposition: form-data; name="files"; filename="{file_path.name}"\r\n'
            f"Content-Type: {mime_type}\r\n\r\n"
        ).encode("utf-8"),
        file_bytes,
        f"\r\n--{boundary}--\r\n".encode("utf-8"),
    ]
    body = b"".join(parts)
    req = urllib.request.Request(
        f"{api_url.rstrip('/')}/api/v1/ingest/",
        data=body,
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")
        return {"status": "FAILED", "message": f"HTTP {exc.code}: {err_body[:300]}"}
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        return {"status": "FAILED", "message": f"Network error: {exc}"}
    results = data.get("results", [])
    return results[0] if results else {"status": "FAILED", "message": "Empty response"}


def wait_for_completion(
    api_url: str,
    tracked: dict[str, dict],
    poll_interval: int,
    timeout_s: int,
) -> dict[str, dict]:
    """Poll GET /api/v1/ingest/{evidence_id} until all uploaded files finish."""
    base_url = api_url.rstrip("/")
    deadline = time.monotonic() + timeout_s
    pending_ids = {eid for eid, info in tracked.items() if info["status"] in ("PENDING", "PROCESSING")}

    while pending_ids and time.monotonic() < deadline:
        for eid in list(pending_ids):
            try:
                _, rec = api_json("GET", f"{base_url}/api/v1/ingest/{eid}", timeout=30)
                st = rec.get("status", "UNKNOWN")
                err_msg = rec.get("error") or rec.get("error_message")
                tracked[eid]["status"] = st
                tracked[eid]["error"] = err_msg
                if st in ("COMPLETED", "FAILED"):
                    tracked[eid]["finished_at"] = time.monotonic()
                    tracked[eid]["duration_s"] = round(
                        tracked[eid]["finished_at"] - tracked[eid]["uploaded_at"], 2
                    )
                    pending_ids.remove(eid)
                    print(
                        f"  [{st}] {tracked[eid]['file_name']} "
                        f"({tracked[eid]['duration_s']}s)"
                        + (f" — {err_msg}" if err_msg else "")
                    )
            except Exception as exc:  # noqa: BLE001
                print(f"  [poll warning] {eid}: {exc}")

        if pending_ids:
            done_cnt = len(tracked) - len(pending_ids)
            print(f"  ... {done_cnt}/{len(tracked)} finished; waiting {poll_interval}s")
            time.sleep(poll_interval)

    for eid in pending_ids:
        tracked[eid]["status"] = "TIMEOUT"
        tracked[eid]["duration_s"] = round(time.monotonic() - tracked[eid]["uploaded_at"], 2)

    return tracked


def _name_matches(candidate: str, extracted: str) -> bool:
    """Match an entity candidate against an extracted name without short-substring false positives."""
    if not candidate or not extracted:
        return False
    if candidate == extracted:
        return True
    shorter, longer = (candidate, extracted) if len(candidate) <= len(extracted) else (extracted, candidate)
    if len(shorter) < 3:
        return False
    if len(shorter) <= 4:
        return re.search(rf"(?<!\w){re.escape(shorter)}(?!\w)", longer) is not None
    return shorter in longer


def _any_candidate_matches(candidates: list[str], extracted_pool: list[str]) -> bool:
    return any(_name_matches(c, ext) for c in candidates for ext in extracted_pool)


def evaluate_entities(api_url: str, ground_truth: dict) -> dict:
    base_url = api_url.rstrip("/")
    _, data = api_json("GET", f"{base_url}/orchestration/nodes/Entity?limit=500")
    nodes = [n for n in data.get("nodes", []) if n.get("type") == "Entity"]
    extracted_names_raw = [str(n.get("name", "")).strip() for n in nodes if n.get("name")]
    extracted_lower = [n.lower() for n in extracted_names_raw]
    extracted_folded = [strip_diacritics(n) for n in extracted_names_raw]

    expected = ground_truth.get("expected_entities", [])
    matched_exact = []
    matched_folded = []
    missed = []

    for ent in expected:
        candidates = [ent["name"], *ent.get("aliases", [])]
        cand_lower = [c.lower().strip() for c in candidates]
        cand_folded = [strip_diacritics(c) for c in candidates]

        exact_hit = _any_candidate_matches(cand_lower, extracted_lower)
        folded_hit = exact_hit or _any_candidate_matches(cand_folded, extracted_folded)
        if exact_hit:
            matched_exact.append(ent["name"])
            matched_folded.append(ent["name"])
        elif folded_hit:
            matched_folded.append(ent["name"])
        else:
            missed.append(ent["name"])

    total_expected = max(len(expected), 1)
    return {
        "total_extracted_entity_nodes": len(nodes),
        "expected_entity_count": len(expected),
        "exact_recall": round(len(matched_exact) / total_expected, 4),
        "diacritic_folded_recall": round(len(matched_folded) / total_expected, 4),
        "matched_exact": matched_exact,
        "matched_diacritic_folded_only": [x for x in matched_folded if x not in matched_exact],
        "missed_entities": missed,
    }


def evaluate_claims(api_url: str) -> dict:
    base_url = api_url.rstrip("/")
    _, data = api_json("GET", f"{base_url}/orchestration/nodes/Claim?limit=500")
    nodes = [n for n in data.get("nodes", []) if n.get("type") == "Claim"]
    edges = data.get("edges", [])
    supports = sum(1 for e in edges if e.get("relation_type") == "SUPPORTS")
    contradicts = sum(1 for e in edges if e.get("relation_type") == "CONTRADICTS")
    return {
        "total_claim_nodes": len(nodes),
        "supports_edges": supports,
        "contradicts_edges": contradicts,
        "_raw_claim_nodes": nodes,
        "_raw_claim_edges": edges,
    }


def _build_alias_map(ground_truth: dict) -> dict[str, list[str]]:
    alias_map: dict[str, list[str]] = {}
    for ent in ground_truth.get("expected_entities", []):
        cands = [strip_diacritics(ent["name"]), *(strip_diacritics(a) for a in ent.get("aliases", []))]
        alias_map[strip_diacritics(ent["name"])] = cands
    return alias_map


def evaluate_triples(api_url: str, ground_truth: dict) -> dict:
    """Evaluate expected relationship triples (and bi-temporal anchor visibility) via /orchestration/graph."""
    base_url = api_url.rstrip("/")
    expected = ground_truth.get("expected_triples", [])
    alias_map = _build_alias_map(ground_truth)
    today_iso = datetime.date.today().isoformat()

    matched: list[dict] = []
    missed: list[dict] = []
    graph_cache: dict[tuple[str, str], dict] = {}

    for t in expected:
        subj = t["subject"]
        obj = t["object"]
        anchor = t.get("valid_to") or t.get("valid_from") or today_iso
        cache_key = (subj, anchor)
        if cache_key not in graph_cache:
            try:
                _, gres = api_json(
                    "POST",
                    f"{base_url}/orchestration/graph",
                    payload={"entity_name": subj, "investigation_date": anchor, "depth": 2},
                )
            except Exception:  # noqa: BLE001
                gres = {"nodes": [], "edges": []}
            graph_cache[cache_key] = gres

        gres = graph_cache[cache_key]
        node_names = {
            str(n.get("id", "")): strip_diacritics(str(n.get("name", "")))
            for n in gres.get("nodes", [])
            if n.get("name")
        }
        subj_cands = alias_map.get(strip_diacritics(subj), [strip_diacritics(subj)])
        obj_cands = alias_map.get(strip_diacritics(obj), [strip_diacritics(obj)])

        hit_edge = None
        for edge in gres.get("edges", []):
            src_name = node_names.get(str(edge.get("source", "")), "")
            tgt_name = node_names.get(str(edge.get("target", "")), "")
            if (
                (_any_candidate_matches(subj_cands, [src_name]) and _any_candidate_matches(obj_cands, [tgt_name]))
                or (_any_candidate_matches(subj_cands, [tgt_name]) and _any_candidate_matches(obj_cands, [src_name]))
            ):
                hit_edge = edge
                break

        entry = {
            "subject": subj,
            "predicate": t.get("predicate", ""),
            "object": obj,
            "anchor_date": anchor,
            "matched_relation": hit_edge.get("relation_type") if hit_edge else None,
        }
        if hit_edge is not None:
            matched.append(entry)
        else:
            missed.append(entry)

    total = max(len(expected), 1)
    return {
        "expected_triple_count": len(expected),
        "matched_count": len(matched),
        "triple_recall": round(len(matched) / total, 4),
        "matched_triples": matched,
        "missed_triples": missed,
    }


def evaluate_contradictions(
    ground_truth: dict,
    claim_eval: dict,
    query_eval: list[dict],
) -> dict:
    """Evaluate expected cross-document contradictions against CONTRADICTS edges and conflict-flagged query docs."""
    expected = ground_truth.get("expected_contradictions", [])
    claim_edges = claim_eval.get("_raw_claim_edges", [])
    claim_nodes = {str(n.get("id", "")): n for n in claim_eval.get("_raw_claim_nodes", [])}

    contradict_texts = []
    for edge in claim_edges:
        if edge.get("relation_type") == "CONTRADICTS":
            src = claim_nodes.get(str(edge.get("source", "")), {})
            tgt = claim_nodes.get(str(edge.get("target", "")), {})
            blob = strip_diacritics(
                f"{src.get('name', '')} {src.get('full_text', '')} {tgt.get('name', '')} {tgt.get('full_text', '')}"
            )
            if blob:
                contradict_texts.append(blob)

    total_conflict_docs = sum(q.get("conflict_flagged_docs", 0) for q in query_eval)
    details = []
    detected = 0

    for item in expected:
        topic_tokens = [
            tok for tok in re.findall(r"\w+", strip_diacritics(item.get("topic", "")))
            if len(tok) >= 4
        ]
        matched_claim = any(
            sum(1 for tok in topic_tokens if tok in ctext) >= min(2, max(len(topic_tokens), 1))
            for ctext in contradict_texts
        )
        matched_query_conflict = any(
            q.get("conflict_flagged_docs", 0) > 0
            and any(tok in strip_diacritics(q.get("entity_name", "")) for tok in topic_tokens)
            for q in query_eval
        )
        is_detected = matched_claim or matched_query_conflict
        if is_detected:
            detected += 1
        details.append({
            "id": item.get("id"),
            "topic": item.get("topic"),
            "detected": is_detected,
            "via_contradicts_edge": matched_claim,
            "via_query_conflict_flag": matched_query_conflict,
        })

    total = max(len(expected), 1)
    return {
        "expected_contradiction_count": len(expected),
        "detected_count": detected,
        "contradiction_recall": round(detected / total, 4),
        "total_contradicts_edges": claim_eval.get("contradicts_edges", 0),
        "total_conflict_flagged_query_docs": total_conflict_docs,
        "details": details,
    }


def _extract_evidence_text(evidence: list[dict]) -> str:
    """Extract only textual content fields from query evidence items (avoid matching JSON keys)."""
    parts: list[str] = []
    for item in evidence:
        for key in ("chunk_text", "text", "snippet", "claim_text", "summary"):
            val = item.get(key)
            if isinstance(val, str) and val.strip():
                parts.append(val)
        for list_key in ("claims", "chunks", "relations", "triples", "entities"):
            vals = item.get(list_key)
            if isinstance(vals, list):
                for entry in vals:
                    if isinstance(entry, str):
                        parts.append(entry)
                    elif isinstance(entry, dict):
                        parts.extend(str(v) for v in entry.values() if isinstance(v, str))
    return strip_diacritics(" ".join(parts))


def evaluate_queries(api_url: str, ground_truth: dict, min_trust: float) -> list[dict]:
    base_url = api_url.rstrip("/")
    results = []
    for q in ground_truth.get("benchmark_queries", []):
        t0 = time.monotonic()
        _, qres = api_json(
            "POST",
            f"{base_url}/orchestration/query",
            payload={
                "entity_name": q["entity_name"],
                "investigation_date": q["investigation_date"],
                "min_trust_threshold": min_trust,
                "max_results": 20,
            },
        )
        query_ms = round((time.monotonic() - t0) * 1000, 1)

        t1 = time.monotonic()
        _, gres = api_json(
            "POST",
            f"{base_url}/orchestration/graph",
            payload={
                "entity_name": q["entity_name"],
                "investigation_date": q["investigation_date"],
                "depth": 2,
            },
        )
        graph_ms = round((time.monotonic() - t1) * 1000, 1)

        evidence = qres.get("evidence", [])
        trust_scores = [e.get("trust_score", 0.0) for e in evidence]
        corroborations = [e.get("corroboration_count", 0) for e in evidence]
        conflicts = sum(1 for e in evidence if e.get("has_conflict"))

        # Check keyword recall against extracted content/claims/relations only (not JSON keys or filenames)
        corpus_blob = _extract_evidence_text(evidence)
        expected_kw = q.get("expected_keywords", [])
        kw_hits = [kw for kw in expected_kw if strip_diacritics(kw) in corpus_blob]

        results.append({
            "query_id": q["id"],
            "entity_name": q["entity_name"],
            "investigation_date": q["investigation_date"],
            "evidence_count": qres.get("evidence_count", 0),
            "min_expected_docs": q.get("min_expected_docs", 1),
            "passed_doc_threshold": qres.get("evidence_count", 0) >= q.get("min_expected_docs", 1),
            "claim_confidence": qres.get("claim_confidence", 0.0),
            "mean_trust_score": round(sum(trust_scores) / len(trust_scores), 4) if trust_scores else 0.0,
            "max_corroboration": max(corroborations) if corroborations else 0,
            "conflict_flagged_docs": conflicts,
            "keyword_recall": round(len(kw_hits) / max(len(expected_kw), 1), 4),
            "matched_keywords": kw_hits,
            "graph_nodes": len(gres.get("nodes", [])),
            "graph_edges": len(gres.get("edges", [])),
            "query_latency_ms": query_ms,
            "graph_latency_ms": graph_ms,
        })
    return results


def render_markdown_report(report: dict) -> str:
    ent = report["entity_evaluation"]
    trp = report["triple_evaluation"]
    clm = report["claim_evaluation"]
    cnt = report["contradiction_evaluation"]
    ing = report["ingestion_summary"]
    lines = [
        f"# Evaluation Report — `{report['dataset_id']}` ({report['language'].upper()})",
        "",
        f"- **Timestamp (UTC):** {report['timestamp_utc']}",
        f"- **API URL:** `{report['api_url']}`",
        f"- **Case:** {report['case_name']}",
        "",
        "## 1. Ingestion Summary",
        f"- **Uploaded:** {ing['uploaded']} | **Completed:** {ing['completed']} | **Failed/Timeout:** {ing['failed']}",
        f"- **Total Wall-Clock Time:** {ing['wall_clock_seconds']}s",
        "",
        "## 2. Knowledge Graph Extraction",
        f"- **Extracted `:Entity` Nodes:** {ent['total_extracted_entity_nodes']}",
        f"- **Expected Entity Recall (exact):** {ent['exact_recall'] * 100:.1f}% ({len(ent['matched_exact'])}/{ent['expected_entity_count']})",
        f"- **Expected Entity Recall (diacritic-folded):** {ent['diacritic_folded_recall'] * 100:.1f}%",
        f"- **Missed Entities:** {', '.join(ent['missed_entities']) if ent['missed_entities'] else 'None'}",
        f"- **Expected Triple Recall (bi-temporal):** {trp['triple_recall'] * 100:.1f}% ({trp['matched_count']}/{trp['expected_triple_count']})",
        f"- **Extracted `:Claim` Nodes:** {clm['total_claim_nodes']} (`SUPPORTS`: {clm['supports_edges']}, `CONTRADICTS`: {clm['contradicts_edges']})",
        f"- **Expected Contradictions Detected:** {cnt['contradiction_recall'] * 100:.1f}% ({cnt['detected_count']}/{cnt['expected_contradiction_count']})",
        "",
        "## 3. Benchmark Queries (`/orchestration/query` & `/orchestration/graph`)",
        "",
        "| Query | Entity | Anchor Date | Docs | Confidence | Mean T(e) | Max Corrob. | Conflicts | KW Recall | Subgraph (N/E) | Query ms |",
        "| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]
    for q in report["query_evaluation"]:
        lines.append(
            f"| `{q['query_id']}` | {q['entity_name']} | {q['investigation_date']} | "
            f"{q['evidence_count']}/{q['min_expected_docs']} | {q['claim_confidence']:.3f} | "
            f"{q['mean_trust_score']:.3f} | {q['max_corroboration']} | {q['conflict_flagged_docs']} | "
            f"{q['keyword_recall'] * 100:.0f}% | {q['graph_nodes']}/{q['graph_edges']} | {q['query_latency_ms']} |"
        )
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Ingest & evaluate EN or RO test corpus against Evidence Orchestrator API.")
    parser.add_argument("--lang", choices=["en", "ro"], required=True, help="Dataset language folder to evaluate.")
    parser.add_argument("--api-url", default="http://localhost:8000", help="Backend FastAPI base URL.")
    parser.add_argument("--skip-upload", action="store_true", help="Skip uploading files; evaluate current graph state.")
    parser.add_argument("--nuke", action="store_true", help="Wipe DB/Neo4j/storage before uploading (POST /api/v1/ingest/system/nuke).")
    parser.add_argument("--poll-interval", type=int, default=5, help="Seconds between status polls.")
    parser.add_argument("--timeout", type=int, default=1800, help="Max total seconds to wait for ingestion.")
    parser.add_argument("--min-trust", type=float, default=0.05, help="min_trust_threshold passed to /orchestration/query.")
    args = parser.parse_args()

    base_url = args.api_url.rstrip("/")
    folder = DATASETS_DIR / args.lang
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    ground_truth = json.loads((folder / "ground_truth.json").read_text(encoding="utf-8"))

    # Quick health check
    try:
        api_json("GET", f"{base_url}/api/v1/ingest/stats", timeout=10)
    except Exception as exc:  # noqa: BLE001
        print(f"ERROR: Cannot reach backend API at {base_url}: {exc}")
        return 1

    if args.nuke and not args.skip_upload:
        print("Wiping existing system state via /api/v1/ingest/system/nuke ...")
        api_json("POST", f"{base_url}/api/v1/ingest/system/nuke", timeout=60)

    tracked: dict[str, dict] = {}
    wall_start = time.monotonic()

    if not args.skip_upload:
        print(f"\nUploading {len(manifest['files'])} files from datasets/{args.lang}/ ...")
        for entry in manifest["files"]:
            fpath = folder / entry["filename"]
            if not fpath.exists():
                print(f"  [MISSING] {fpath} — run `python scripts/fetch_datasets.py --lang {args.lang}` first!")
                return 1
            res = upload_single_file(base_url, fpath, entry["mime_type"])
            eid = str(res.get("evidence_id", uuid.uuid4()))
            st = res.get("status", "FAILED")
            tracked[eid] = {
                "file_name": entry["filename"],
                "modality": entry["modality"],
                "mime_type": entry["mime_type"],
                "status": st,
                "message": res.get("message", ""),
                "uploaded_at": time.monotonic(),
                "duration_s": 0.0,
            }
            print(f"  [{st}] {entry['filename']} -> {eid} ({res.get('message', '')})")

        print("\nPolling Celery worker completion ...")
        tracked = wait_for_completion(base_url, tracked, args.poll_interval, args.timeout)
        # Brief pause to let final Neo4j transactions settle
        time.sleep(2)

    wall_clock = round(time.monotonic() - wall_start, 2)

    print("\nRunning Knowledge Graph & Benchmark Query evaluation ...")
    entity_eval = evaluate_entities(base_url, ground_truth)
    triple_eval = evaluate_triples(base_url, ground_truth)
    claim_eval_raw = evaluate_claims(base_url)
    query_eval = evaluate_queries(base_url, ground_truth, args.min_trust)
    contradiction_eval = evaluate_contradictions(ground_truth, claim_eval_raw, query_eval)
    claim_eval = {k: v for k, v in claim_eval_raw.items() if not k.startswith("_")}

    completed_cnt = sum(1 for v in tracked.values() if v["status"] == "COMPLETED")
    failed_cnt = sum(1 for v in tracked.values() if v["status"] not in ("COMPLETED",))

    report = {
        "dataset_id": manifest["dataset_id"],
        "case_name": manifest["case_name"],
        "language": args.lang,
        "api_url": base_url,
        "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "ingestion_summary": {
            "uploaded": len(tracked),
            "completed": completed_cnt,
            "failed": failed_cnt,
            "wall_clock_seconds": wall_clock,
            "files": list(tracked.values()),
        },
        "entity_evaluation": entity_eval,
        "triple_evaluation": triple_eval,
        "claim_evaluation": claim_eval,
        "contradiction_evaluation": contradiction_eval,
        "query_evaluation": query_eval,
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d_%H%M%S")
    json_path = REPORTS_DIR / f"{args.lang}_eval_{ts}.json"
    md_path = REPORTS_DIR / f"{args.lang}_eval_{ts}.md"
    json_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    md_text = render_markdown_report(report)
    md_path.write_text(md_text, encoding="utf-8")

    print("\n" + md_text)
    print(f"Saved reports:\n  JSON: {json_path}\n  MD:   {md_path}")
    return 1 if (not args.skip_upload and failed_cnt > 0) else 0


if __name__ == "__main__":
    sys.exit(main())
