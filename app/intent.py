"""Klasifikasi intent.

Dua implementasi dengan antarmuka sama (`predict(text) -> IntentResult`):
- KeywordIntentClassifier: baseline berbasis aturan. Dipakai sampai model terlatih tersedia
  dan juga menjadi pembanding di README.
- SklearnIntentClassifier: membungkus pipeline hasil train_intent.py. Estimator akhir harus
  punya predict_proba (untuk SVM pakai CalibratedClassifierCV, sudah ditangani train_intent.py).

Lima label harus persis sama dengan dataset DS (kontrak bagian 8).
"""
import os
import re
from dataclasses import dataclass
from typing import Dict, List, Tuple

from app.text import normalize_text

LABELS = ("tanya_produk", "tanya_jam_buka", "cara_pesan", "minta_katalog", "di_luar_topik")
OUT_OF_TOPIC = "di_luar_topik"


@dataclass
class IntentResult:
    intent: str
    confidence: float
    model_used: str


# Kata kunci sudah dalam bentuk ternormalisasi (lihat app/text.py).
# strong = petunjuk kuat. weak = ambigu, hanya cukup untuk lolos ke Gemini (confidence 0.5),
# karena kata seperti "harga" juga muncul di pertanyaan di luar topik ("harga bitcoin").
_KEYWORDS: Dict[str, Tuple[List[str], List[str]]] = {
    "tanya_produk": (
        ["bolen", "roti boy", "roti coklat", "donat", "cake bolu", "bolu", "pisang",
         "keju", "coklat", "tape", "premium", "pcs", "kotak", "varian", "rasa"],
        ["harga", "berapa", "stok", "ready", "tersedia", "produk"],
    ),
    "tanya_jam_buka": (
        ["jam buka", "jam operasional", "operasional", "buka", "tutup", "libur", "jam berapa"],
        ["jam"],
    ),
    "cara_pesan": (
        ["cara pesan", "cara order", "pesan", "memesan", "pemesanan", "order", "bayar",
         "pembayaran", "transfer", "qris", "rekening", "preorder", "po", "ambil", "pickup",
         "pick up", "antar", "kirim", "ongkir", "gosend", "cod"],
        [],  # "cara"/"bagaimana" sengaja tidak dipakai: terlalu umum ("cara membuat website")
    ),
    "minta_katalog": (
        ["katalog", "menu", "daftar harga", "pricelist", "price list", "jual apa",
         "jualan apa", "ada apa aja", "produk apa", "lihat produk", "foto"],
        ["daftar"],
    ),
}


def _has(text: str, kw: str) -> bool:
    # akhiran -nya/-lah/-kah boleh menempel ("katalognya", "bukanya")
    return re.search(rf"\b{re.escape(kw)}(?:nya|lah|kah)?\b", text) is not None


class KeywordIntentClassifier:
    name = "keyword-baseline"

    def predict(self, text: str) -> IntentResult:
        t = normalize_text(text)
        best_intent, best_score, best_strong = OUT_OF_TOPIC, 0, 0
        for intent in LABELS[:-1]:  # urutan LABELS menjadi prioritas jika skor sama
            strong_kw, weak_kw = _KEYWORDS[intent]
            strong = sum(_has(t, k) for k in strong_kw)
            weak = sum(_has(t, k) for k in weak_kw)
            score = strong * 2 + weak
            if score > best_score:
                best_intent, best_score, best_strong = intent, score, strong
        if best_score == 0:
            return IntentResult(OUT_OF_TOPIC, 0.0, self.name)
        confidence = min(0.95, 0.6 + 0.1 * best_strong) if best_strong else 0.5
        return IntentResult(best_intent, confidence, self.name)


class SklearnIntentClassifier:
    def __init__(self, pipeline, model_name: str):
        self.pipeline = pipeline
        self.name = model_name

    def predict(self, text: str) -> IntentResult:
        proba = self.pipeline.predict_proba([text])[0]
        i = int(proba.argmax())
        return IntentResult(str(self.pipeline.classes_[i]), float(proba[i]), self.name)


def load_classifier(path: str):
    """Pakai model terlatih jika file ada, jika tidak pakai baseline keyword."""
    if not os.path.exists(path):
        return KeywordIntentClassifier()
    import joblib

    bundle = joblib.load(path)
    unknown = set(bundle["pipeline"].classes_) - set(LABELS)
    if unknown:
        raise ValueError(f"Label model tidak ada di kontrak: {sorted(unknown)}")
    return SklearnIntentClassifier(bundle["pipeline"], bundle["name"])
