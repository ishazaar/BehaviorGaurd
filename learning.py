"""Per-participant verification. No seed data, interpolation or resampling."""
import hashlib
import hmac
import io
import json
import math

import joblib
import numpy as np
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import confusion_matrix
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

PHRASE = "the quick brown fox jumps over the lazy dog"
MIN_ROUNDS = 3
SAMPLES_PER_ROUND = 3
THRESHOLD = 0.60
BOUNDS = {
    "hold_ms": (1, 5000), "hold_sd": (0, 5000),
    "flight_ms": (-5000, 5000), "flight_sd": (0, 10000),
    "interval_ms": (12, 5000), "interval_sd": (0, 10000),
    "typing_ms": (600, 120000), "corrections": (0, 80),
    "speed": (5, 12000), "acceleration": (0, 2_000_000),
    "efficiency": (0.0001, 1), "click_ms": (1, 5000),
    "click_sd": (0, 5000), "between_ms": (40, 20000),
    "between_sd": (0, 20000), "offset_px": (0, 60),
    "mouse_ms": (250, 120000)
}
COLUMNS = list(BOUNDS)


def clean(data):
    if not isinstance(data, dict) or set(data) != set(BOUNDS):
        raise ValueError("Incomplete measurement. Please repeat both tasks.")
    for key, (lo, hi) in BOUNDS.items():
        x = data[key]
        if type(x) not in (float, int) or not lo <= x <= hi or not math.isfinite(x):
            raise ValueError(f"Measurement out of range ({key}). Please repeat the test at a natural pace.")
    if int(data["corrections"]) != data["corrections"]:
        raise ValueError("Invalid correction count.")
    return {k: round(data[k], 5) for k in COLUMNS}


def measure(y, guesses):
    tn, fp, fn, tp = map(int, confusion_matrix(y, guesses, labels=[0, 1]).ravel())
    return {
        "accuracy": (tp + tn) / len(y), "precision": tp / (tp + fp) if tp + fp else None,
        "recall": tp / (tp + fn), "f1": 2 * tp / (2 * tp + fp + fn),
        "far": fp / (fp + tn), "frr": fn / (tp + fn),
        "tn": tn, "fp": fp, "fn": fn, "tp": tp
    }


def evaluate(model, x):
    forest = model["rf"].predict_proba(x)[:, 1]
    margin = model["svm"].decision_function(x)
    return forest, margin, (forest >= THRESHOLD) & (margin >= 0)


def train(rows, uid):
    # SQL orders rows by capture ID. An entire collection login stays in one split.
    rounds = {}
    for r in rows:
        rounds.setdefault(r["uid"], {}).setdefault(r["batch"], []).append(r)
    eligible = {p: [v for v in sessions.values() if len(v) >= SAMPLES_PER_ROUND]
                for p, sessions in rounds.items()}
    eligible = {p: v for p, v in eligible.items() if len(v) >= MIN_ROUNDS}
    if uid not in eligible or len(eligible) < 2:
        raise ValueError("Two participants must each finish three enrolment sessions.")
    fit, test = [], []
    for sessions in eligible.values():
        for group in sessions[:-1]:
            fit.extend(group)
        test.extend(sessions[-1])

    def arrays(records):
        features = [clean(json.loads(r["features"])) for r in records]
        return ([[v[k] for k in COLUMNS] for v in features],
                np.array([int(r["uid"] == uid) for r in records]))

    x, y = arrays(fit)
    xt, yt = arrays(test)
    model = {
        "rf": RandomForestClassifier(n_estimators=160, random_state=37, class_weight="balanced", n_jobs=1),
        "svm": make_pipeline(StandardScaler(), SVC(C=1.0, kernel="rbf", class_weight="balanced")),
        "version": sklearn.__version__, "schema": COLUMNS, "threshold": THRESHOLD,
    }
    model["rf"].fit(x, y)
    model["svm"].fit(x, y)
    prob, margin, accept = evaluate(model, xt)
    report = {
        "fit": len(fit), "test": len(test), "genuine": int(yt.sum()), "people": len(eligible),
        "metrics": {"Random Forest": measure(yt, prob >= THRESHOLD),
                    "SVM": measure(yt, margin >= 0),
                    "Combined rule": measure(yt, accept)},
        "importance": dict(zip(COLUMNS, model["rf"].feature_importances_.tolist()))
    }
    buf = io.BytesIO()
    joblib.dump(model, buf, compress=3)
    return buf.getvalue(), report, list(eligible)


def sign(secret, uid, blob):
    return hmac.new(secret, f"bg-verifier-v1|{uid}|".encode() + blob, hashlib.sha256).hexdigest()


def predict(secret, uid, row, sample):
    blob = row["artifact"]
    if row["version"] != sklearn.__version__ or not hmac.compare_digest(
            sign(secret, uid, blob), row["mac"]):
        raise ValueError("Model integrity or version error")
    # Never load a user-supplied model. Only our signed training output is accepted.
    model = joblib.load(io.BytesIO(blob))
    if (model["version"], model["schema"], model["threshold"]) != (sklearn.__version__, COLUMNS, THRESHOLD):
        raise ValueError("Retraining required")
    prob, margin, accepted = evaluate(model, [[sample[k] for k in COLUMNS]])
    return float(prob[0]), float(margin[0]), bool(accepted[0])
