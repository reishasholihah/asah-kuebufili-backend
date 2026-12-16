import streamlit as st
import pandas as pd
import plotly.express as px
from datetime import date
from utils.ui import PAGE_ICON, apply_brand, insight_box, render_chart, sidebar_brand
from utils.data import load_orders, pisang_bolen_history, read_csv
from utils.model import predict_next_quantity

st.set_page_config(page_title="Prediksi Pisang Bolen | Kue Bu Fili", page_icon=PAGE_ICON, layout="wide")
apply_brand(); sidebar_brand()
st.title("Prediksi Penjualan Pisang Bolen")
st.caption("Random Forest Regressor · target quantity (pcs) · Direct Total")

orders, source, error = load_orders()
if error: st.warning(f"{error} · Riwayat model dapat menggunakan CSV lokal.")
history = pisang_bolen_history(orders)
if history.empty:
    st.info("Belum tersedia riwayat penjualan Pisang Bolen.")
    st.stop()

history = history.sort_values("date").reset_index(drop=True)
latest_date = history["date"].iloc[-1]
st.caption(f"Sumber riwayat: **CSV historis + pembaruan tanggal dari API** · Observasi terakhir: **{latest_date}** · Jumlah observasi: **{len(history)}**")

a,b,c = st.columns(3)
a.metric("Total kuantitas historis", f'{history["quantity"].sum():,.0f} pcs')
b.metric("Rata-rata per observasi", f'{history["quantity"].mean():,.1f} pcs')
c.metric("Observasi tersedia", f'{len(history):,}')

overall_avg = float(history["quantity"].mean())
recent_avg = float(history["quantity"].tail(7).mean())
peak_row = history.sort_values("quantity", ascending=False).iloc[0]
trend_note = "lebih tinggi" if recent_avg > overall_avg * 1.05 else ("lebih rendah" if recent_avg < overall_avg * 0.95 else "relatif stabil")
insight_box("Ringkasan Pola Historis", [
    ("Tren 7 observasi terakhir", f"Rata-rata {recent_avg:,.1f} pcs/observasi, {trend_note} dibandingkan rata-rata keseluruhan ({overall_avg:,.1f} pcs)."),
    ("Permintaan tertinggi", f"Tercatat pada {peak_row['date']} sebanyak {peak_row['quantity']:,.0f} pcs."),
])

render_chart(px.line(history, x="date", y="quantity", markers=True, title="Riwayat penjualan Pisang Bolen"))

evaluation = read_csv("evaluasi_model_pisang_bolen.csv")
testing = read_csv("detail_prediksi_testing_pisang_bolen.csv")

st.subheader("Prediksi observasi berikutnya")
if len(history) < 14:
    st.warning("Model membutuhkan minimal 14 observasi sebelumnya. Data saat ini belum mencukupi.")
else:
    try:
        prediction, forecast_date, bundle = predict_next_quantity(history)
        x,y = st.columns([1,2])
        x.metric("Prediksi kuantitas", f"{prediction:,.0f} pcs")
        x.caption(f"Tanggal kalender berikutnya: {forecast_date.date()}")
        y.markdown(f"""
        **Model:** {bundle['model_name']}  
        **Target:** `{bundle['target']}`  
        **Produk:** {bundle['product_name']}  
        **Pendekatan:** {bundle['approach']}  
        **Fitur:** {len(bundle['feature_columns'])} variabel
        """)

        pred_points = [
            ("Estimasi kebutuhan berikutnya", f"Untuk {forecast_date.date()}, model memperkirakan permintaan sekitar {prediction:,.0f} pcs (dibanding rata-rata 7 observasi terakhir {recent_avg:,.1f} pcs)."),
        ]
        if not evaluation.empty:
            rf_eval = evaluation[evaluation["Model"].str.contains("Random Forest", case=False, na=False)]
            base_eval = evaluation[evaluation["Jenis"].str.lower().eq("baseline")]
            if not rf_eval.empty and not base_eval.empty:
                rf_mae_val = float(rf_eval.iloc[0]["MAE_pcs"])
                base_mae_val = float(base_eval.iloc[0]["MAE_pcs"])
                if rf_mae_val > base_mae_val:
                    pred_points.append(("Cara memakai hasil prediksi", f"Selisih tebakan rata-rata model di data uji sekitar ±{rf_mae_val:.0f} pcs (masih sedikit lebih tinggi dari patokan median historis ±{base_mae_val:.0f} pcs). Gunakan angka ini sebagai acuan awal produksi dan sesuaikan dengan pesanan pre-order/stok harian."))
                else:
                    pred_points.append(("Tingkat akurasi model", f"Selisih tebakan rata-rata model di data uji sekitar ±{rf_mae_val:.0f} pcs, lebih akurat daripada patokan median historis (±{base_mae_val:.0f} pcs)."))
        insight_box("Kesimpulan Prediksi", pred_points)

        age = (pd.Timestamp(date.today()) - pd.Timestamp(latest_date)).days
        if age > 7:
            st.warning(f"Data terakhir berumur {age} hari. Prediksi ini adalah hari setelah observasi terakhir, bukan otomatis prediksi untuk hari ini. Perbarui data transaksi untuk memperoleh estimasi yang relevan.")
        st.info("Lag dihitung dari observasi penjualan sebelumnya yang tercatat. Tanggal yang tidak memiliki transaksi tidak diimputasi sebagai penjualan nol, mengikuti metadata model.")
    except Exception as exc:
        st.error(f"Prediksi belum dapat dijalankan: {exc}")

st.subheader("Evaluasi pada data testing")
st.caption("MAE menunjukkan rata-rata selisih tebakan dengan penjualan asli (pcs), sedangkan RMSE memberi penalti lebih besar pada selisih yang jauh. Semakin kecil, semakin akurat.")
if not evaluation.empty:
    rf = evaluation[evaluation["Model"].str.contains("Random Forest", case=False, na=False)]
    baseline = evaluation[evaluation["Jenis"].str.lower().eq("baseline")]
    if not rf.empty:
        row = rf.iloc[0]
        x,y = st.columns(2)
        x.metric("MAE Random Forest", f'{row["MAE_pcs"]:.2f} pcs')
        y.metric("RMSE Random Forest", f'{row["RMSE_pcs"]:.2f} pcs')
    st.dataframe(evaluation, use_container_width=True, hide_index=True)
    if not rf.empty and not baseline.empty:
        rf_mae = float(rf.iloc[0]["MAE_pcs"]); base_mae = float(baseline.iloc[0]["MAE_pcs"])
        if rf_mae > base_mae:
            st.warning(f"Pada data testing yang tersedia, MAE Random Forest ({rf_mae:.2f}) masih lebih tinggi daripada baseline ({base_mae:.2f}). Model tetap ditampilkan sesuai pilihan proyek, tetapi belum terbukti mengungguli baseline.")
        else:
            st.success("Pada data testing yang tersedia, MAE Random Forest lebih rendah daripada baseline.")
if not testing.empty:
    testing["date"] = pd.to_datetime(testing["date"], errors="coerce")
    render_chart(px.line(testing, x="date", y=["actual_pcs","predicted_pcs"], markers=True, title="Aktual vs prediksi pada data testing"))
    st.dataframe(testing, use_container_width=True, hide_index=True)
