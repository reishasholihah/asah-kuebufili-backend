from types import SimpleNamespace as NS

from dotenv import load_dotenv

load_dotenv()
from app.rag import retrieve


def produk(nama, varian, harga):
    return NS(name=nama, description="", is_available=True, variants=[NS(name=varian, price=harga)])


data = [produk("Bolen", "Coklat - 6 pcs", 18000), produk("Risol", "Mayo - 1 pcs", 3000),
        produk("Roti Boy", "Butter - 1 pcs", 4000), produk("Donat Bomboloni", "Gula Salju - 1 pcs", 4000),
        produk("Lemper", "Original - 1 pcs", 3000)]

for q in ["bolen coklat berapa", "ada yang isi ayam atau mayo?", "bisa dikirim pakai gojek?"]:
    chosen, info = retrieve(q, data, k_products=2)
    print(f"\n>>> {q}\n  produk:", [p.name for p in chosen], "\n  info:", [c.splitlines()[0] for c in info])
