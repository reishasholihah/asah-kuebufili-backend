"""Alur /chat: klasifikasi intent -> rute -> (Gemini) -> penjaga harga -> balasan.
Tidak bergantung pada FastAPI supaya mudah diuji."""
import asyncio
import logging

from app import prompts
from app.guard import prices_are_valid
from app.intent import OUT_OF_TOPIC, KeywordIntentClassifier
from app.llm import LLMError
from app.schemas import ChatData, ChatRequest

logger = logging.getLogger("kuebufili.service")


async def handle_chat(req: ChatRequest, classifier, llm, timeout: float, threshold: float) -> ChatData:
    result = classifier.predict(req.text)
    if result.confidence < threshold:
        backup = KeywordIntentClassifier().predict(req.text)
        if backup.confidence >= 0.6:  # hanya kata kunci kuat
            result = backup
    intent = result.intent
    if result.confidence < threshold:
        intent = OUT_OF_TOPIC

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

    system_prompt = prompts.build_system_prompt(req.store_info, req.products)
    try:
        reply = await asyncio.wait_for(llm.generate(system_prompt, req.text, timeout), timeout=timeout)
    except (LLMError, asyncio.TimeoutError) as e:
        logger.warning("Gemini gagal (%s), pakai balasan cadangan", type(e).__name__)
        return build(prompts.fallback_reply(req.store_info), is_fallback=True)

    if not prices_are_valid(reply, req.products):
        logger.warning("balasan memuat harga di luar daftar produk, pakai balasan cadangan")
        return build(prompts.fallback_reply(req.store_info), is_fallback=True)

    return build(reply)
