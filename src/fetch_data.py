import requests
from dotenv import find_dotenv, load_dotenv
import os
import pandas as pd

dotenv_path = find_dotenv()
load_dotenv(dotenv_path)

USERNAME = os.getenv("SPACETRACK_USERNAME")
PASSWORD = os.getenv("SPACETRACK_PASSWORD")
API_BASE_URL = "https://www.space-track.org"


def login_spacetrack():
    """Login and return an authenticated valid session"""
    session = requests.session()
    login_url = f"{API_BASE_URL}/ajaxauth/login"

    response = session.post(
        url=login_url, data={"identity": USERNAME, "password": PASSWORD}
    )

    if response.status_code == 200:
        print("✓ Login successful!")
        return session
    else:
        print("✗ Login failed!")
        return None


def fetch_decay_data(session, start_date="2000-01-01"):
    """Get the decay data"""
    query_url = f"{API_BASE_URL}/basicspacedata/query/class/decay/DECAY_EPOCH/>>{start_date}/format/json"
    response = session.get(query_url)

    if response.status_code == 200:
        data = response.json()
        print(f"✓ Fetched {len(data)} decay records")
        return data
    else:
        print(f"✗ Fetch failed: {response.status_code}")
        return None


def fetch_satcat_data(session, start_date="2000-01-01", end_date="2024-12-31"):
    """Get satellite catalog data (launch info, country, orbit details)"""
    query_url = f"{API_BASE_URL}/basicspacedata/query/class/satcat/DECAY/{start_date}--{end_date}/format/json"
    response = session.get(query_url)

    if response.status_code == 200:
        data = response.json()
        print(f"✓ Fetched {len(data)} satcat records")
        return data
    else:
        print(f"✗ Satcat fetch failed: {response.status_code}")
        return None


if __name__ == "__main__":
    session = login_spacetrack()
    if session:
        decay_data = fetch_decay_data(session, start_date="2000-01-01")
        satcat_data = fetch_satcat_data(
            session, start_date="2000-01-01", end_date="2024-12-31"
        )

        if decay_data and satcat_data:
            decay_df = pd.DataFrame(decay_data)
            satcat_df = pd.DataFrame(satcat_data)

            decay_df.to_csv("data/raw/decay_data.csv", index=False)
            satcat_df.to_csv("data/raw/satcat_data.csv", index=False)

            merged_df = decay_df.merge(satcat_df, on="NORAD_CAT_ID", how="left")
            merged_df.to_csv("data/processed/merged_data.csv", index=False)

            print(f"✓ Decay records: {len(decay_df)}")
            print(f"✓ Satcat records: {len(satcat_df)}")
            print(f"✓ Merged records: {len(merged_df)}")
            print(f"✓ Merged columns: {merged_df.columns.tolist()}")
