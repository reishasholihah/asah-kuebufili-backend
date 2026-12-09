from pathlib import Path
import joblib
import pandas as pd

MODEL_PATH = Path(__file__).resolve().parents[1] / "models" / "model_prediksi_pisang_bolen_direct_total.joblib"

def load_model_bundle():
    if not MODEL_PATH.exists():
        raise FileNotFoundError(f"File model tidak ditemukan: {MODEL_PATH.name}")
    bundle = joblib.load(MODEL_PATH)
    required = {"model", "feature_columns", "target", "product_name", "approach"}
    if not isinstance(bundle, dict) or not required.issubset(bundle):
        raise ValueError("Metadata model tidak lengkap. Periksa isi file joblib.")
    if bundle["target"] != "quantity" or bundle["product_name"] != "Pisang Bolen":
        raise ValueError("Model yang tersedia bukan model quantity Pisang Bolen.")
    return bundle

def make_next_observation_features(history, feature_columns):
    """Build features using previous recorded observations (not calendar-day imputation)."""
    if len(history) < 14:
        raise ValueError("Diperlukan minimal 14 observasi sebelumnya untuk membentuk fitur lag.")
    quantities = pd.Series(history["quantity"].astype(float).tolist())
    next_date = pd.Timestamp(history["date"].iloc[-1]) + pd.Timedelta(days=1)

    feature_values = {
        "day_of_week": next_date.dayofweek,
        "day_of_month": next_date.day,
        "month": next_date.month,
        "day_of_year": next_date.dayofyear,
        "is_weekend": int(next_date.dayofweek >= 5),
        "lag_1": quantities.iloc[-1],
        "lag_2": quantities.iloc[-2],
        "lag_3": quantities.iloc[-3],
        "lag_7": quantities.iloc[-7],
        "lag_14": quantities.iloc[-14],
        "rolling_mean_3": quantities.iloc[-3:].mean(),
        "rolling_mean_7": quantities.iloc[-7:].mean(),
        "rolling_median_7": quantities.iloc[-7:].median(),
        "rolling_std_7": quantities.iloc[-7:].std(ddof=1),
        "rolling_max_7": quantities.iloc[-7:].max(),
    }
    missing = [name for name in feature_columns if name not in feature_values]
    if missing:
        raise ValueError(f"Fitur belum didukung oleh dashboard: {missing}")
    X = pd.DataFrame([[feature_values[name] for name in feature_columns]], columns=feature_columns)
    return X, next_date

def predict_next_quantity(history):
    bundle = load_model_bundle()
    X, forecast_date = make_next_observation_features(history, bundle["feature_columns"])
    prediction = float(bundle["model"].predict(X)[0])
    return max(0.0, prediction), forecast_date, bundle
