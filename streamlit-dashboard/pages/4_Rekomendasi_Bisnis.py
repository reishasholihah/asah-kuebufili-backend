import streamlit as st
import pandas as pd
import plotly.express as px
from utils.ui import PAGE_ICON, apply_brand, insight_box, render_chart, sidebar_brand
from utils.data import DATA_DIR, rupiah

st.set_page_config(page_title="Rekomendasi Bisnis | Kue Bu Fili", page_icon=PAGE_ICON, layout="wide")
apply_brand(); sidebar_brand()
st.title("Rekomendasi Bisnis")
st.caption("Ringkasan rekomendasi dari hasil analisis dan segmentasi yang disediakan tim Data Science.")

path = DATA_DIR / "Hasil_Rekomendasi_Bisnis_Kue_Bu_Fili.xlsx"
if not path.exists():
    st.info("File rekomendasi bisnis belum tersedia."); st.stop()
df = pd.read_excel(path, sheet_name="Rekomendasi Bisnis")
if df.empty:
    st.info("Belum ada rekomendasi."); st.stop()

selected = "Semua"
if "Kategori" in df:
    categories = ["Semua"] + sorted(df["Kategori"].dropna().astype(str).unique().tolist())
    selected = st.selectbox("Kategori penjualan", categories)
    if selected != "Semua":
        df = df[df["Kategori"] == selected]

a,b,c = st.columns(3)
a.metric("Varian dalam hasil analisis", f'{df["Variant"].nunique():,}' if "Variant" in df else "-")
b.metric("Total pcs pada tabel", f'{df["total_pcs"].sum():,.0f}' if "total_pcs" in df else "-")
c.metric("Total omzet pada tabel", rupiah(df["total_omzet"].sum()) if "total_omzet" in df else "-")

top_recs = df.sort_values("total_pcs", ascending=False).head(3) if "total_pcs" in df else df.head(3)
rec_points = [
    ("Fokus prioritas", f"Menampilkan {len(df):,} varian" + (f" pada kategori {selected}" if selected != "Semua" else " dari seluruh kategori") + ". Berikut 3 varian teratas beserta saran aksinya:"),
]
for _, r in top_recs.iterrows():
    item_title = f"{r.get('Nama Produk', 'Produk')} · {r.get('Variant', 'Varian')}"
    rec_text = str(r.get("Rekomendasi", "-"))
    if {"total_pcs", "total_omzet"}.issubset(df.columns) and pd.notna(r.get("total_pcs")):
        rec_text = f"{rec_text} ({r['total_pcs']:,.0f} pcs · {rupiah(r['total_omzet'])})"
    rec_points.append((item_title, rec_text))
insight_box("Kesimpulan & Prioritas Rekomendasi", rec_points)

if {"Variant","total_pcs"}.issubset(df.columns):
    chart = df.sort_values("total_pcs", ascending=True)
    render_chart(px.bar(chart, x="total_pcs", y="Variant", color="Kategori" if "Kategori" in chart else None, orientation="h", title="Kuantitas per varian"))

for idx, (_, row) in enumerate(df.iterrows()):
    with st.expander(f'{row.get("Nama Produk","Produk")} · {row.get("Variant","Varian")}', expanded=(idx == 0)):
        st.write(f'**Kategori:** {row.get("Kategori","-")}')
        st.write(f'**Karakteristik:** {row.get("Karakteristik","-")}')
        st.write(f'**Rekomendasi:** {row.get("Rekomendasi","-")}')
st.caption("Rekomendasi ini mengikuti isi workbook yang disediakan; validasi dengan pemilik usaha tetap diperlukan sebelum diterapkan.")
