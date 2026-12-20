# Kue Bu Fili — Streamlit Dashboard

Dashboard internal untuk Asah 2026, menggunakan pendekatan **API + CSV**.

# Link Google COLAB
01_Analisis_Penjualan_Kue_Bu_Fili :
https://colab.research.google.com/drive/1fHyxgpyfSHI-1NmZ12MfIWegHJCt_8vQ?usp=sharing 

02_Model_Rekomendasi_Bisnis_Kue_Bu_Fili (1):
https://colab.research.google.com/drive/1wta7Hos0B5DG8NWWP0ZjdB7cn4go3eP6?usp=sharing 

03_Model_Prediksi_Pisang_Bolen :
https://colab.research.google.com/drive/1MAY5iwwSeZz-nj0dCJ3j8QBLtVBfnhIl?usp=sharing 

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

Pengolahan dan analisis data penjualan Kue Bu Fili dilakukan untuk menghasilkan insight bisnis serta rekomendasi berbasis data.

### Tahapan Analisis

1. **Data Gathering**  
   Memuat dan menggabungkan data penjualan sebagai dataset analisis.

2. **Data Assessing**  
   Memeriksa struktur dan kualitas data, termasuk tipe data, missing values, duplikasi, serta nilai numerik.

3. **Data Cleaning & Wrangling**  
   Membersihkan dan menyiapkan dataset agar konsisten dan siap digunakan untuk analisis.

4. **Exploratory Data Analysis (EDA)**  
   Mengeksplorasi pola penjualan melalui ringkasan statistik, agregasi, dan visualisasi untuk memperoleh insight bisnis.

5. **Feature Engineering**  
   Mengagregasi data berdasarkan varian produk dan membentuk fitur seperti jumlah transaksi, total pcs, omzet, dan rata-rata pcs.

6. **K-Means Clustering**  
   Mengelompokkan 35 varian produk ke dalam tiga cluster berdasarkan karakteristik penjualannya menggunakan metode Unsupervised Learning.

7. **Business Recommendations**  
   Menginterpretasikan hasil clustering menjadi rekomendasi bisnis untuk membantu pemantauan produk dan strategi penjualan.

### Hasil

- Analisis pola dan performa penjualan produk.
- Pengelompokan 35 varian produk menjadi 3 cluster.
- Rekomendasi bisnis berdasarkan karakteristik penjualan setiap cluster.
- Hasil rekomendasi disajikan dalam dashboard Streamlit.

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
