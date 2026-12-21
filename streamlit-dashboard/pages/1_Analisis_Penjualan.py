import streamlit as st
import pandas as pd
import plotly.express as px
from utils.ui import PAGE_ICON, apply_brand, insight_box, render_chart, sidebar_brand
from utils.data import load_orders, filter_by_dates, rupiah, summarize_sales_insights

st.set_page_config(page_title="Analisis Penjualan | Kue Bu Fili", page_icon=PAGE_ICON, layout="wide")
apply_brand(); sidebar_brand()
st.title("Analisis Penjualan")
st.caption("Tren omzet, produk, varian, dan waktu transaksi.")

df, source, error = load_orders()
if error: st.warning(f"{error} · Menggunakan {source}.")
if df.empty: st.info("Belum ada transaksi."); st.stop()
df = filter_by_dates(df, key="sales_date_filter")

a,b = st.columns(2)
a.metric("Omzet periode", rupiah(df["revenue"].fillna(0).sum()))
b.metric("Kuantitas periode", f'{df["quantity"].fillna(0).sum():,.0f} pcs')

insights = summarize_sales_insights(df)
analysis_points = []
if insights["top_product"]:
    prod_name, prod_qty, prod_pct = insights["top_product"]
    analysis_points.append(("Produk paling dominan", f"{prod_name} terjual {prod_qty:,.0f} pcs ({prod_pct:.1f}% dari total penjualan)."))
if insights["top_flavor"]:
    flav_name, flav_qty, flav_pct = insights["top_flavor"]
    analysis_points.append(("Varian favorit", f"{flav_name} mendominasi dengan {flav_qty:,.0f} pcs ({flav_pct:.1f}% dari pesanan bervarian)."))
if insights["peak_day"]:
    peak_date, peak_rev = insights["peak_day"]
    analysis_points.append(("Puncak omzet harian", f"Tertinggi terjadi pada {peak_date} sebesar {rupiah(peak_rev)}."))
if insights["peak_hour"]:
    peak_hr, peak_tx = insights["peak_hour"]
    analysis_points.append(("Jam paling ramai", f"Pukul {peak_hr:02d}:00 mencatat {peak_tx:,} transaksi — ideal sebagai patokan kesiapan stok dan tim."))
insight_box("Kesimpulan Analisis Penjualan", analysis_points)

left,right = st.columns(2)
with left:
    daily = df.dropna(subset=["order_date"]).groupby("order_date", as_index=False)["revenue"].sum()
    if not daily.empty:
        fig = px.line(daily, x="order_date", y="revenue", markers=True, title="Omzet harian")
        fig.update_traces(line_color="#B58A12")
        render_chart(fig)
with right:
    if df["product_name"].notna().any():
        product = df.groupby("product_name", as_index=False)["quantity"].sum().sort_values("quantity", ascending=False)
        fig = px.bar(product, x="quantity", y="product_name", orientation="h", title="Kuantitas per produk")
        fig.update_traces(marker_color="#D9AE1D")
        render_chart(fig)

left,right = st.columns(2)
with left:
    flavors = df.dropna(subset=["flavor"]).groupby("flavor", as_index=False)["quantity"].sum()
    if not flavors.empty:
        total_qty = flavors["quantity"].sum()
        flavors = flavors.sort_values("quantity", ascending=False)
        if len(flavors) > 10:
            top_flavors = flavors.head(10).sort_values("quantity", ascending=True)
            others_qty = flavors.iloc[10:]["quantity"].sum()
            if others_qty > 0:
                others_df = pd.DataFrame([{"flavor": "Lainnya", "quantity": others_qty}])
                flavors_plot = pd.concat([others_df, top_flavors], ignore_index=True)
            else:
                flavors_plot = top_flavors
        else:
            flavors_plot = flavors.sort_values("quantity", ascending=True)

        flavors_plot["pct"] = (flavors_plot["quantity"] / total_qty * 100) if total_qty > 0 else 0.0
        flavors_plot["label"] = flavors_plot["pct"].map(lambda v: f"{v:.1f}%")
        fig = px.bar(
            flavors_plot,
            x="quantity",
            y="flavor",
            orientation="h",
            text="label",
            title="Kontribusi varian (Top 10)" if len(flavors) > 10 else "Kontribusi varian",
            labels={"quantity": "Kuantitas (pcs)", "flavor": ""},
        )
        fig.update_traces(
            marker_color="#D9AE1D",
            textposition="outside",
            cliponaxis=False,
            hovertemplate="<b>%{y}</b><br>Kuantitas: %{x:,} pcs<br>Kontribusi: %{text}<extra></extra>",
        )
        max_qty = flavors_plot["quantity"].max()
        if max_qty > 0:
            fig.update_xaxes(range=[0, max_qty * 1.18])
        fig.update_layout(margin=dict(l=10, r=48, t=48, b=10), yaxis_title="")
        render_chart(fig)
with right:
    hourly = df.dropna(subset=["order_hour"]).groupby("order_hour", as_index=False)["order_code"].nunique()
    if not hourly.empty:
        hourly["order_hour"] = hourly["order_hour"].astype(int).astype(str).str.zfill(2) + ":00"
        render_chart(px.bar(hourly, x="order_hour", y="order_code", title="Transaksi berdasarkan jam", labels={"order_hour":"Jam","order_code":"Transaksi"}))
    else:
        st.info("Data jam transaksi belum tersedia. Sebagian data historis memang tidak memiliki order_hour.")

st.subheader("Rincian transaksi")
st.dataframe(df.sort_values("order_date", ascending=False, na_position="last"), use_container_width=True, hide_index=True)
