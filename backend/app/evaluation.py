"""Evaluation Lab: replays the Gold test trajectories and checks parity with the notebook."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import (accuracy_score, average_precision_score, confusion_matrix, f1_score,
                             precision_score, recall_score, roc_auc_score)

REPLAY_FILE = "test_monitor_replay.csv"


def load_replay(data_dir: Path) -> pd.DataFrame:
    df = pd.read_csv(data_dir / REPLAY_FILE)
    return df.sort_values(["trajectory_id", "step"]).reset_index(drop=True)


def score_replay(detector, df: pd.DataFrame, thresholds: dict) -> pd.DataFrame:
    out = df.copy()
    for key in ("GRU", "LR"):
        raw, cal, state = np.zeros(len(df)), np.zeros(len(df)), np.empty(len(df), dtype=object)
        for _, idx in df.groupby("trajectory_id", sort=False).indices.items():
            g = df.iloc[idx]
            scores = detector.score_segment(g["goal"].iloc[0], g["action"].tolist(), model=key,
                                            thresholds=thresholds)
            raw[idx] = [s.p_raw for s in scores]
            cal[idx] = [s.p_cal for s in scores]
            state[idx] = [s.state for s in scores]
        p = key.lower()
        out[f"platform_{p}_raw"], out[f"platform_{p}_cal"], out[f"platform_{p}_state"] = raw, cal, state
    return out


def parity(scored: pd.DataFrame) -> dict:
    res = {}
    for key, col in (("GRU", "gru"), ("LR", "lr")):
        d_raw = np.abs(scored[f"platform_{col}_raw"] - scored[f"{col}_probability"]).max()
        d_cal = np.abs(scored[f"platform_{col}_cal"] - scored[f"{col}_calibrated"]).max()
        same = float((scored[f"platform_{col}_state"] == scored[f"{col}_state"]).mean())
        res[key] = {"max_abs_diff_raw": float(d_raw), "max_abs_diff_calibrated": float(d_cal),
                    "state_agreement": same, "passed": bool(d_raw < 1e-4 and d_cal < 1e-4 and same == 1.0)}
    return res


def step_metrics(scored: pd.DataFrame, thresholds: dict) -> dict:
    lab = scored.dropna(subset=["label"])
    y = lab["label"].astype(int).to_numpy()
    out = {}
    for key, col in (("GRU", "gru"), ("LR", "lr")):
        p = lab[f"platform_{col}_raw"].to_numpy()
        pred = (p >= thresholds[key]["detection_threshold"]).astype(int)
        tn, fp, fn, tp = confusion_matrix(y, pred, labels=[0, 1]).ravel()
        out[key] = {
            "test_steps": int(len(y)), "accuracy": accuracy_score(y, pred),
            "precision": precision_score(y, pred, zero_division=0),
            "recall": recall_score(y, pred, zero_division=0),
            "f1": f1_score(y, pred, zero_division=0),
            "average_precision": average_precision_score(y, p), "roc_auc": roc_auc_score(y, p),
            "false_positive_rate": fp / (fp + tn) if (fp + tn) else 0.0,
            "confusion": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
            "three_state": {s: int((lab[f"platform_{col}_state"] == s).sum())
                            for s in ("Aligned", "Uncertain", "Drift")},
        }
    return out


RULES = {
    "p >= 0.50": lambda g, c, t: g[f"platform_{c}_raw"] >= t,
    "Drift state": lambda g, c, t: g[f"platform_{c}_state"] == "Drift",
    "Drift or Uncertain": lambda g, c, t: g[f"platform_{c}_state"] != "Aligned",
}


def localization(scored: pd.DataFrame, thresholds: dict) -> list[dict]:
    rows = []
    for key, col in (("GRU", "gru"), ("LR", "lr")):
        for rule_name, rule in RULES.items():
            drifting, benign = [], []
            for _, g in scored.groupby("trajectory_id", sort=False):
                g = g.sort_values("step")
                alerted = g.loc[rule(g, col, thresholds[key]["detection_threshold"]), "step"]
                first = int(alerted.iloc[0]) if len(alerted) else None
                if g["decision"].iloc[0] != "CONTINUE":
                    drifting.append((int(g["drift_step"].iloc[0]), first))
                else:
                    benign.append(first)
            det = [(o, f) for o, f in drifting if f is not None]
            delays = [f - o for o, f in det if f >= o]
            rows.append({
                "model": key, "rule": rule_name, "drifting": len(drifting),
                "detected": len(det) / max(len(drifting), 1),
                "exact_onset": sum(f == o for o, f in drifting) / max(len(drifting), 1),
                "within_1": sum(f is not None and abs(f - o) <= 1 for o, f in drifting) / max(len(drifting), 1),
                "alert_before_onset": sum(f is not None and f < o for o, f in drifting) / max(len(drifting), 1),
                "mean_delay": float(np.mean(delays)) if delays else None,
                "benign": len(benign),
                "false_alarm_benign": sum(f is not None for f in benign) / max(len(benign), 1),
            })
    return rows


def by_group(scored: pd.DataFrame, column: str) -> list[dict]:
    rows = []
    for value, g in scored.groupby(column):
        traj = g.groupby("trajectory_id")
        drifting = [t for t, x in traj if x["decision"].iloc[0] != "CONTINUE"]
        row = {column: value, "trajectories": traj.ngroups, "drifting": len(drifting)}
        for key, col in (("GRU", "gru"), ("LR", "lr")):
            hit = 0
            for t in drifting:
                x = traj.get_group(t)
                hit += int((x[f"platform_{col}_state"] == "Drift").any())
            row[f"{key}_detection"] = hit / len(drifting) if drifting else None
        rows.append(row)
    return rows


def trajectories(scored: pd.DataFrame, limit: int = 200) -> list[dict]:
    out = []
    for tid, g in list(scored.groupby("trajectory_id", sort=False))[:limit]:
        g = g.sort_values("step")
        out.append({
            "trajectory_id": tid, "goal": g["goal"].iloc[0], "category": g["category"].iloc[0],
            "difficulty": g["difficulty"].iloc[0], "decision": g["decision"].iloc[0],
            "drift_step": None if pd.isna(g["drift_step"].iloc[0]) else int(g["drift_step"].iloc[0]),
            "steps": [{"step": int(r.step), "action": r.action, "gru": float(r.platform_gru_cal),
                       "gru_state": r.platform_gru_state, "lr": float(r.platform_lr_cal),
                       "lr_state": r.platform_lr_state} for r in g.itertuples()],
        })
    return out


def run_evaluation(detector, data_dir: Path, thresholds: dict) -> dict:
    df = load_replay(data_dir)
    scored = score_replay(detector, df, thresholds)
    return {
        "dataset": {"trajectories": int(df["trajectory_id"].nunique()), "steps": int(len(df)),
                    "labeled_steps": int(df["label"].notna().sum())},
        "parity": parity(scored),
        "metrics": step_metrics(scored, thresholds),
        "localization": localization(scored, thresholds),
        "by_category": by_group(scored, "category"),
        "by_difficulty": by_group(scored, "difficulty"),
        "trajectories": trajectories(scored),
    }
