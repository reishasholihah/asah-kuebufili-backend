import numpy as np
import pandas as pd
import plotly.express as px
import streamlit as st

from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler

from utils.data import load_orders, rupiah
from utils.ui import PAGE_ICON, apply_brand, insight_box, render_chart, sidebar_brand


# ============================================================
# 1. KONFIGURASI HALAMAN
# ============================================================

st.set_page_config(
    page_title="Rekomendasi Bisnis | Kue Bu Fili",
    page_icon=PAGE_ICON,
    layout="wide",
)

apply_brand()
sidebar_brand()

st.title("Rekomendasi Bisnis")
st.caption(
    "Kenali pola penjualan produk dan temukan peluang "
    "untuk mengembangkan usaha."
)


# ============================================================
# 2. MEMUAT DATA DARI BACKEND
# ============================================================

with st.spinner("Memuat data rekomendasi..."):
    try:
        orders, data_source, api_error = load_orders()
    except Exception:
        st.error(
            "Data rekomendasi belum dapat dimuat. "
            "Silakan coba kembali beberapa saat lagi."
        )
        st.stop()

if data_source == "Backend API (live)":
    pass
elif data_source == "CSV lokal (fallback)":
    st.warning(
        "Rekomendasi belum dapat diperbarui saat ini. "
        "Silakan coba kembali ketika data transaksi tersedia."
    )
    st.stop()
else:
    st.error(
        "Data rekomendasi belum tersedia. "
        "Silakan coba kembali beberapa saat lagi."
    )
    st.stop()

if orders.empty:
    st.info(
        "Belum ada data transaksi yang dapat digunakan "
        "untuk membuat rekomendasi."
    )
    st.stop()


# ============================================================
# 3. VALIDASI DAN PEMBERSIHAN DATA
# ============================================================

required_columns = [
    "product_name",
    "flavor",
    "pcs_per_box",
    "quantity",
    "revenue",
]

missing_columns = [
    col for col in required_columns if col not in orders.columns
]

if missing_columns:
    st.error(
        "Data transaksi belum lengkap sehingga rekomendasi "
        "belum dapat dibuat."
    )
    st.stop()

data = orders.copy()

for col in ["product_name", "flavor"]:
    data[col] = data[col].astype("string").str.strip()
    data[col] = data[col].replace("", pd.NA)

for col in ["pcs_per_box", "quantity", "revenue"]:
    data[col] = pd.to_numeric(data[col], errors="coerce")

identity_valid = (
    data["product_name"].notna()
    & data["flavor"].notna()
    & data["pcs_per_box"].notna()
)

numeric_valid = (
    np.isfinite(data["pcs_per_box"])
    & np.isfinite(data["quantity"])
    & np.isfinite(data["revenue"])
    & (data["pcs_per_box"] > 0)
    & (data["quantity"] > 0)
    & (data["revenue"] >= 0)
)

valid_data = data.loc[identity_valid & numeric_valid].copy()

if valid_data.empty:
    st.info(
        "Belum ada transaksi valid yang dapat digunakan "
        "untuk membuat rekomendasi."
    )
    st.stop()


# ============================================================
# 4. AGREGASI PRODUK DAN VARIAN
# ============================================================

group_columns = [
    "product_name",
    "flavor",
    "pcs_per_box",
]

aggregated = (
    valid_data
    .groupby(group_columns, as_index=False)
    .agg(
        total_transaksi=("quantity", "count"),
        total_pcs=("quantity", "sum"),
        total_omzet=("revenue", "sum"),
        rata_rata_pcs=("quantity", "mean"),
    )
)

aggregated["Variant"] = (
    aggregated["flavor"].astype(str)
    + " - "
    + aggregated["pcs_per_box"].map(lambda value: f"{value:g} pcs")
)
aggregated["Nama Produk"] = aggregated["product_name"]

if len(aggregated) < 3:
    st.warning(
        "Data transaksi belum mencukupi untuk membuat "
        "tiga kelompok rekomendasi."
    )
    st.stop()


# ============================================================
# 5. PREPROCESSING SESUAI NOTEBOOK 02
# ============================================================

