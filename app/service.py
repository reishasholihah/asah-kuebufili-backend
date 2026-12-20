"""Alur /chat: klasifikasi intent -> rute -> (Gemini) -> penjaga harga -> balasan.
Tidak bergantung pada FastAPI supaya mudah diuji."""
import asyncio
import logging
import re

from app import prompts, rag
from app.guard import prices_are_valid
from app.intent import OUT_OF_TOPIC, KeywordIntentClassifier
from app.llm import LLMError
from app.schemas import ChatData, ChatRequest

logger = logging.getLogger("kuebufili.service")

_SAPAAN = re.compile(
    r"^\s*(?:(?:halo+|hallo+|hai+|hi+|hello|assalamualaikum|permisi|selamat\s+(?:pagi|siang|sore|malam)|kak|kakak|min|admin)\b[\s,.!]*)+",
    re.IGNORECASE,
)


async def handle_chat(req: ChatRequest, classifier, llm, timeout: float, threshold: float) -> ChatData:
    teks = _SAPAAN.sub("", req.text).strip()
    if not teks:  # hanya sapaan
        return ChatData(
            intent="minta_katalog",
            confidence=1.0,
            model_used="rule-sapaan",
            reply=prompts.catalog_reply(req.store_info),
            is_fallback=False,
        )

    result = classifier.predict(teks)
    if result.confidence < threshold:
        backup = KeywordIntentClassifier().predict(teks)
        if backup.confidence >= 0.6:  # hanya kata kunci kuat
            result = backup
    intent = result.intent
    if result.confidence < threshold:
        intent = OUT_OF_TOPIC  # kontrak: confidence < ambang dianggap di luar topik

    def build(reply: str, is_fallback: bool = False) -> ChatData:
        return ChatData(
            intent=intent,
            confidence=round(result.confidence, 2),
            model_used=result.model_used,
            reply=reply,
            is_fallback=is_fallback,
        )

    # Rute deterministik: tidak memakai kuota Gemini.
    if intent == OUT_OF_TOPIC:
        return build(prompts.out_of_topic_reply(req.store_info))
    if intent == "minta_katalog":
        return build(prompts.catalog_reply(req.store_info))

    # RAG dan Gemini berbagi satu jatah waktu, supaya total tidak melewati batas webhook.
    loop = asyncio.get_running_loop()
    start = loop.time()
    products, extra = req.products, ""
    try:
        products, extra = await asyncio.wait_for(
            asyncio.to_thread(rag.augment, teks, req.products), timeout=min(1.5, timeout / 2)
        )
    except asyncio.TimeoutError:
        logger.warning("RAG terlalu lama, pakai semua produk")
    system_prompt = prompts.build_system_prompt(req.store_info, products) + extra
    left = max(timeout - (loop.time() - start), 0.1)
    try:
        reply = await asyncio.wait_for(llm.generate(system_prompt, teks, left), timeout=left)
    except (LLMError, asyncio.TimeoutError) as e:
        logger.warning("Gemini gagal (%s), pakai balasan cadangan", type(e).__name__)
        return build(prompts.fallback_reply(req.store_info), is_fallback=True)

    if not prices_are_valid(reply, req.products):
        logger.warning("balasan memuat harga di luar daftar produk, pakai balasan cadangan")
        return build(prompts.fallback_reply(req.store_info), is_fallback=True)

    return build(reply)
