"""Pemanggil Gemini dengan rotasi model, batas waktu bersama, dan penanganan error yang spesifik."""
import asyncio
import logging
import time
from collections import deque
from typing import List

logger = logging.getLogger("kuebufili.llm")

# Kode HTTP yang layak dicoba di model lain (kuota, model tidak ada, server sibuk).
_RETRYABLE_CODES = {404, 429}  # ditambah semua kode >= 500 (lihat _is_retryable)


def _is_retryable(code) -> bool:
    return code is None or code in _RETRYABLE_CODES or code >= 500


class LLMError(Exception):
    """Gemini gagal, timeout, atau kuota habis. Layanan memakai balasan cadangan."""


class GeminiClient:
    def __init__(self, api_key: str, models: List[str], temperature: float = 0.3):
        if not api_key:
            raise LLMError("GEMINI_API_KEY belum diisi")
        from google import genai  # impor di sini agar modul lain tetap bisa diuji tanpa library

        self._genai = genai
        self._client = genai.Client(api_key=api_key)
        self._models = deque(models)
        self._temperature = temperature

    async def generate(self, system_prompt: str, user_text: str, timeout: float) -> str:
        from google.genai import types

        deadline = time.monotonic() + timeout
        for _ in range(len(self._models)):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            model = self._models[0]
            # Batas per percobaan: sisihkan waktu agar model berikutnya masih sempat dicoba
            # (model yang menggantung bisa memakan seluruh anggaran waktu).
            attempt_timeout = remaining if len(self._models) == 1 else min(remaining, max(timeout / 2, 1.0))
            try:
                response = await asyncio.wait_for(
                    self._client.aio.models.generate_content(
                        model=model,
                        contents=user_text,
                        config=types.GenerateContentConfig(
                            system_instruction=system_prompt,
                            temperature=self._temperature,
                            max_output_tokens=400,
                        ),
                    ),
                    timeout=attempt_timeout,
                )
                text = (response.text or "").strip()
                if text:
                    return text
                logger.warning("model %s mengembalikan teks kosong", model)
            except asyncio.TimeoutError:
                logger.warning("timeout %.1f detik pada model %s, pindah ke model berikutnya", attempt_timeout, model)
            except Exception as e:  # noqa: BLE001
                code = getattr(e, "code", None)
                if not _is_retryable(code):
                    # 400/401/403 dll: masalah konfigurasi (API key, request). Ganti model tidak membantu.
                    logger.error("error konfigurasi Gemini (code=%s): %s", code, type(e).__name__)
                    raise LLMError(f"Gemini menolak request (code={code})") from e
                logger.warning("model %s gagal (%s code=%s): %s, pindah ke model berikutnya",
                               model, type(e).__name__, code, str(e)[:200])
            self._models.rotate(-1)  # model yang gagal pindah ke belakang antrean
        raise LLMError("semua model gagal atau waktu habis")
