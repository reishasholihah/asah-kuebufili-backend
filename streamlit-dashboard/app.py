import streamlit as st
from utils.ui import PAGE_ICON, apply_brand, sidebar_brand
from utils.data import load_orders, kpi_summary, rupiah, filter_by_dates

st.set_page_config(
    page_title="Kue Bu Fili | Dashboard",
    page_icon=PAGE_ICON,
    layout="wide",
    initial_sidebar_state="expanded",
)
apply_brand()
sidebar_brand()

st.title("Ringkasan Bisnis")
st.caption("Pantau penjualan Kue Bu Fili dari satu tempat.")

orders, source, api_error = load_orders()
if api_error:
    st.warning(f"API belum dapat diakses: {api_error}. Dashboard menggunakan CSV lokal jika tersedia.")
st.caption(f"**Sumber transaksi:** {source}")

if orders.empty:
    st.info("Belum ada data transaksi yang dapat ditampilkan. Periksa API atau file CSV pada folder `data/`.")
    st.stop()

filtered = filter_by_dates(orders)
kpis = kpi_summary(filtered)
r1_c1, r1_c2 = st.columns(2)
r1_c1.metric("Total omzet", rupiah(kpis["revenue"]))
r1_c2.metric("Total transaksi", f'{kpis["transactions"]:,}')

r2_c1, r2_c2 = st.columns(2)
r2_c1.metric("Produk terjual", f'{kpis["quantity"]:,} pcs')
r2_c2.metric("Rata-rata transaksi", rupiah(kpis["average_order"]))

st.markdown("### Performa penjualan")
left, right = st.columns([1.55, 1])
with left:
    daily = filtered.dropna(subset=["order_date"]).groupby("order_date", as_index=False)["revenue"].sum()
    if not daily.empty:
        import plotly.express as px
        fig = px.area(daily, x="order_date", y="revenue", markers=True)
        fig.update_traces(line_color="#B58A12", fillcolor="rgba(246,203,39,.22)")
        fig.update_layout(title="Tren omzet", xaxis_title="", yaxis_title="Omzet (Rp)", margin=dict(l=10,r=10,t=48,b=10))
        st.plotly_chart(fig, use_container_width=True)
    else:
        st.info("Tanggal transaksi belum tersedia.")
with right:
    if {"product_name","quantity"}.issubset(filtered.columns):
        top = filtered.groupby("product_name", as_index=False)["quantity"].sum().sort_values("quantity", ascending=True).tail(7)
        import plotly.express as px
        fig = px.bar(top, x="quantity", y="product_name", orientation="h")
        fig.update_traces(marker_color="#D9AE1D")
        fig.update_layout(title="Produk terlaris", xaxis_title="Kuantitas (pcs)", yaxis_title="", margin=dict(l=10,r=10,t=48,b=10))
        st.plotly_chart(fig, use_container_width=True)

st.markdown("### Aktivitas terbaru")
st.dataframe(filtered.sort_values("order_date", ascending=False, na_position="last").head(12),
             use_container_width=True, hide_index=True)
st.caption("Catatan: satu baris data API merepresentasikan satu item produk dalam pesanan. Jumlah transaksi dihitung berdasarkan kode pesanan unik.")
