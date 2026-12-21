import streamlit as st
import plotly.express as px
from utils.ui import PAGE_ICON, apply_brand, insight_box, render_chart, sidebar_brand
from utils.data import read_csv

st.set_page_config(page_title="Evaluasi Model | Kue Bu Fili", page_icon=PAGE_ICON, layout="wide")
apply_brand(); sidebar_brand()
st.title("Evaluasi Model")
st.caption("Perbandingan Random Forest dengan baseline dan model pembanding pada file evaluasi.")

df = read_csv("evaluasi_model_pisang_bolen.csv")
if df.empty:
    st.info("File evaluasi model belum tersedia."); st.stop()

best_row = df.sort_values("MAE_pcs", ascending=True).iloc[0]
rf_rows = df[df["Model"].str.contains("Random Forest", case=False, na=False)]
eval_points = [
    ("Cara membaca metrik", "MAE adalah rata-rata selisih tebakan terhadap penjualan asli (pcs); RMSE memberi bobot lebih besar jika ada tebakan yang meleset jauh. Nilai lebih kecil berarti lebih akurat."),
    ("Model paling akurat di data uji", f"{best_row['Model']} mencatat kesalahan terendah (MAE {best_row['MAE_pcs']:.2f} pcs, RMSE {best_row['RMSE_pcs']:.2f} pcs)."),
]
if not rf_rows.empty:
    rf_row = rf_rows.iloc[0]
    if str(rf_row["Model"]) != str(best_row["Model"]):
        eval_points.append(("Posisi Random Forest", f"Random Forest (MAE {rf_row['MAE_pcs']:.2f} pcs, RMSE {rf_row['RMSE_pcs']:.2f} pcs) tetap dipakai sesuai rancangan proyek, namun pada 22 observasi testing belum mengungguli {best_row['Model']}."))
    else:
        eval_points.append(("Posisi Random Forest", f"Random Forest unggul dengan MAE {rf_row['MAE_pcs']:.2f} pcs dan RMSE {rf_row['RMSE_pcs']:.2f} pcs."))
insight_box("Kesimpulan Evaluasi Model", eval_points)

st.dataframe(df, use_container_width=True, hide_index=True)
metric = st.selectbox("Metrik evaluasi", ["MAE_pcs","RMSE_pcs"], format_func=lambda x: "MAE (pcs)" if x=="MAE_pcs" else "RMSE (pcs)")
fig = px.bar(df.sort_values(metric), x="Model", y=metric, color="Jenis", title=f"Perbandingan {metric}")
fig.update_layout(xaxis_title="", yaxis_title="Kesalahan (pcs)")
render_chart(fig)
st.caption("MAE dan RMSE yang lebih kecil menunjukkan kesalahan prediksi yang lebih rendah. Hasil ini berlaku untuk 22 observasi testing yang disediakan.")
