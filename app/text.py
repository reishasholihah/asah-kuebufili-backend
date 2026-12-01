"""Normalisasi teks. Dipakai baseline keyword DAN pipeline training (preprocessor TF-IDF),
sehingga perlakuan teks saat training dan saat serving selalu sama."""
import re

_SLANG = {
    "gak": "tidak", "ga": "tidak", "tdk": "tidak", "nggak": "tidak",
    "brp": "berapa", "hrg": "harga", "bgm": "bagaimana", "gmn": "bagaimana",
    "gimana": "bagaimana", "yg": "yang", "utk": "untuk", "bs": "bisa",
    "pesen": "pesan", "cokelat": "coklat", "chocolate": "coklat",
    "donut": "donat", "tsb": "tersebut", "dmn": "dimana", "kpn": "kapan",
}

_URL = re.compile(r"https?://\S+")
_NON_WORD = re.compile(r"[^a-z0-9\s]")
_REPEAT = re.compile(r"(.)\1{2,}")  # "bangeeet" -> "banget"
_SPACES = re.compile(r"\s+")


def normalize_text(text: str) -> str:
    t = text.lower()
    t = _URL.sub(" ", t)
    t = _NON_WORD.sub(" ", t)
    t = _REPEAT.sub(r"\1", t)
    words = [_normalize_word(w) for w in t.split()]
    return _SPACES.sub(" ", " ".join(words)).strip()


def _normalize_word(w: str) -> str:
    if w in _SLANG:
        return _SLANG[w]
    if w.endswith("nya") and w[:-3] in _SLANG:  # "pesennya" -> "pesannya"
        return _SLANG[w[:-3]] + "nya"
    return w
