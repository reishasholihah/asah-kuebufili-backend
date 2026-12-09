import requests
import streamlit as st

DEFAULT_API_URL = "https://asah-kuebufili-backend.vercel.app/api/analytics/orders"

@st.cache_data(ttl=300, show_spinner=False)
def fetch_orders(api_url: str, api_key: str):
    """Fetch the analytics endpoint. Backend wraps rows in {success, message, data}."""
    response = requests.get(
        api_url,
        headers={"X-API-Key": api_key},
        timeout=30,
    )
    response.raise_for_status()
    payload = response.json()

    if not isinstance(payload, dict):
        raise ValueError("Format respons API tidak sesuai kontrak: respons harus berupa objek JSON.")
    if payload.get("success") is not True:
        err = payload.get("error", {})
        message = err.get("message", "Backend mengembalikan success=false") if isinstance(err, dict) else str(err)
        raise ValueError(message)

    rows = payload.get("data")
    if not isinstance(rows, list):
        raise ValueError("Field 'data' pada respons API bukan berupa daftar transaksi.")
    return rows
