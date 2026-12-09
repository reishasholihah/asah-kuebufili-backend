# Kue Bu Fili — Streamlit Dashboard

Dashboard internal untuk Asah 2026, menggunakan pendekatan **API + CSV**.

## Fitur
1. Ringkasan omzet, transaksi, kuantitas, rata-rata transaksi.
2. Analisis omzet, produk, varian, dan jam ramai.
3. Prediksi quantity Pisang Bolen menggunakan Random Forest Regressor.
4. Evaluasi MAE/RMSE terhadap baseline.
5. Rekomendasi bisnis dari workbook tim Data Science.
6. Tabel transaksi dan ekspor CSV/Excel.

## Struktur sumber
- `data/dataset_bersih_api_kue_bu_fili.csv`: fallback analisis transaksi.
- `data/penjualan_harian_pisang_bolen.csv`: riwayat untuk model.
- `data/evaluasi_model_pisang_bolen.csv`: evaluasi.
- `data/detail_prediksi_testing_pisang_bolen.csv`: aktual vs prediksi.
- `data/Hasil_Rekomendasi_Bisnis_Kue_Bu_Fili.xlsx`: rekomendasi.
- `models/model_prediksi_pisang_bolen_direct_total.joblib`: model final yang dipilih.

## Jalankan lokal
```bash
python -m venv .venv
source .venv/bin/activate     # Windows: .venv\\Scripts\\activate
pip install -r requirements.txt
cp .streamlit/secrets.toml.example .streamlit/secrets.toml
# Isi API_KEY dengan key baru yang telah dirotasi
streamlit run app.py
```

## Kontrak API
Endpoint: `GET /api/analytics/orders`
Header: `X-API-Key`
Respons sesuai backend:
```json
{"success": true, "message": "...", "data": [{ "...": "..." }]}
```

Backend mengembalikan satu baris per item produk dan hanya status `LUNAS`, `DIPROSES`, `SELESAI`. Jumlah transaksi dihitung dengan `nunique(order_code)`, bukan jumlah baris. Field `order_hour` boleh null untuk data historis.

## Model prediksi
Model Random Forest memprediksi `quantity` Pisang Bolen (pcs), pendekatan Direct Total. Fitur dibaca dari metadata `feature_columns` pada file joblib. Lag menggunakan **observasi tercatat sebelumnya**, bukan asumsi setiap tanggal yang hilang bernilai nol. Prediksi dibuat untuk hari kalender setelah observasi terakhir.

Model dibuat dengan scikit-learn 1.6.1; karena itu versi tersebut dipatok di requirements. File joblib hanya boleh dimuat dari sumber tepercaya.

## Kejujuran evaluasi
Pada file evaluasi saat ini:
- Training Median Baseline: MAE 118.86, RMSE 157.08
- Random Forest: MAE 124.53, RMSE 160.90

Random Forest dipakai karena keputusan proyek, tetapi metrik menunjukkan baseline masih sedikit lebih baik. Dashboard menampilkan perbandingan ini apa adanya.

## Keamanan
- Jangan commit `.streamlit/secrets.toml`.
- Jangan taruh API Key di frontend browser atau variabel `NEXT_PUBLIC_*`.
