"""Penjaga keluaran: harga yang disebut bot harus ada di daftar produk (kontrak: tidak boleh mengarang harga)."""
import re
from typing import List, Set

from app.schemas import Product

_RP = re.compile(r"rp\.?\s?(\d[\d.,]*)", re.IGNORECASE)
_RIBU = re.compile(r"(\d+)\s?(?:rb|ribu)\b", re.IGNORECASE)


def allowed_prices(products: List[Product]) -> Set[int]:
    return {v.price for p in products for v in p.variants}


def mentioned_prices(reply: str) -> Set[int]:
    found: Set[int] = set()
    for m in _RP.finditer(reply):
        digits = re.sub(r"[.,]", "", m.group(1))
        if digits:
            found.add(int(digits))
    for m in _RIBU.finditer(reply):
        found.add(int(m.group(1)) * 1000)
    return found


def prices_are_valid(reply: str, products: List[Product]) -> bool:
    return mentioned_prices(reply) <= allowed_prices(products)
