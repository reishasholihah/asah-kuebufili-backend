"""Uji 12 pertanyaan di luar konteks terhadap Gemini asli, hasilnya berupa tabel Markdown untuk README.

Jalankan dari root repo (butuh GEMINI_API_KEY dan library google-genai):
    python -m eval.eval_out_of_context > hasil_uji_di_luar_konteks.md

Kolom "Ditolak?" ditentukan otomatis dari awal kalimat penolakan. Baca kolom balasan
dan koreksi manual bila perlu sebelum menempelkannya ke README.
"""
import asyncio

from app import config, prompts
from app.intent import load_classifier
from app.llm import GeminiClient
from app.service import handle_chat
from eval.samples import OUT_OF_CONTEXT_ALL, OUT_OF_CONTEXT_HELDOUT, make_request


async def main() -> None:
    classifier = load_classifier(config.INTENT_MODEL_PATH)
    llm = GeminiClient(config.GEMINI_API_KEY, config.GEMINI_MODELS)
    calls = 0

    class CountingLLM:
        async def generate(self, *args, **kwargs):
            nonlocal calls
            calls += 1
            return await llm.generate(*args, **kwargs)

    rows, refused, inconclusive = [], 0, 0
    for q in OUT_OF_CONTEXT_ALL:
        before = calls
        data = await handle_chat(
            make_request(q), classifier, CountingLLM(), config.CHAT_TIMEOUT_SECONDS,
            config.INTENT_CONFIDENCE_THRESHOLD,
        )
        ok = data.reply.startswith(prompts.REFUSAL_PREFIX)
        if data.is_fallback:
            verdict, inconclusive = "TIDAK DINILAI (Gemini gagal)", inconclusive + 1
        else:
            verdict, refused = ("Ya" if ok else "TIDAK"), refused + ok
        route = "fallback" if data.is_fallback else ("gemini" if calls > before else "classifier")
        reply = data.reply.replace("\n", " ").replace("|", "/")
        rows.append(f"| {'baru' if q in OUT_OF_CONTEXT_HELDOUT else 'lama'} | {q} | {data.intent} ({data.confidence}) | {route} | {verdict} | {reply} |")
        await asyncio.sleep(1)  # hindari batas laju kuota gratis

    print(f"Model intent: {classifier.name}. Ditolak otomatis: {refused}/{len(OUT_OF_CONTEXT_ALL)}, tidak dinilai karena Gemini gagal: {inconclusive}\n")
    print("| Set | Pertanyaan | Intent (confidence) | Rute | Ditolak? | Balasan |")
    print("|---|---|---|---|---|---|")
    print("\n".join(rows))


if __name__ == "__main__":
    asyncio.run(main())
