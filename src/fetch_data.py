import time
import requests
from dotenv import find_dotenv, load_dotenv
import os
import pandas as pd
from rich.console import Console

dotenv_path = find_dotenv()
load_dotenv(dotenv_path)

USERNAME = os.getenv("SPACETRACK_USERNAME")
PASSWORD = os.getenv("SPACETRACK_PASSWORD")
API_BASE_URL = "https://www.space-track.org"

console = Console()


def login_spacetrack():

    session = requests.session()
    login_url = f"{API_BASE_URL}/ajaxauth/login"

    with console.status("[cyan]Logging into Space Track"):
        response = session.post(
            url=login_url, data={"identity": USERNAME, "password": PASSWORD}, timeout=30
        )

    if response.status_code != 200:
        console.print("✗ Login request failed", style="bold red")
        return None

    if "invalid" in response.text.lower() or "failed" in response.text.lower():
        console.print("✗ Invalid Spacetrack Credentials", style="bold red")
        return None

    console.print("Login Successful", style="bold green")
    return session


def _auth_guard(response):
    if response.status_code == 401:
        console.print("✗ Unauthorized (session expired)", style="bold red")
        return False

    content_type = response.headers.get("Contene-Type", "").lower()
    if "html" in content_type:
        console.print("✗ Authentication failed (HTML response)", style="bold red")
        return False

    return True


def fetch_decay_data(session, start_date="2000-01-01"):
    query_url = (
        f"{API_BASE_URL}/basicspacedata/query/"
        f"class/decay/DECAY_EPOCH/>>{start_date}/format/json"
    )

    with console.status("[cyan]Fetching decay data..."):
        response = session.get(query_url, timeout=60)

    if not _auth_guard(response):
        return None

    data = response.json()
    console.print(f"✓ Fetched {len(data)} decay records", style="bold green")
    return data


def fetch_satcat_data(session, start_date="2000-01-01", end_date="2024-12-31"):
    query_url = (
        f"{API_BASE_URL}/basicspacedata/query/"
        f"class/satcat/DECAY/{start_date}--{end_date}/format/json"
    )

    with console.status("[cyan]Fetching SATCAT data..."):
        response = session.get(query_url, timeout=60)

    if not _auth_guard(response):
        return None

    data = response.json()
    console.print(f"✓ Fetched {len(data)} SATCAT records", style="bold green")
    return data


if __name__ == "__main__":
    session = login_spacetrack()
    if not session:
        raise SystemExit(1)

    decay_data = fetch_decay_data(session)
    satcat_data = fetch_satcat_data(session)

    if decay_data is None or satcat_data is None:
        raise SystemExit(1)

    with console.status("[cyan]Saving and merging data..."):
        decay_df = pd.DataFrame(decay_data)
        satcat_df = pd.DataFrame(satcat_data)

        os.makedirs("data/raw", exist_ok=True)
        os.makedirs("data/processed", exist_ok=True)

        decay_df.to_csv("data/raw/decay_data.csv", index=False)
        satcat_df.to_csv("data/raw/satcat_data.csv", index=False)

        merged_df = decay_df.merge(satcat_df, on="NORAD_CAT_ID", how="left")
        merged_df.to_csv("data/processed/merged_data.csv", index=False)

    console.print(f"✓ Decay records: {len(decay_df)}", style="green")
    console.print(f"✓ SATCAT records: {len(satcat_df)}", style="green")
    console.print(f"✓ Merged records: {len(merged_df)}", style="bold green")
