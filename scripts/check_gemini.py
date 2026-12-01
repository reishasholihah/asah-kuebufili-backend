"""Diagnosa koneksi Gemini: cek API key, daftar model yang tersedia, dan uji tiap model di GEMINI_MODELS.
Jalankan dari root repo:  python -m scripts.check_gemini
Tempel seluruh keluarannya jika perlu minta bantuan."""
import time

from google import genai
from google.genai import types

from app import config


def main() -> None:
    client = genai.Client(api_key=config.GEMINI_API_KEY)
    print("Model yang diminta:", config.GEMINI_MODELS)
    try:
        names = [m.name.replace("models/", "") for m in client.models.list()
                 if "generateContent" in (getattr(m, "supported_actions", None) or ["generateContent"])]
        print(f"\nModel generateContent yang tersedia untuk key ini ({len(names)}):")
        print("\n".join(f"  {n}" for n in sorted(n for n in names if "gemini" in n)))
        missing = [m for m in config.GEMINI_MODELS if m not in names]
        print("\nTidak ada di daftar:", missing or "(semua ada)")
    except Exception as e:  # noqa: BLE001
        print("Gagal mengambil daftar model:", type(e).__name__, getattr(e, "code", None), str(e)[:300])

    print("\nUji tiap model (batas 20 detik):")
    for model in config.GEMINI_MODELS:
        t = time.monotonic()
        try:
            r = client.models.generate_content(
                model=model, contents="Balas dengan satu kata: halo",
                config=types.GenerateContentConfig(max_output_tokens=20, http_options=types.HttpOptions(timeout=20000)),
            )
            print(f"  OK   {model}: {time.monotonic()-t:.1f}s -> {(r.text or '').strip()[:40]!r}")
        except Exception as e:  # noqa: BLE001
            print(f"  GAGAL {model}: {time.monotonic()-t:.1f}s {type(e).__name__} code={getattr(e,'code',None)} {str(e)[:200]}")


if __name__ == "__main__":
    main()
