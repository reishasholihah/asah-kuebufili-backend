"""Konfigurasi dari environment variable (lihat .env.example)."""
import os

from dotenv import load_dotenv

load_dotenv()

INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")

# Urutan model dicoba dari kiri ke kanan. Ubah lewat env tanpa mengedit kode.
GEMINI_MODELS = [
    m.strip()
    for m in os.getenv(
        "GEMINI_MODELS",
        "gemini-3.5-flash-lite,gemini-3.8-flash,gemini-3.7-flash,gemini-3.5-flash",
    ).split(",")
    if m.strip()
]

# Kontrak bagian 8: batas waktu total FastAPI (intent + Gemini) = 5 detik.
CHAT_TIMEOUT_SECONDS = float(os.getenv("CHAT_TIMEOUT_SECONDS", "5"))

# Kontrak bagian 8: confidence di bawah 0.5 dianggap di_luar_topik.
INTENT_CONFIDENCE_THRESHOLD = float(os.getenv("INTENT_CONFIDENCE_THRESHOLD", "0.5"))

# Hasil train_intent.py. Jika file ada, dipakai; jika tidak, baseline keyword.
INTENT_MODEL_PATH = os.getenv("INTENT_MODEL_PATH", "models/intent_model.joblib")
