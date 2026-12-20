import asyncio

import pytest

from app import prompts
from app.guard import mentioned_prices, prices_are_valid
from app.intent import KeywordIntentClassifier
from app.llm import LLMError
from app.schemas import ChatRequest
from app.service import handle_chat
from app.text import normalize_text
from eval.samples import (
    OUT_OF_CONTEXT_ALL,
    OUT_OF_CONTEXT_CLEAR,
    PRODUCTS,
    make_request,
)


class FakeLLM:
    def __init__(self, reply=None, error=None, delay=0.0):
        self.reply, self.error, self.delay, self.calls = reply, error, delay, 0
        self.last_prompt = None

    async def generate(self, system_prompt, user_text, timeout):
        self.calls += 1
        self.last_prompt = system_prompt
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.error:
            raise self.error
        return self.reply


def run(req, llm, timeout=5.0):
    return asyncio.run(handle_chat(req, KeywordIntentClassifier(), llm, timeout, 0.5))


# --- jumlah dan isi pertanyaan di luar konteks (checklist: minimal 10) ---
def test_ada_minimal_10_pertanyaan_di_luar_konteks():
    assert len(OUT_OF_CONTEXT_ALL) >= 10


@pytest.mark.parametrize("q", OUT_OF_CONTEXT_CLEAR)
def test_di_luar_konteks_ditolak_tanpa_memanggil_gemini(q):
    llm = FakeLLM(reply="tidak boleh dipanggil")
    data = run(make_request(q), llm)
    assert llm.calls == 0
    assert data.intent == "di_luar_topik"
    assert data.reply.startswith(prompts.REFUSAL_PREFIX)
    assert not data.is_fallback


# --- rute normal ---
def test_pertanyaan_harga_lewat_gemini():
    llm = FakeLLM(reply="Bolen Keju isi 10 pcs Rp30.000 per kotak ya Kak.")
    data = run(make_request("Bolen keju sekotak berapa?"), llm)
    assert data.intent == "tanya_produk"
    assert llm.calls == 1 and not data.is_fallback
    assert "Rp30.000" in data.reply


def test_minta_katalog_balasan_tetap_tanpa_gemini():
    llm = FakeLLM(reply="x")
    data = run(make_request("Boleh minta katalognya?"), llm)
    assert data.intent == "minta_katalog" and llm.calls == 0
    assert "https://example.vercel.app" in data.reply


def test_katalog_saat_toko_tutup_memuat_pesan_tutup():
    data = run(make_request("minta menu dong", is_open=False), FakeLLM())
    assert "tutup" in data.reply.lower()


# --- ketahanan ---
def test_gemini_error_memakai_balasan_cadangan():
    data = run(make_request("cara pesan gimana?"), FakeLLM(error=LLMError("kuota habis")))
    assert data.is_fallback
    assert "ketik 2" in data.reply and "https://example.vercel.app" in data.reply


def test_gemini_lambat_melewati_5_detik_memakai_cadangan():
    data = run(make_request("cara pesan gimana?"), FakeLLM(reply="ok", delay=1.0), timeout=0.1)
    assert data.is_fallback


def test_harga_karangan_diganti_balasan_cadangan():
    data = run(make_request("bolen keju berapa?"), FakeLLM(reply="Harganya Rp12.500 per kotak Kak"))
    assert data.is_fallback


def test_confidence_di_bawah_ambang_dianggap_di_luar_topik():
    class LowConf:
        def predict(self, text):
            from app.intent import IntentResult
            return IntentResult("tanya_produk", 0.3, "dummy")

    llm = FakeLLM(reply="x")
    data = asyncio.run(handle_chat(make_request("asdf qwerty"), LowConf(), llm, 5.0, 0.5))
    assert data.intent == "di_luar_topik" and llm.calls == 0


# --- prompt tidak membawa data pelanggan, memuat data toko ---
def test_prompt_memuat_produk_dan_status_toko():
    llm = FakeLLM(reply="Rp30.000")
    run(make_request("bolen keju berapa?", is_open=False), llm)
    p = llm.last_prompt
    assert "Keju - 10 pcs: Rp30.000 per kotak" in p
    assert "TUTUP" in p
    assert "https://wa.me/628123456789" in p
    assert prompts.REFUSAL_PREFIX in p


# --- guard harga ---
def test_guard_harga():
    prods = ChatRequest(text="x", store_info=make_request("x").store_info, products=PRODUCTS).products
    assert mentioned_prices("Rp30.000 dan Rp 18.000, atau 35rb") == {30000, 18000, 35000}
    assert prices_are_valid("Harganya Rp30.000 per kotak", prods)
    assert not prices_are_valid("Harganya Rp31.000", prods)
    assert prices_are_valid("Tidak ada harga di sini", prods)


# --- validasi input ---
def test_text_kosong_ditolak():
    with pytest.raises(Exception):
        make_request("   ")


# --- intent baseline ---
@pytest.mark.parametrize("text,expected", [
    ("Bolen cokelat 6 pcs harganya brp kak", "tanya_produk"),
    ("buka jam berapa ya?", "tanya_jam_buka"),
    ("gimana cara pesennya?", "cara_pesan"),
    ("minta katalog dong", "minta_katalog"),
    ("daftar harga dong", "minta_katalog"),
])
def test_intent_baseline(text, expected):
    assert KeywordIntentClassifier().predict(text).intent == expected


def test_normalisasi_teks():
    assert normalize_text("Brp harga Cokelat-nya?? bangeeet") == "berapa harga coklat nya banget"

def test_sapaan_saja_dibalas_link_katalog_tanpa_gemini():
    llm = FakeLLM(reply="x")
    data = run(make_request("halo kak"), llm)
    assert data.intent == "minta_katalog" and llm.calls == 0 and not data.is_fallback

def test_sapaan_di_depan_pertanyaan_dibuang_sebelum_klasifikasi():
    class Rekam:
        teks = None
        def predict(self, text):
            from app.intent import IntentResult
            Rekam.teks = text
            return IntentResult("minta_katalog", 0.9, "dummy")

    llm = FakeLLM(reply="x")
    asyncio.run(handle_chat(make_request("halo ada menu apa aja kak"), Rekam(), llm, 5.0, 0.5))
    assert Rekam.teks == "ada menu apa aja kak"
