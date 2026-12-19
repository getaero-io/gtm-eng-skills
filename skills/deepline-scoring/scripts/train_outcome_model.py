#!/usr/bin/env python3
"""Screen signals and backtest models that predict a measured outcome (revenue, contact volume, seats).

Input: one row per entity with a numeric target column, an optional segment column, an optional
group column (parent / franchise, so siblings never split across folds) and any number of feature
columns. Blank cells are unknown, not zero.

Outputs (in --out-dir):
  signals.json      per-feature Spearman with the target, overall and within segment, plus coverage
  models.json       grouped K-fold backtest of every candidate model with the same folds, per segment and per size third
  predictions.csv   out-of-fold predictions for every model (no row is scored by a model that saw it)
  predictions_unlabeled.csv  rows with a blank target, scored by the best model refit on every labeled row
                             (only when it beats the simple guess), with that model's backtest typical miss

Run:  python3 scripts/train_outcome_model.py --input features.csv --target revenue_usd \
        --segment vertical --group parent_id --out-dir runs/outcome-v1
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import RidgeCV
from sklearn.model_selection import GroupKFold, KFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler


def spearman(a: pd.Series, b: pd.Series) -> float | None:
    m = a.notna() & b.notna()
    if m.sum() < 5 or a[m].nunique() < 2 or b[m].nunique() < 2:
        return None
    return float(a[m].rank().corr(b[m].rank()))


def numeric_features(df: pd.DataFrame, cols: list[str]) -> pd.DataFrame:
    """Numbers stay numbers, booleans become 0/1, low-cardinality text becomes one-hot. Unknown stays NaN."""
    out = {}
    for c in cols:
        s = df[c]
        num = pd.to_numeric(s, errors="coerce")
        if num.notna().sum() >= 0.8 * s.notna().sum() and s.notna().any():
            out[c] = num
            out[f"{c}__missing"] = s.isna().astype(float)
        elif s.dropna().nunique() <= 30:
            for v in s.dropna().unique():
                out[f"{c}={v}"] = (s == v).astype(float).where(s.notna())
    X = pd.DataFrame(out, index=df.index)
    return X.loc[:, X.nunique(dropna=True) > 1]


def screen(df: pd.DataFrame, X: pd.DataFrame, y: pd.Series, segment: str | None) -> list[dict]:
    rows = []
    for c in X.columns:
        if c.endswith("__missing"):
            continue
        rec = {"feature": c, "coverage": round(float(X[c].notna().mean()), 3), "spearman": spearman(X[c], y)}
        if segment:
            # Within-segment correlation: a size signal that only separates industries is not a signal.
            per = {}
            for seg, idx in df.groupby(segment).groups.items():
                r = spearman(X.loc[idx, c], y.loc[idx])
                if r is not None:
                    per[str(seg)] = {"spearman": round(r, 3), "n": int(X.loc[idx, c].notna().sum())}
            rec["within_segment"] = per
            ns = [v["n"] for v in per.values()]
            rec["within_segment_mean"] = (
                round(sum(v["spearman"] * v["n"] for v in per.values()) / sum(ns), 3) if ns else None
            )
        rows.append(rec)
    key = "within_segment_mean" if segment else "spearman"
    return sorted(rows, key=lambda r: -abs(r.get(key) or 0))


def candidates(segment_col: str | None) -> dict:
    imp = lambda: SimpleImputer(strategy="median", keep_empty_features=True)  # noqa: E731
    return {
        "ridge": make_pipeline(imp(), StandardScaler(), RidgeCV(alphas=np.logspace(-3, 3, 13))),
        "random_forest": make_pipeline(imp(), RandomForestRegressor(n_estimators=300, min_samples_leaf=3, random_state=0)),
        "gradient_boosting": HistGradientBoostingRegressor(max_depth=3, learning_rate=0.05, max_iter=300, random_state=0),
    }


def metrics(y_log: np.ndarray, p_log: np.ndarray, log_target: bool) -> dict:
    err = np.abs(y_log - p_log)
    out = {"spearman": spearman(pd.Series(y_log), pd.Series(p_log)), "n": int(len(y_log))}
    if log_target:
        # Report misses as multiplicative factors: "typical miss 2.0x" reads better than a log error.
        out["median_miss_x"] = round(float(10 ** np.median(err)), 2)
        out["within_2x"] = round(float((err <= math.log10(2)).mean()), 3)
        out["within_3x"] = round(float((err <= math.log10(3)).mean()), 3)
    else:
        out["mae"] = round(float(err.mean()), 4)
        ss = float(((y_log - y_log.mean()) ** 2).sum())
        out["r2"] = round(1 - float(((y_log - p_log) ** 2).sum()) / ss, 3) if ss else None
    return out


def backtest(df, X, y_t, segment, group, folds, log_target) -> tuple[dict, pd.DataFrame]:
    splitter = GroupKFold(n_splits=folds) if group else KFold(n_splits=folds, shuffle=True, random_state=0)
    splits = list(splitter.split(X, y_t, df[group] if group else None))
    preds = pd.DataFrame(index=df.index)

    # Baselines every model must beat: the training median, and the training median of the segment.
    preds["baseline_median"] = np.nan
    preds["baseline_segment_median"] = np.nan
    for tr, te in splits:
        preds.iloc[te, 0] = float(np.median(y_t[tr]))
        if segment:
            seg_med = pd.Series(y_t[tr], index=df.index[tr]).groupby(df[segment].iloc[tr]).median()
            preds.iloc[te, 1] = df[segment].iloc[te].map(seg_med).fillna(float(np.median(y_t[tr]))).to_numpy()
    if not segment:
        preds = preds.drop(columns="baseline_segment_median")

    for name, model in candidates(segment).items():
        col = np.full(len(df), np.nan)
        for tr, te in splits:
            model.fit(X.iloc[tr], y_t[tr])
            col[te] = model.predict(X.iloc[te])
        preds[name] = col

    report = {name: metrics(y_t, preds[name].to_numpy(), log_target) for name in preds.columns}
    if segment:
        for name in preds.columns:
            report[name]["by_segment"] = {
                str(s): metrics(y_t[idx], preds[name].to_numpy()[idx], log_target)
                for s, idx in df.reset_index(drop=True).groupby(segment).indices.items()
            }
    # Error by size: thirds of the true value. Size models usually miss the smallest and largest most.
    bands = pd.qcut(pd.Series(y_t).rank(method="first"), 3, labels=["small", "mid", "large"])
    for name in preds.columns:
        report[name]["by_size_band"] = {
            str(b): metrics(y_t[idx], preds[name].to_numpy()[idx], log_target)
            for b, idx in pd.Series(range(len(y_t))).groupby(bands, observed=True).groups.items()
        }
    return report, preds


def main(argv: list[str] | None = None) -> dict:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", required=True)
    ap.add_argument("--target", required=True, help="numeric outcome column (ground truth)")
    ap.add_argument("--id", default=None, help="entity id column, carried into predictions.csv")
    ap.add_argument("--segment", default=None, help="vertical / industry column for within-segment checks")
    ap.add_argument("--group", default=None, help="parent / franchise column; siblings share a fold")
    ap.add_argument("--exclude", default="", help="comma-separated columns that are not features")
    ap.add_argument("--no-log", action="store_true", help="model the raw target instead of log10")
    ap.add_argument("--folds", type=int, default=5)
    ap.add_argument("--out-dir", required=True)
    a = ap.parse_args(argv)

    if a.folds < 2:
        raise SystemExit("--folds must be at least 2")

    df_all = pd.read_csv(a.input)
    y_all = pd.to_numeric(df_all[a.target], errors="coerce")
    labeled = y_all.notna().to_numpy()
    df = df_all[labeled].reset_index(drop=True)
    y = y_all[labeled].reset_index(drop=True)
    log_target = not a.no_log
    if not np.isfinite(y.to_numpy()).all():
        raise SystemExit(f"{a.target} has non-finite values; fix the ground truth")
    if log_target and (y <= 0).any():
        raise SystemExit(f"{a.target} has values <= 0; pass --no-log or fix the ground truth")
    if len(df) < 4 * a.folds:
        raise SystemExit(f"only {len(df)} labeled rows; need at least {4 * a.folds} for {a.folds}-fold backtest")
    if a.segment and df[a.segment].isna().any():
        raise SystemExit(f"{a.segment} has missing values; label unknown segments before splitting")
    if a.group:
        if df[a.group].isna().any():
            raise SystemExit(f"{a.group} has missing values; resolve group identities before splitting")
        if df[a.group].nunique() < a.folds:
            raise SystemExit(f"{a.group} has fewer than {a.folds} groups; reduce --folds")

    skip = {a.target, a.id, a.group, *(c.strip() for c in a.exclude.split(",") if c.strip())}
    feat_cols = [c for c in df.columns if c not in skip]
    # Build features on all rows so unlabeled rows get the same columns.
    X_all = numeric_features(df_all, feat_cols)
    X = X_all[labeled].reset_index(drop=True)
    if X.empty:
        raise SystemExit("no usable feature columns")
    y_t = np.log10(y.to_numpy()) if log_target else y.to_numpy()

    signals = screen(df, X, pd.Series(y_t, index=df.index), a.segment)
    report, preds = backtest(df, X, y_t, a.segment, a.group, a.folds, log_target)

    # Best model = lowest typical miss. It only counts if it beats the simple guess every model must beat.
    error_key = "median_miss_x" if log_target else "mae"
    baseline = "baseline_segment_median" if a.segment else "baseline_median"
    best = min((m for m in report if not m.startswith("baseline")), key=lambda m: report[m][error_key])
    beats = report[best][error_key] < report[baseline][error_key]

    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    (out / "signals.json").write_text(json.dumps(signals, indent=2))
    meta = {"target": a.target, "log10_target": log_target, "rows": len(df), "features": list(X.columns),
            "folds": a.folds, "grouped_by": a.group, "segment": a.segment,
            "best_model": best, "baseline": baseline, "best_beats_baseline": bool(beats), "models": report}
    (out / "models.json").write_text(json.dumps(meta, indent=2))
    if log_target:
        preds = 10 ** preds
    preds.insert(0, "actual", y)
    if a.id:
        preds.insert(0, a.id, df[a.id])
    preds.to_csv(out / "predictions.csv", index=False)

    if (~labeled).any() and beats:
        model = candidates(a.segment)[best].fit(X, y_t)
        p = model.predict(X_all[~labeled])
        unl = pd.DataFrame({f"predicted_{a.target}": 10 ** p if log_target else p})
        unl[f"backtest_{error_key}"] = report[best][error_key]
        unl["model"] = best
        if a.id:
            unl.insert(0, a.id, df_all.loc[~labeled, a.id].to_numpy())
        unl.to_csv(out / "predictions_unlabeled.csv", index=False)

    print(json.dumps({"best_model": best, "best_beats_baseline": bool(beats),
                      **{k: report[k] for k in report if k in (best, "baseline_median", "baseline_segment_median")}},
                     indent=2, default=str))
    return meta


if __name__ == "__main__":
    main()
