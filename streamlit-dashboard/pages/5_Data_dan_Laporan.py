from io import BytesIO
import streamlit as st
import pandas as pd
from utils.ui import PAGE_ICON, apply_brand, insight_box, sidebar_brand
from utils.data import load_orders, filter_by_dates

st.set_page_config(page_title="Data & Laporan | Kue Bu Fili", page_icon=PAGE_ICON, layout="wide")
apply_brand(); sidebar_brand()
st.title("Data & Laporan")
st.caption("Telusuri transaksi dan unduh data sesuai periode.")

df, source, error = load_orders()
if error: st.warning(f"{error} · Sumber aktif: {source}.")
if df.empty:
    st.info("Belum ada data transaksi."); st.stop()

df = filter_by_dates(df, key="report_date_filter")
insight_box("Ringkasan Data Siap Unduh", [
    ("Cakupan periode terpilih", f"Terdapat {df['order_code'].dropna().nunique():,} transaksi unik ({len(df):,} baris item produk) dengan total {df['quantity'].fillna(0).sum():,.0f} pcs."),
    ("Catatan struktur baris", "Setiap baris merepresentasikan 1 item varian dalam pesanan; tombol CSV dan Excel di bawah otomatis mengikuti filter tanggal yang aktif."),
])
st.caption(f"Sumber data: **{source}** · {len(df):,} baris item pesanan")
st.dataframe(df, use_container_width=True, hide_index=True)

csv_bytes = df.to_csv(index=False).encode("utf-8-sig")
st.download_button("Unduh CSV", data=csv_bytes, file_name="laporan_penjualan_kue_bu_fili.csv", mime="text/csv")

buffer = BytesIO()
with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
    df.to_excel(writer, sheet_name="Transaksi", index=False)
st.download_button("Unduh Excel", data=buffer.getvalue(), file_name="laporan_penjualan_kue_bu_fili.xlsx", mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
