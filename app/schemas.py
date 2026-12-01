"""Skema request/response POST /chat (kontrak bagian 8). Tanpa data pelanggan."""
from typing import List, Optional

from pydantic import BaseModel, Field, field_validator


class Variant(BaseModel):
    name: str
    flavor: str
    pcs_per_box: int = Field(ge=1)
    price: int = Field(gt=0)


class Product(BaseModel):
    name: str
    description: Optional[str] = ""
    is_available: bool = True
    variants: List[Variant] = Field(default_factory=list)


class StoreInfo(BaseModel):
    is_open: bool
    closed_message: Optional[str] = None
    pickup_note: Optional[str] = None
    seller_whatsapp: str
    catalog_url: str


class ChatRequest(BaseModel):
    text: str = Field(max_length=1000)
    store_info: StoreInfo
    products: List[Product] = Field(max_length=50)

    @field_validator("text")
    @classmethod
    def text_not_blank(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("text tidak boleh kosong")
        return v


class ChatData(BaseModel):
    intent: str
    confidence: float
    model_used: str
    reply: str
    is_fallback: bool
