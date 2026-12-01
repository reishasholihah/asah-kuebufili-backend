"""Latih dan bandingkan beberapa model intent dari dataset DS (CSV kolom: text,label).

    python train_intent.py data/intent_dataset.csv

Yang dilakukan:
1. Validasi label = lima label kontrak, buang baris kosong dan duplikat (cegah kebocoran data).
2. Cek keseimbangan kelas. Jika rasio kelas terbesar/terkecil > 1.5, pakai class_weight="balanced".
3. Split stratified train/test (test dipisahkan sebelum model apa pun dilatih).
4. Latih TF-IDF + {Logistic Regression, SVM (terkalibrasi), Naive Bayes} dengan data dan metrik sama.
5. Cetak tabel perbandingan (untuk README) dan simpan model terbaik (F1 macro, seri dipecah log loss) ke models/intent_model.joblib.
"""
import argparse
import os
import sys
from collections import Counter

import joblib
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score, log_loss
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC

from app.intent import LABELS
from eval.samples import OUT_OF_CONTEXT_ALL
from app.text import normalize_text

SEED = 42


def load_dataset(path: str) -> pd.DataFrame:
    df = pd.read_csv(path)
    if not {"text", "label"} <= set(df.columns):
        sys.exit("CSV harus punya kolom: text,label")
    df = df.dropna(subset=["text", "label"])
    df["text"] = df["text"].astype(str).str.strip()
    df["label"] = df["label"].astype(str).str.strip()
    unknown = set(df["label"]) - set(LABELS)
    if unknown:
        sys.exit(f"Label di luar kontrak: {sorted(unknown)}. Label sah: {list(LABELS)}")
    before = len(df)
    df = df.assign(_key=df["text"].map(normalize_text)).drop_duplicates("_key").drop(columns="_key")
    print(f"Baris: {before} -> {len(df)} setelah buang duplikat (setelah normalisasi)")
    return df


def warn_if_eval_questions_leaked(df: pd.DataFrame, threshold: float = 0.7) -> None:
    """Pertanyaan di eval/samples.py harus tidak pernah dilihat model. Beri peringatan jika ada yang
    sama atau sangat mirip (cosine TF-IDF >= threshold) dengan baris dataset."""
    texts = df["text"].tolist()
    vec = TfidfVectorizer(preprocessor=normalize_text).fit(texts + OUT_OF_CONTEXT_ALL)
    sim = (vec.transform(OUT_OF_CONTEXT_ALL) @ vec.transform(texts).T).toarray()
    hits = [(q, texts[sim[i].argmax()], sim[i].max()) for i, q in enumerate(OUT_OF_CONTEXT_ALL)
            if sim[i].max() >= threshold]
    if not hits:
        print("Cek kebocoran: tidak ada pertanyaan uji yang mirip dengan dataset latih.")
        return
    print(f"PERINGATAN KEBOCORAN: {len(hits)} pertanyaan di eval/samples.py mirip dengan data latih,")
    print("hasil eval_out_of_context untuk pertanyaan ini tidak lagi bebas dari hafalan:")
    for q, near, sc in hits:
        print(f"  [{sc:.2f}] uji: {q!r}  ~  data: {near!r}")