feature_columns = [
    "total_transaksi",
    "rata_rata_pcs",
]

features = aggregated[feature_columns].to_numpy(dtype=float)

if not np.isfinite(features).all():
    st.error(
        "Data memiliki nilai yang tidak valid. "
        "Rekomendasi belum dapat dibuat."
    )
    st.stop()

if (features < 0).any():
    st.error(
        "Data memiliki nilai negatif yang tidak dapat "
        "diproses dalam analisis."
    )
    st.stop()

features_log = np.log1p(features)
scaler = StandardScaler()
features_scaled = scaler.fit_transform(features_log)

unique_feature_count = np.unique(features_scaled, axis=0).shape[0]
if unique_feature_count < 3:
    st.warning(
        "Variasi data belum cukup untuk membentuk "
        "tiga kelompok rekomendasi."
    )
    st.stop()


# ============================================================
# 6. MODEL K-MEANS SESUAI NOTEBOOK 02
# ============================================================

kmeans = KMeans(
    n_clusters=3,
    random_state=42,
    n_init=10,
)

cluster_labels = kmeans.fit_predict(features_scaled)
aggregated["cluster_id"] = cluster_labels

effective_clusters = np.unique(cluster_labels)
if len(effective_clusters) != 3:
    st.warning(
        "Model belum menghasilkan tiga kelompok "
        "yang dapat digunakan."
    )
    st.stop()


# ============================================================
# 7. PEMETAAN LABEL BERDASARKAN PROFIL CLUSTER
# ============================================================

centers = kmeans.cluster_centers_

high_activity_cluster = int(np.argmax(centers[:, 0]))
remaining_clusters = [
    int(cluster_id)
    for cluster_id in effective_clusters
    if int(cluster_id) != high_activity_cluster
]
large_order_cluster = max(
    remaining_clusters,
    key=lambda cluster_id: centers[cluster_id, 1],
)
low_activity_cluster = next(
    cluster_id
    for cluster_id in remaining_clusters
    if cluster_id != large_order_cluster
)

cluster_category_map = {
    low_activity_cluster: "Aktivitas Penjualan Relatif Rendah",
    large_order_cluster: "Pesanan Besar dengan Frekuensi Rendah",
    high_activity_cluster: "Aktivitas Penjualan Relatif Tinggi",
}

aggregated["Kategori"] = aggregated["cluster_id"].map(cluster_category_map)


# ============================================================
# 8. KARAKTERISTIK DAN REKOMENDASI
# ============================================================

def get_characteristic(row):
    if row["Kategori"] == "Aktivitas Penjualan Relatif Rendah":
        return (
            "Frekuensi transaksi dan rata-rata pcs relatif rendah "
            "dibandingkan kelompok varian lainnya."
        )
    if row["Kategori"] == "Pesanan Besar dengan Frekuensi Rendah":
        return (
            "Rata-rata jumlah pcs relatif tinggi, tetapi frekuensi "
            "transaksinya lebih rendah dibandingkan kelompok "
            "aktivitas penjualan tinggi."
        )
    return (
        "Frekuensi transaksi relatif tinggi dibandingkan "
        "kelompok varian lainnya."
    )


def get_recommendation(row):
    if row["Kategori"] == "Aktivitas Penjualan Relatif Rendah":
        return (
            "Evaluasi kembali minat pelanggan terhadap varian ini. "
            "Pertimbangkan promosi, penawaran bundling, atau evaluasi "
            "ketersediaan produk."
        )
    if row["Kategori"] == "Pesanan Besar dengan Frekuensi Rendah":
        return (
            "Pertahankan kualitas dan ketersediaan produk. "
            "Pertimbangkan program pembelian ulang atau penawaran "
            "untuk mendorong frekuensi pesanan."
        )
    return (
        "Pertahankan kualitas dan stok produk. "
        "Pantau permintaan agar ketersediaan tetap terjaga."
    )


aggregated["Karakteristik"] = aggregated.apply(get_characteristic, axis=1)
aggregated["Rekomendasi"] = aggregated.apply(get_recommendation, axis=1)


# ============================================================
# 9. KONFIGURASI KELOMPOK TAMPILAN
# ============================================================

