import pandas as pd

df = pd.read_csv("data/processed/clean_satellite_data.csv")

df["DECAY_EPOCH"] = pd.to_datetime(df["DECAY_EPOCH"], format="mixed", errors="coerce")
df["LAUNCH"] = pd.to_datetime(df["LAUNCH"], format="mixed", errors="coerce")

df = df.astype(
    {
        "NORAD_CAT_ID": "int64",
        "OBJECT_TYPE": "category",
        "ORBIT_TYPE": "category",
        "RCS_SIZE": "category",
        "COUNTRY": "category",
        "SITE": "category",
        "DECAY_YEAR": "int32",
        "DECAY_MONTH": "int8",
        "LAUNCH_DECADE": "float64",
        "PERIOD": "float64",
        "INCLINATION": "float64",
        "APOGEE": "float64",
        "PERIGEE": "float64",
        "LIFETIME_DAYS": "int32",
        "LIFETIME_YEARS": "float64",
    }
)