def build_models(balanced: bool, min_class_count: int):
    cw = "balanced" if balanced else None
    cv = max(2, min(3, min_class_count))
    return {
        # C=1 (bawaan) cenderung under-confident pada dataset kecil: banyak pertanyaan valid
        # jatuh di bawah ambang 0.5. C=10 memberi probabilitas lebih tajam.
        "Logistic Regression (C=1)": LogisticRegression(C=1, max_iter=2000, class_weight=cw, random_state=SEED),
        "Logistic Regression (C=10)": LogisticRegression(C=10, max_iter=2000, class_weight=cw, random_state=SEED),
        "SVM (LinearSVC terkalibrasi)": CalibratedClassifierCV(LinearSVC(class_weight=cw, random_state=SEED), cv=cv),
        "Naive Bayes": MultinomialNB(),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("csv")
    ap.add_argument("--out", default="models/intent_model.joblib")
    ap.add_argument("--test-size", type=float, default=0.2)
    args = ap.parse_args()

    df = load_dataset(args.csv)
    warn_if_eval_questions_leaked(df)
    counts = Counter(df["label"])
    print("Jumlah per kelas:", dict(counts))
    missing = set(LABELS) - set(counts)
    if missing:
        print(f"PERINGATAN: kelas tanpa data: {sorted(missing)}")
    ratio = max(counts.values()) / min(counts.values())
    balanced = ratio > 1.5
    print(f"Rasio kelas terbesar/terkecil = {ratio:.2f} -> class_weight={'balanced' if balanced else 'tidak dipakai'}")
    if min(counts.values()) < 2:
        sys.exit("Setiap kelas butuh minimal 2 contoh untuk split stratified")

    X_train, X_test, y_train, y_test = train_test_split(
        df["text"], df["label"], test_size=args.test_size, stratify=df["label"], random_state=SEED
    )
    min_train = Counter(y_train).most_common()[-1][1]

    results, fitted = [], {}
    for name, clf in build_models(balanced, min_train).items():
        pipe = Pipeline([
            ("tfidf", TfidfVectorizer(preprocessor=normalize_text, ngram_range=(1, 2), sublinear_tf=True)),
            ("clf", clf),
        ])
        pipe.fit(X_train, y_train)
        pred = pipe.predict(X_test)
        results.append({
            "Model": name,
            "Accuracy": accuracy_score(y_test, pred),
            "F1 macro": f1_score(y_test, pred, average="macro", zero_division=0),
            "F1 weighted": f1_score(y_test, pred, average="weighted", zero_division=0),
            "Log loss": log_loss(y_test, pipe.predict_proba(X_test), labels=pipe.classes_),
        })
        fitted[name] = (pipe, pred)

    table = pd.DataFrame(results)
    # F1 macro dulu; jika seri (3 desimal), pilih log loss terendah (probabilitas lebih terkalibrasi,
    # penting karena layanan memakai ambang confidence).
    table["_f1"] = table["F1 macro"].round(3)
    table = table.sort_values(["_f1", "Log loss"], ascending=[False, True]).drop(columns="_f1")
    print(f"\nData latih: {len(X_train)}, data uji: {len(X_test)}\n")
    print("| Model | Accuracy | F1 macro | F1 weighted | Log loss |\n|---|---|---|---|---|")
    for r in table.to_dict("records"):
        print(f"| {r['Model']} | {r['Accuracy']:.3f} | {r['F1 macro']:.3f} | {r['F1 weighted']:.3f} | {r['Log loss']:.3f} |")

    best = table.iloc[0]["Model"]
    pipe, pred = fitted[best]
    print(f"\nModel terbaik (F1 macro): {best}\n")
    print(classification_report(y_test, pred, zero_division=0))

    # Laporan ambang confidence (kontrak: di bawah ambang dianggap di_luar_topik).
    proba = pipe.predict_proba(X_test)
    conf, top = proba.max(axis=1), pipe.classes_[proba.argmax(axis=1)]
    valid = (y_test != "di_luar_topik").to_numpy()
    print("Ambang confidence pada data uji (model terbaik):")
    print("| Ambang | Pertanyaan valid ditolak | Di luar topik lolos ke Gemini |\n|---|---|---|")
    for th in (0.3, 0.4, 0.5):
        answered = (conf >= th) & (top != "di_luar_topik")
        print(f"| {th} | {(~answered[valid]).mean():.0%} | {answered[~valid].mean():.0%} |")
    print("Catatan: data uji kecil, angka ini kasar. Lolos ke Gemini masih dijaga prompt dan penolakan Gemini.\n")

    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    joblib.dump({"pipeline": pipe, "name": best}, args.out)
    print(f"Disimpan: {args.out}")


if __name__ == "__main__":
    main()