category_details = {
    "Aktivitas Penjualan Relatif Rendah": {
        "description": (
            "Varian yang relatif jarang dibeli pelanggan, "
            "dengan jumlah transaksi dan pcs yang cenderung rendah."
        ),
        "action": "Lihat varian",
    },
    "Pesanan Besar dengan Frekuensi Rendah": {
        "description": (
            "Varian yang terjual dalam jumlah besar, tetapi tidak sering dipesan."
        ),
        "action": "Lihat varian",
    },
    "Aktivitas Penjualan Relatif Tinggi": {
        "description": (
            "Varian yang relatif sering dibeli pelanggan, "
            "dengan frekuensi transaksi lebih tinggi."
        ),
        "action": "Lihat varian",
    },
}

categories = list(category_details.keys())

if "selected_recommendation_category" not in st.session_state:
    st.session_state.selected_recommendation_category = None


# ============================================================
# 10. RINGKASAN KESELURUHAN
# ============================================================

st.subheader("Ringkasan Penjualan")

total_variants = aggregated["Variant"].nunique()
total_pcs = aggregated["total_pcs"].sum()
total_revenue = aggregated["total_omzet"].sum()
total_transactions = aggregated["total_transaksi"].sum()

summary_col1, summary_col2 = st.columns(2)
summary_col1.metric(
    "Jumlah varian",
    f"{total_variants:,.0f}".replace(",", "."),
)
summary_col2.metric(
    "Total transaksi (baris)",
    f"{total_transactions:,.0f}".replace(",", "."),
)

summary_col3, summary_col4 = st.columns(2)
summary_col3.metric("Total pcs", f"{total_pcs:,.0f}")
summary_col4.metric("Total omzet", rupiah(total_revenue))


# ============================================================
# 11. KESIMPULAN DAN REKOMENDASI UTAMA
# ============================================================

st.subheader("Kesimpulan dan Rekomendasi Utama")

high_activity_data = aggregated[
    aggregated["Kategori"] == "Aktivitas Penjualan Relatif Tinggi"
].copy()
large_order_data = aggregated[
    aggregated["Kategori"] == "Pesanan Besar dengan Frekuensi Rendah"
].copy()
low_activity_data = aggregated[
    aggregated["Kategori"] == "Aktivitas Penjualan Relatif Rendah"
].copy()

if not high_activity_data.empty:
    priority_variant = high_activity_data.sort_values(
        ["total_pcs", "total_transaksi"],
        ascending=[False, False],
    ).iloc[0]

    priority_name = (
        f"{priority_variant['Nama Produk']} · "
        f"{priority_variant['Variant']}"
    )

    st.success(
        f"**Varian yang layak diprioritaskan: {priority_name}**\n\n"
        "Varian ini memiliki total pcs tertinggi dalam kelompok "
        "aktivitas penjualan relatif tinggi. Pertahankan kualitas "
        "dan ketersediaan stoknya, serta pantau permintaan pelanggan."
    )
    st.caption(
        "Rekomendasi prioritas ini didasarkan pada pola penjualan "
        "dan total pcs, bukan perhitungan keuntungan."
    )
else:
    st.info(
        "Belum terdapat varian dalam kelompok aktivitas penjualan "
        "relatif tinggi. Perhatikan kelompok pesanan besar dan "
        "evaluasi peluang peningkatan penjualan pada kelompok "
        "aktivitas penjualan relatif rendah."
    )

insight_box(
    "Ringkasan Segmen Rekomendasi",
    [
        (
            "Aktivitas Penjualan Relatif Tinggi",
            f"{high_activity_data['Variant'].nunique():,} varian ({high_activity_data['total_pcs'].sum():,.0f} pcs) — fokus jaga kualitas dan ketersediaan stok.",
        ),
        (
            "Pesanan Besar dengan Frekuensi Rendah",
            f"{large_order_data['Variant'].nunique():,} varian ({large_order_data['total_pcs'].sum():,.0f} pcs) — dorong pembelian ulang melalui penawaran berkala.",
        ),
        (
            "Aktivitas Penjualan Relatif Rendah",
            f"{low_activity_data['Variant'].nunique():,} varian ({low_activity_data['total_pcs'].sum():,.0f} pcs) — evaluasi minat pelanggan, promo, atau bundling.",
        ),
    ],
)


