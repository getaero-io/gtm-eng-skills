"""Known-answer check for train_outcome_model.py on synthetic restaurant-revenue data.

Run:  .venv/bin/python scripts/tests/test_outcome_model.py
"""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import train_outcome_model  # noqa: E402


def synthetic(n: int = 300, seed: int = 3) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    vertical = rng.choice(["qsr", "fine_dining", "cafe"], n)
    reviews = rng.lognormal(5, 1, n)
    noise_feature = rng.normal(size=n)
    k = pd.Series(vertical).map({"qsr": 3.0, "fine_dining": 8.0, "cafe": 1.0}).to_numpy()
    revenue = k * 1000 * reviews**0.6 * rng.lognormal(0, 0.2, n)
    reviews_obs = np.where(rng.random(n) < 0.1, np.nan, reviews)  # 10% unknown coverage
    return pd.DataFrame({"place_id": range(n), "parent_id": rng.integers(0, 120, n), "vertical": vertical,
                         "review_count": reviews_obs, "noise": noise_feature, "revenue_usd": revenue})


def test_recovers_signal_and_beats_baselines() -> None:
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / "features.csv"
        df = synthetic(330)
        df.loc[300:, "revenue_usd"] = np.nan  # 30 unlabeled rows to score
        df.to_csv(src, index=False)
        meta = train_outcome_model.main(["--input", str(src), "--target", "revenue_usd", "--id", "place_id",
                                         "--segment", "vertical", "--group", "parent_id", "--out-dir", d])
        signals = json.loads((Path(d) / "signals.json").read_text())
        top = signals[0]
        assert top["feature"] == "review_count", top
        assert top["within_segment_mean"] > 0.8, top
        noise = next(s for s in signals if s["feature"] == "noise")
        assert abs(noise["within_segment_mean"]) < 0.2, noise

        m = meta["models"]
        assert m["ridge"]["median_miss_x"] < m["baseline_segment_median"]["median_miss_x"] < m["baseline_median"]["median_miss_x"]
        assert m["gradient_boosting"]["within_2x"] > 0.8, m["gradient_boosting"]
        assert set(m["ridge"]["by_size_band"]) == {"small", "mid", "large"}, m["ridge"].keys()
        preds = pd.read_csv(Path(d) / "predictions.csv")
        assert len(preds) == 300 and preds["ridge"].notna().all()
        assert meta["best_beats_baseline"] and meta["best_model"] in m
        unl = pd.read_csv(Path(d) / "predictions_unlabeled.csv")
        assert len(unl) == 30 and unl["place_id"].min() == 300 and (unl["predicted_revenue_usd"] > 0).all()


def test_sparse_features_and_small_segment() -> None:
    df = pd.DataFrame({"segment": ["rare"] + ["common"] * 19,
                       "sparse": [1.0, 2.0] + [np.nan] * 18,
                       "empty": [np.nan] * 20})
    X = train_outcome_model.numeric_features(df, ["sparse", "empty"])
    assert "empty" not in X
    report, preds = train_outcome_model.backtest(df, X, np.arange(1, 21, dtype=float), "segment", None, 5, True)
    assert preds.notna().all().all()
    assert report["ridge"]["by_segment"]["rare"]["n"] == 1
    assert report["ridge"]["by_segment"]["rare"]["spearman"] is None


def test_invalid_targets_and_groups() -> None:
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / "features.csv"
        df = pd.DataFrame({"target": np.arange(1, 21, dtype=float), "group": ["a"] * 10 + ["b"] * 10,
                           "feature": range(20)})
        args = ["--input", str(src), "--target", "target", "--group", "group", "--out-dir", d]
        for value in (0, -1):
            df.loc[0, "target"] = value
            df.to_csv(src, index=False)
            try:
                train_outcome_model.main(args)
                assert False, "nonpositive log target was accepted"
            except SystemExit as exc:
                assert "values <= 0" in str(exc)
        df.loc[0, "target"] = 1
        df.to_csv(src, index=False)
        try:
            train_outcome_model.main(args)
            assert False, "too few groups were accepted"
        except SystemExit as exc:
            assert "fewer than 5 groups" in str(exc)


if __name__ == "__main__":
    test_recovers_signal_and_beats_baselines()
    test_sparse_features_and_small_segment()
    test_invalid_targets_and_groups()
    print("ok")
