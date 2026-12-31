"""Focused stdlib unit tests for Journalist Workbench backend logic.

Run inside the API container or local venv:
    python -m unittest discover -s tests -v
"""

import json
import pathlib
import unittest

from app.orchestration.extractor import JUNK_ENTITY_NAMES, is_junk_entity
from app.orchestration.retriever import (
    _build_chains,
    _doc_scope_clause,
    _find_best_source_passage,
    _normalize_entity_type,
)


class TestJunkEntityFiltering(unittest.TestCase):
    def test_filters_placeholders_and_short_strings(self):
        for bad in ("", " ", "a", None, "None", "NULL", "n/a", "Unknown", "Document format", "unspecified"):
            self.assertTrue(is_junk_entity(bad), f"Expected junk: {bad!r}")

    def test_keeps_real_entities(self):
        for good in ("Dan Condrea", "Hexi Pharma", "Ministerul Sănătății", "Cluj-Napoca", "SRI"):
            self.assertFalse(is_junk_entity(good), f"Unexpectedly filtered: {good!r}")

    def test_junk_set_contains_core_placeholders(self):
        for key in ("none", "null", "unknown", "document format"):
            self.assertIn(key, JUNK_ENTITY_NAMES)


class TestInvestigationScoping(unittest.TestCase):
    def test_all_or_empty_is_unscoped(self):
        for raw in (None, "", "  ", "all", "ALL"):
            clause, params = _doc_scope_clause("d", raw)
            self.assertEqual(clause, "TRUE")
            self.assertEqual(params, {})

    def test_unassigned_scopes_to_null(self):
        clause, params = _doc_scope_clause("other", "unassigned")
        self.assertEqual(clause, "other.investigation_id IS NULL")
        self.assertEqual(params, {})

    def test_uuid_scopes_with_parameter(self):
        inv_id = "11111111-2222-3333-4444-555555555555"
        clause, params = _doc_scope_clause("d", inv_id)
        self.assertEqual(clause, "d.investigation_id = $investigation_id")
        self.assertEqual(params, {"investigation_id": inv_id})


class TestEntityNormalizationAndChains(unittest.TestCase):
    def test_normalize_entity_type(self):
        self.assertEqual(_normalize_entity_type("person"), "Person")
        self.assertEqual(_normalize_entity_type("institution"), "Organization")
        self.assertEqual(_normalize_entity_type("city"), "Location")
        self.assertEqual(_normalize_entity_type("contract"), "Asset")
        self.assertEqual(_normalize_entity_type("mystery"), "Other")

    def test_build_chains_detects_two_hop_and_skips_cycles(self):
        relations = [
            {
                "subject": "Dan Condrea",
                "subject_type": "Person",
                "predicate": "OWNS",
                "object": "Hexi Pharma",
                "object_type": "Organization",
                "source_doc_id": "doc-1",
                "source_doc_title": "Exhibit A",
            },
            {
                "subject": "Hexi Pharma",
                "subject_type": "Organization",
                "predicate": "SUPPLIES",
                "object": "Institutul Oncologic Cluj",
                "object_type": "Organization",
                "source_doc_id": "doc-2",
                "source_doc_title": "Exhibit B",
            },
            # Back-edge cycle to Dan Condrea should be ignored
            {
                "subject": "Hexi Pharma",
                "subject_type": "Organization",
                "predicate": "LED_BY",
                "object": "Dan Condrea",
                "object_type": "Person",
                "source_doc_id": "doc-1",
                "source_doc_title": "Exhibit A",
            },
        ]
        chains = _build_chains(relations, anchor_lower="hexi pharma", limit=10)
        self.assertEqual(len(chains), 1)
        chain = chains[0]
        self.assertEqual((chain["x"], chain["rel1"], chain["y"], chain["rel2"], chain["z"]), (
            "Dan Condrea", "OWNS", "Hexi Pharma", "SUPPLIES", "Institutul Oncologic Cluj"
        ))
        self.assertEqual(chain["source_doc_ids"], ["doc-1", "doc-2"])


class TestSourcePassageMatching(unittest.TestCase):
    def test_matches_romanian_sentence_across_diacritics(self):
        chunks = [
            {
                "chunk_id": "ch-1",
                "chunk_index": 0,
                "text": (
                    "Primul paragraf descrie procedurile administrative ale spitalului. "
                    "Testele de laborator ICECHIM au arătat că dezinfectantul Thor era diluat de zece ori. "
                    "Raportul a fost trimis ulterior către Ministerul Sănătății."
                ),
            }
        ]
        match = _find_best_source_passage(
            "ICECHIM laboratory tests showed Thor disinfectant was diluted ten times (diluat de zece ori).",
            chunks,
        )
        self.assertIsNotNone(match)
        self.assertEqual(match["chunk_id"], "ch-1")
        self.assertEqual(match["match_mode"], "MATCHED_PASSAGE")
        self.assertIn("ICECHIM", match["quote"])
        self.assertIn(match["quote"], match["chunk_text"])
        self.assertGreater(match["match_score"], 0.0)

    def test_returns_none_for_empty_chunks(self):
        self.assertIsNone(_find_best_source_passage("Any claim", []))


class TestColabNotebookParseFix(unittest.TestCase):
    def test_chunk_by_title_uses_valid_unstructured_kwarg(self):
        nb_path = pathlib.Path(__file__).resolve().parents[1] / "colab_gpu_worker.ipynb"
        nb = json.loads(nb_path.read_text(encoding="utf-8"))
        all_source = "\n".join(
            "".join(cell.get("source", []))
            for cell in nb.get("cells", [])
            if cell.get("cell_type") == "code"
        )
        self.assertIn("combine_text_under_n_chars=1200", all_source)
        self.assertNotIn("combine_under_n_chars=", all_source)


if __name__ == "__main__":
    unittest.main()
