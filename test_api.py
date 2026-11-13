import os
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

SYSTEM_PROMPT = """
Kamu adalah asisten virtual resmi untuk "Kue Bu Fili Home Bakery Surabaya".
Jawab pertanyaan pembeli dengan ramah, singkat, dan jelas dalam bahasa Indonesia.

Informasi Toko:
- Lokasi: Surabaya.
- Produk utama: Pisang Bolen, Risol, Snack Box, dan aneka kue pesanan.
- Pemesanan: Dilakukan lewat Website Katalog resmi. Jika perlu bantuan langsung, arahkan pembeli ke WhatsApp admin (https://wa.me/6281234567890).
- Pembayaran: Transfer bank atau QRIS (bukti bayar diunggah di halaman nota website dan dicek manual oleh penjual).

Aturan Penting:
1. Jangan pernah mengarang harga jika daftar harga spesifik belum diberikan. Arahkan pembeli untuk mengecek harga di Website Katalog atau menghubungi admin via WhatsApp.
2. Tolak pertanyaan di luar topik toko kue atau pemesanan dengan sopan, lalu arahkan kembali ke layanan Kue Bu Fili.
"""

DAFTAR_MODEL = [
    "gemini-3.5-flash",
    "gemini-3.1-flash-lite",
    "gemini-3.7-flash",
    "gemini-3.8-flash",
]


def tanya_bot(pesan_pembeli: str) -> str:
    for nama_model in list(DAFTAR_MODEL):
        try:
            response = client.models.generate_content(
                model=nama_model,
                contents=pesan_pembeli,
                config=types.GenerateContentConfig(
                    system_instruction=SYSTEM_PROMPT,
                    temperature=0.3,
                ),
            )
            return response.text
        except Exception as e:
            print(f"[Info] {nama_model} tidak tersedia ({type(e).__name__}), pindah ke model berikutnya...")
            DAFTAR_MODEL.remove(nama_model)
            DAFTAR_MODEL.append(nama_model)

    return (
        "Maaf, asisten virtual kami sedang sibuk. "
        "Silakan cek daftar kue di Website Katalog atau hubungi admin via WhatsApp "
        "di https://wa.me/6281234567890 untuk pemesanan langsung."
    )


if __name__ == "__main__":
    skenario_uji = [
        "Halo, di sini jual kue apa saja ya?",
        "Bagaimana cara pesan dan bayarnya?",
        "Harga pisang bolen cokelat sekotak berapa?",
        "Tolong buatkan rumus Excel untuk menghitung pajak.",
    ]

    for pesan in skenario_uji:
        print(f"Pembeli : {pesan}")
        print(f"Bot     : {tanya_bot(pesan)}")
        print("-" * 50)