# ============================================================
# 12. TIGA KARTU KELOMPOK REKOMENDASI
# ============================================================

st.divider()
st.subheader("Kelompok Penjualan")
st.write(
    "Pilih kelompok untuk melihat varian produk "
    "dan rekomendasi bisnis di dalamnya."
)

card_columns = st.columns(3)

for index, category in enumerate(categories):
    category_data = aggregated[aggregated["Kategori"] == category]
    variant_count = category_data["Variant"].nunique()

    with card_columns[index]:
        with st.container(border=True):
            st.markdown(f"**{category}**")
            st.metric(
                "Jumlah varian",
                f"{variant_count:,.0f}".replace(",", "."),
            )
            st.caption(category_details[category]["description"])

            if st.button(
                category_details[category]["action"],
                key=f"select_category_{index}",
                use_container_width=True,
                type=(
                    "primary"
                    if st.session_state.selected_recommendation_category
                    == category
                    else "secondary"
                ),
            ):
                st.session_state.selected_recommendation_category = category


# ============================================================
# 13. DETAIL KELOMPOK YANG DIPILIH
# ============================================================

selected_category = st.session_state.selected_recommendation_category

if selected_category is None:
    st.info(
        "Silakan pilih salah satu kelompok di atas "
        "untuk melihat daftar varian dan rekomendasinya."
    )
else:
    st.divider()
    header_col, back_col = st.columns([5, 1])

    with header_col:
        st.subheader(selected_category)
        st.caption(category_details[selected_category]["description"])

    with back_col:
        if st.button("Kembali", use_container_width=True):
            st.session_state.selected_recommendation_category = None
            st.rerun()

    display_data = aggregated[
        aggregated["Kategori"] == selected_category
    ].copy()

    if display_data.empty:
        st.info("Belum ada varian pada kelompok ini.")
    else:
        metric_col1, metric_col2, metric_col3 = st.columns(3)
        metric_col1.metric(
            "Jumlah varian",
            f"{display_data['Variant'].nunique():,.0f}".replace(",", "."),
        )
        metric_col2.metric(
            "Total pcs",
            f"{display_data['total_pcs'].sum():,.0f}",
        )
        metric_col3.metric(
            "Total omzet",
            rupiah(display_data["total_omzet"].sum()),
        )

        chart_data = display_data.sort_values("total_pcs", ascending=True)
        fig = px.bar(
            chart_data,
            x="total_pcs",
            y="Variant",
            orientation="h",
            hover_data=[
                "Nama Produk",
                "total_transaksi",
                "rata_rata_pcs",
                "total_omzet",
            ],
            title="Kuantitas Penjualan per Varian",
            labels={
                "total_pcs": "Total pcs",
                "Variant": "Varian",
            },
        )
        fig.update_layout(
            showlegend=False,
            yaxis_title=None,
            xaxis_title="Total pcs",
        )
        render_chart(fig)

        st.markdown("### Daftar Varian")
        st.caption(
            "Pilih salah satu varian untuk melihat "
            "karakteristik dan rekomendasi bisnisnya."
        )

        for idx, (_, row) in enumerate(
            display_data.sort_values(["Nama Produk", "Variant"]).iterrows()
        ):
            title = f"{row['Nama Produk']} · {row['Variant']}"
            with st.expander(title, expanded=(idx == 0)):
                st.write(f"**Karakteristik:** {row['Karakteristik']}")
                st.write(f"**Rekomendasi:** {row['Rekomendasi']}")

                detail_col1, detail_col2, detail_col3 = st.columns(3)
                detail_col1.metric(
                    "Jumlah transaksi (baris)",
                    f"{row['total_transaksi']:,.0f}".replace(",", "."),
                )
                detail_col2.metric(
                    "Total pcs",
                    f"{row['total_pcs']:,.0f}",
                )
                detail_col3.metric(
                    "Rata-rata pcs",
                    f"{row['rata_rata_pcs']:,.2f}",
                )
                st.caption(f"Total omzet: {rupiah(row['total_omzet'])}")
