"""FastAPI layanan AI Kue Bu Fili. Jalankan: uvicorn app.main:app --reload"""
import logging
import secrets
from typing import Optional

from fastapi import Depends, FastAPI, Header, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app import config
from app.intent import load_classifier
from app.llm import GeminiClient, LLMError
from app.schemas import ChatRequest
from app.service import handle_chat

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("kuebufili.api")

app = FastAPI(title="Kue Bu Fili AI Service", version="1.0")

_classifier = None
_llm = None
_llm_error: Optional[str] = None


def get_classifier():
    global _classifier
    if _classifier is None:
        _classifier = load_classifier(config.INTENT_MODEL_PATH)
        logger.info("intent classifier: %s", _classifier.name)
    return _classifier


def get_llm():
    """Dibuat saat dibutuhkan. Jika API key kosong, kembalikan klien yang selalu gagal
    sehingga /chat tetap menjawab dengan balasan cadangan."""
    global _llm, _llm_error
    if _llm is None and _llm_error is None:
        try:
            _llm = GeminiClient(config.GEMINI_API_KEY, config.GEMINI_MODELS)
        except (LLMError, ImportError) as e:
            _llm_error = str(e)
            logger.error("Gemini tidak aktif: %s", _llm_error)
    return _llm


class _UnavailableLLM:
    async def generate(self, *args, **kwargs):
        raise LLMError("Gemini tidak aktif")


def error_response(status: int, code: str, message: str, details=None) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"success": False, "error": {"code": code, "message": message, "details": details or []}},
    )


async def require_api_key(x_api_key: Optional[str] = Header(default=None)):
    expected = config.INTERNAL_API_KEY
    if not expected or not x_api_key or not secrets.compare_digest(x_api_key, expected):
        raise PermissionError


@app.exception_handler(PermissionError)
async def _unauthorized(request: Request, exc: PermissionError):
    return error_response(401, "UNAUTHORIZED", "API key salah atau tidak ada")


@app.exception_handler(RequestValidationError)
async def _validation(request: Request, exc: RequestValidationError):
    details = [
        {"field": ".".join(str(p) for p in e["loc"] if p != "body"), "message": e["msg"]}
        for e in exc.errors()
    ]
    return error_response(400, "VALIDATION_ERROR", "Input tidak valid", details)


@app.exception_handler(Exception)
async def _unexpected(request: Request, exc: Exception):
    logger.exception("error tak terduga")
    return error_response(500, "INTERNAL_SERVER_ERROR", "Terjadi kesalahan pada server")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/chat", dependencies=[Depends(require_api_key)])
async def chat(req: ChatRequest):
    data = await handle_chat(
        req,
        classifier=get_classifier(),
        llm=get_llm() or _UnavailableLLM(),
        timeout=config.CHAT_TIMEOUT_SECONDS,
        threshold=config.INTENT_CONFIDENCE_THRESHOLD,
    )
    return {"success": True, "message": "Balasan berhasil dibuat", "data": data.model_dump()}
