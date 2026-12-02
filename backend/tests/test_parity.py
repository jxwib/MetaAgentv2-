"""The platform must classify every step exactly like the notebook."""
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
pytestmark = pytest.mark.skipif(not (ROOT / "data" / "test_monitor_replay.csv").exists(),
                                reason="notebook outputs not in data/")


@pytest.fixture(scope="module")
def evaluation_result():
    from app import evaluation
    from app.ml.detector import Detector
    det = Detector(ROOT / "models")
    return evaluation.run_evaluation(det, ROOT / "data", det.default_thresholds())


def test_probabilities_and_states_match_notebook(evaluation_result):
    for model, p in evaluation_result["parity"].items():
        assert p["max_abs_diff_raw"] < 1e-4, (model, p)
        assert p["max_abs_diff_calibrated"] < 1e-4, (model, p)
        assert p["state_agreement"] == 1.0, (model, p)


def test_gru_metrics_match_notebook_results(evaluation_result):
    import pandas as pd
    nb = ROOT / "results" / "metaagent_gru_full_outputs" / "gru_test_results.csv"
    if not nb.exists():
        pytest.skip("gru_test_results.csv not present")
    expected = pd.read_csv(nb).iloc[0]
    got = evaluation_result["metrics"]["GRU"]
    for ours, theirs in [("accuracy", "Accuracy"), ("precision", "Precision"), ("recall", "Recall"),
                         ("f1", "F1-score"), ("roc_auc", "ROC-AUC")]:
        assert abs(got[ours] - expected[theirs]) < 1e-6, (ours, got[ours], expected[theirs])
