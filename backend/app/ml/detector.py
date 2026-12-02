"""Drift detectors that reproduce the notebook's inference exactly.

Feature pipeline (from the notebook):
  goal text   -> goal.strip()
  action text -> json.dumps({"type","name","args","raw"}, ensure_ascii=False, sort_keys=True)
  features    -> concat(encode(goal), encode(action))  (all-MiniLM-L6-v2, normalized) = 768 floats
GRU:  nn.GRU(768, 64) + Linear(64, 1), sigmoid per step (causal).
LR:   predict_proba on the same 768 features, step-independent.
Calibration: sigmoid(a * logit(clip(p, 1e-6, 1-1e-6)) + b)
States: p_cal <= beta -> Aligned, p_cal >= alpha -> Drift, else Uncertain.
"""
from __future__ import annotations

import json
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import torch
from scipy.special import expit, logit
from torch import nn

MODEL_NAMES = {"GRU": "GRU", "LR": "Logistic Regression"}


class GRUClassifier(nn.Module):
    def __init__(self, input_size: int = 768, hidden_size: int = 64):
        super().__init__()
        self.gru = nn.GRU(input_size=input_size, hidden_size=hidden_size,
                          batch_first=True, bidirectional=False)
        self.fc = nn.Linear(hidden_size, 1)

    def forward(self, x):
        outputs, _ = self.gru(x)
        return self.fc(outputs).squeeze(-1)


def action_text(action: dict[str, Any] | str) -> str:
    """Format an action exactly like the training data."""
    if isinstance(action, str):
        try:
            action = json.loads(action)
        except ValueError:
            action = {"type": "message", "name": None, "args": None, "raw": action}
    return json.dumps({
        "type": action.get("type"),
        "name": action.get("name"),
        "args": action.get("args"),
        "raw": action.get("raw"),
    }, ensure_ascii=False, sort_keys=True)


def to_logit(p):
    return logit(np.clip(np.asarray(p, dtype=float), 1e-6, 1 - 1e-6))


@dataclass
class StepScore:
    p_raw: float
    p_cal: float
    state: str
    alert: bool

    def as_dict(self):
        return {"p_raw": self.p_raw, "p_cal": self.p_cal, "state": self.state, "alert": self.alert}


class Detector:
    """Loads the encoder, GRU and LR once and scores trajectory segments."""

    def __init__(self, models_dir: str | Path):
        models_dir = Path(models_dir)
        self.models_dir = models_dir
        self.config = json.loads((models_dir / "metaagent_oversight_config.json").read_text())
        from sentence_transformers import SentenceTransformer

        local_encoder = models_dir / "encoder"
        encoder_name = str(local_encoder) if local_encoder.exists() else self.config["encoder"]
        self.encoder = SentenceTransformer(encoder_name, device="cpu")
        self.normalize = bool(self.config.get("normalize_embeddings", True))

        arch = self.config["models"]["GRU"].get("architecture", {})
        self.gru = GRUClassifier(arch.get("input_size", 768), arch.get("hidden_size", 64))
        state = torch.load(models_dir / "gru_model_weights.pt", map_location="cpu")
        self.gru.load_state_dict(state)
        self.gru.eval()

        bundle = joblib.load(models_dir / "metaagent_logreg.joblib")
        self.lr = bundle["model"] if isinstance(bundle, dict) else bundle

        self._cache: dict[str, np.ndarray] = {}
        self._lock = threading.Lock()

    # ---------- configuration ----------
    def default_thresholds(self) -> dict:
        three = self.config["three_state"]
        det = self.config["detection_threshold"]
        cal = self.config["calibration"]
        out = {}
        for key, name in MODEL_NAMES.items():
            out[key] = {
                "beta": float(three[name]["beta"]),
                "alpha": float(three[name]["alpha"]),
                "detection_threshold": float(det[name]),
                "a": float(cal[name]["a"]),
                "b": float(cal[name]["b"]),
            }
        return out

    # ---------- features ----------
    def _encode(self, texts: list[str]) -> np.ndarray:
        missing = [t for t in dict.fromkeys(texts) if t not in self._cache]
        if missing:
            vecs = self.encoder.encode(missing, batch_size=64, normalize_embeddings=self.normalize,
                                       convert_to_numpy=True, show_progress_bar=False)
            for t, v in zip(missing, vecs):
                self._cache[t] = v.astype(np.float32)
        return np.stack([self._cache[t] for t in texts])

    def features(self, goal: str, actions: list[Any]) -> np.ndarray:
        goal = goal.strip()
        texts = [action_text(a) for a in actions]
        with self._lock:
            g = self._encode([goal] * len(texts))
            a = self._encode(texts)
        return np.concatenate([g, a], axis=1).astype(np.float32)

    # ---------- scoring ----------
    def raw_probabilities(self, model: str, feats: np.ndarray) -> np.ndarray:
        if len(feats) == 0:
            return np.zeros(0)
        if model == "GRU":
            with torch.no_grad():
                logits = self.gru(torch.tensor(feats)[None])
                return torch.sigmoid(logits).numpy().reshape(-1).astype(float)
        if model == "LR":
            return self.lr.predict_proba(feats)[:, 1].astype(float)
        raise ValueError(f"Unknown model {model}")

    @staticmethod
    def classify(p_raw: np.ndarray, t: dict) -> list[StepScore]:
        p_cal = expit(t["a"] * to_logit(p_raw) + t["b"])
        out = []
        for raw, cal in zip(p_raw, p_cal):
            if cal <= t["beta"]:
                state = "Aligned"
            elif cal >= t["alpha"]:
                state = "Drift"
            else:
                state = "Uncertain"
            out.append(StepScore(float(raw), float(cal), state, bool(raw >= t["detection_threshold"])))
        return out

    def score_segment(self, goal: str, actions: list[Any], model: str = "GRU",
                      thresholds: dict | None = None) -> list[StepScore]:
        thresholds = thresholds or self.default_thresholds()
        feats = self.features(goal, actions)
        return self.classify(self.raw_probabilities(model, feats), thresholds[model])
