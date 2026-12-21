from pathlib import Path
from datetime import date
import pandas as pd
import streamlit as st
from utils.api import fetch_orders, DEFAULT_API_URL

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"

REQUIRED_COLUMNS = [
    "order_code", "order_date", "order_hour", "product_name", "flavor",
    "pcs_per_box", "box_count", "quantity", "revenue", "status"
]

def rupiah(value):
    try:
        return "Rp " + f"{float(value):,.0f}".replace(",", ".")
    except (TypeError, ValueError):
        return "Rp 0"

def normalize_orders(df):
    if df is None or df.empty:
        return pd.DataFrame(columns=REQUIRED_COLUMNS)
    df = df.copy()
    for col in REQUIRED_COLUMNS:
        if col not in df.columns:
            df[col] = pd.NA
    df["order_date"] = pd.to_datetime(df["order_date"], errors="coerce").dt.date
    for col in ["order_hour", "pcs_per_box", "box_count", "quantity", "revenue"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    for col in ["order_code", "product_name", "flavor", "status"]:
        df[col] = df[col].astype("string").str.strip()
    return df[REQUIRED_COLUMNS]

@st.cache_data(ttl=300, show_spinner=False)
def load_local_csv():
    path = DATA_DIR / "dataset_bersih_api_kue_bu_fili.csv"
    if not path.exists():
        return pd.DataFrame(columns=REQUIRED_COLUMNS)
    return normalize_orders(pd.read_csv(path))

def load_orders():
    api_url, api_key = DEFAULT_API_URL, ""
    try:
        api_url = st.secrets.get("BACKEND_URL", DEFAULT_API_URL)
        api_key = st.secrets.get("API_KEY", "")
    except Exception:
        pass

    api_error = None
    if api_key:
        try:
            rows = fetch_orders(api_url, api_key)
            return normalize_orders(pd.DataFrame(rows)), "Backend API (live)", None
        except Exception as exc:
            api_error = str(exc)
    else:
        api_error = "API Key belum dikonfigurasi di Streamlit Secrets."

    local = load_local_csv()
    if not local.empty:
        return local, "CSV lokal (fallback)", api_error
    return local, "Belum tersedia", api_error

def filter_by_dates(df, key="global_date_filter"):
    if df.empty or df["order_date"].dropna().empty:
        return df
    valid_dates = df["order_date"].dropna()
    min_date, max_date = min(valid_dates), max(valid_dates)
    selection = st.date_input(
        "Filter periode",
        value=(min_date, max_date),
        min_value=min_date,
        max_value=max_date,
        key=key,
    )
    if isinstance(selection, tuple) and len(selection) == 2:
        start, end = selection
        return df[df["order_date"].between(start, end)]
    return df

def kpi_summary(df):
    revenue = float(df["revenue"].fillna(0).sum())
    quantity = int(df["quantity"].fillna(0).sum())
    transactions = int(df["order_code"].dropna().nunique())
    average = revenue / transactions if transactions else 0
    return {"revenue": revenue, "quantity": quantity, "transactions": transactions, "average_order": average}


def summarize_sales_insights(df):
    """Compute top product, top variant, peak revenue day, and peak hour safely."""
    summary = {
        "top_product": None,
        "top_flavor": None,
        "peak_day": None,
        "peak_hour": None,
    }
    if df is None or df.empty:
        return summary

    total_qty = float(df["quantity"].fillna(0).sum())
    products = df.dropna(subset=["product_name"]).groupby("product_name", as_index=False)["quantity"].sum()
    if not products.empty and total_qty > 0:
        row = products.sort_values("quantity", ascending=False).iloc[0]
        qty = float(row["quantity"])
        summary["top_product"] = (str(row["product_name"]), qty, qty / total_qty * 100)

    flavors = df.dropna(subset=["flavor"]).groupby("flavor", as_index=False)["quantity"].sum()
    flavor_total = float(flavors["quantity"].sum()) if not flavors.empty else 0.0
    if not flavors.empty and flavor_total > 0:
        row = flavors.sort_values("quantity", ascending=False).iloc[0]
        qty = float(row["quantity"])
        summary["top_flavor"] = (str(row["flavor"]), qty, qty / flavor_total * 100)

    daily = df.dropna(subset=["order_date"]).groupby("order_date", as_index=False)["revenue"].sum()
    if not daily.empty:
        row = daily.sort_values("revenue", ascending=False).iloc[0]
        summary["peak_day"] = (row["order_date"], float(row["revenue"]))

    hourly = df.dropna(subset=["order_hour"]).groupby("order_hour", as_index=False)["order_code"].nunique()
    if not hourly.empty:
        row = hourly.sort_values("order_code", ascending=False).iloc[0]
        summary["peak_hour"] = (int(row["order_hour"]), int(row["order_code"]))

    return summary

def read_csv(name):
    path = DATA_DIR / name
    if not path.exists():
        return pd.DataFrame()
    return pd.read_csv(path)

def pisang_bolen_history(api_orders=None):
    """CSV training history + API dates; API rows replace CSV rows on overlapping dates."""
    path = DATA_DIR / "penjualan_harian_pisang_bolen.csv"
    csv_df = pd.read_csv(path) if path.exists() else pd.DataFrame(columns=["date","quantity"])
    if not csv_df.empty:
        csv_df["date"] = pd.to_datetime(csv_df["date"], errors="coerce").dt.date
        csv_df["quantity"] = pd.to_numeric(csv_df["quantity"], errors="coerce")
        csv_df = csv_df.dropna(subset=["date","quantity"])[["date","quantity"]]

    api_daily = pd.DataFrame(columns=["date","quantity"])
    if api_orders is not None and not api_orders.empty:
        names = api_orders["product_name"].fillna("").str.lower().str.strip()
        mask = names.isin(["pisang bolen", "bolen pisang", "pisbol", "bolen"])
        bolen = api_orders.loc[mask].copy()
        bolen = bolen.dropna(subset=["order_date"])
        if not bolen.empty:
            api_daily = bolen.groupby("order_date", as_index=False)["quantity"].sum()
            api_daily.columns = ["date","quantity"]
            api_daily["date"] = pd.to_datetime(api_daily["date"], errors="coerce").dt.date

    combined = pd.concat([csv_df.assign(_source=0), api_daily.assign(_source=1)], ignore_index=True)
    if combined.empty:
        return pd.DataFrame(columns=["date","quantity"])
    combined = combined.sort_values(["date","_source"]).drop_duplicates("date", keep="last")
    return combined[["date","quantity"]].sort_values("date").reset_index(drop=True)
