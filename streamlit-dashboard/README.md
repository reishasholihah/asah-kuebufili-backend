# Kue Bu Fili — Streamlit Dashboard

Dashboard internal untuk Asah 2026, menggunakan pendekatan **API + CSV**.

# Link Demo Dashboard Analitik Web Kue Bu Fili
https://youtu.be/DhwH26v13O8?is=n7zpM4o9ef7Uqiyb

# Link Google COLAB
01_Analisis_Penjualan_Kue_Bu_Fili :
https://colab.research.google.com/drive/1fHyxgpyfSHI-1NmZ12MfIWegHJCt_8vQ?usp=sharing 
Data Gathering, Data Assessing, Data Cleaning, EDA, visualisasi, serta kesimpulan dan rekomendasi.

02_Model_Rekomendasi_Bisnis_Kue_Bu_Fili (1):
https://colab.research.google.com/drive/1wta7Hos0B5DG8NWWP0ZjdB7cn4go3eP6?usp=sharing 
Feature Engineering dan K-Means Clustering untuk mengelompokkan varian produk serta menghasilkan rekomendasi bisnis.

03_Model_Prediksi_Pisang_Bolen :
https://colab.research.google.com/drive/1MAY5iwwSeZz-nj0dCJ3j8QBLtVBfnhIl?usp=sharing 
Dokumentasi model prediksi kuantitas penjualan Pisang Bolen menggunakan Random Forest Regressor.

# Link Data Dictionary
https://docs.google.com/spreadsheets/d/1W3OK4hnBnYxp1Yysjr_sBhtZtUGjyRD6KsFenBU7zZA/edit?usp=sharing 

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

## Data Science & Business Analytics

Analisis data penjualan Kue Bu Fili periode Mei–November 2026 dilakukan untuk memahami tren penjualan, produk unggulan, serta pola pembelian sebagai dasar rekomendasi bisnis.

### Tahapan Analisis

1. **Data Wrangling:** Mengumpulkan, memeriksa, dan membersihkan data penjualan.
2. **Exploratory Data Analysis (EDA):** Menganalisis tren penjualan, produk, varian, ukuran kemasan, dan jumlah pesanan.
3. **Data Visualization:** Menyajikan hasil analisis melalui grafik agar lebih mudah dipahami.
4. **Feature Engineering:** Mengolah data penjualan varian produk menjadi fitur analisis.
5. **K-Means Clustering:** Mengelompokkan 35 varian produk ke dalam 3 kelompok berdasarkan karakteristik penjualannya.
6. **Business Recommendations:** Menyusun rekomendasi berdasarkan hasil analisis dan pengelompokan produk.

### Hasil Analisis

- Terdapat **706 baris data penjualan**, dengan total 2.873 kemasan dan 24.040 pcs.
- Total pendapatan tercatat sebesar **Rp72.601.000**.
- Pisang Bolen menjadi produk utama dengan kontribusi sekitar **99,37%** dari total pendapatan.
- Varian Pisbol Coklat mencatat pendapatan tertinggi sebesar **Rp45.450.000**.
- Kemasan 10 pcs menjadi ukuran yang paling banyak tercatat dalam penjualan.
- K-Means menghasilkan 3 kelompok varian berdasarkan aktivitas penjualannya.

### Rekomendasi Bisnis

- Memprioritaskan Pisang Bolen sebagai produk utama.
- Menonjolkan varian Pisbol Coklat dalam katalog digital.
- Memprioritaskan pilihan kemasan 10 pcs dan 6 pcs.
- Menggunakan data penjualan untuk evaluasi dan perencanaan usaha secara berkala.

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
