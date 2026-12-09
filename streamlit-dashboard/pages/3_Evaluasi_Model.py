import streamlit as st
import plotly.express as px
from utils.ui import PAGE_ICON, apply_brand, sidebar_brand
from utils.data import read_csv

st.set_page_config(page_title="Evaluasi Model | Kue Bu Fili", page_icon=PAGE_ICON, layout="wide")
apply_brand(); sidebar_brand()
st.title("Evaluasi Model")
st.caption("Perbandingan Random Forest dengan baseline dan model pembanding pada file evaluasi.")

df = read_csv("evaluasi_model_pisang_bolen.csv")
if df.empty:
    st.info("File evaluasi model belum tersedia."); st.stop()
st.dataframe(df, use_container_width=True, hide_index=True)
metric = st.selectbox("Metrik evaluasi", ["MAE_pcs","RMSE_pcs"], format_func=lambda x: "MAE (pcs)" if x=="MAE_pcs" else "RMSE (pcs)")
fig = px.bar(df.sort_values(metric), x="Model", y=metric, color="Jenis", title=f"Perbandingan {metric}")
fig.update_layout(xaxis_title="", yaxis_title="Kesalahan (pcs)")
st.plotly_chart(fig, use_container_width=True)
st.caption("MAE dan RMSE yang lebih kecil menunjukkan kesalahan prediksi yang lebih rendah. Hasil ini berlaku untuk 22 observasi testing yang disediakan.")
