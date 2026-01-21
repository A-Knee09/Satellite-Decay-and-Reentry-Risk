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

    with console.status("[cyan]Logging into Space-Track..."):
        response = session.post(
            url=login_url,
            data={"identity": USERNAME, "password": PASSWORD},
        )

    if response.status_code == 200:
        console.print("✓ Login successful", style="bold green")
        return session
    else:
        console.print("✗ Login failed", style="bold red")
        return None


def fetch_decay_data(session, start_date="2000-01-01"):
    query_url = (
        f"{API_BASE_URL}/basicspacedata/query/"
        f"class/decay/DECAY_EPOCH/>>{start_date}/format/json"
    )

    with console.status("[cyan]Fetching decay data..."):
        response = session.get(query_url)

    if response.status_code == 200:
        data = response.json()
        console.print(f"✓ Fetched {len(data)} decay records", style="bold green")
        return data
    else:
        console.print(
            f"✗ Decay fetch failed ({response.status_code})", style="bold red"
        )
        return None


def fetch_satcat_data(session, start_date="2000-01-01", end_date="2024-12-31"):
    query_url = (
        f"{API_BASE_URL}/basicspacedata/query/"
        f"class/satcat/DECAY/{start_date}--{end_date}/format/json"
    )

    with console.status("[cyan]Fetching SATCAT data..."):
        response = session.get(query_url)

    if response.status_code == 200:
        data = response.json()
        console.print(f"✓ Fetched {len(data)} SATCAT records", style="bold green")
        return data
    else:
        console.print(
            f"✗ SATCAT fetch failed ({response.status_code})", style="bold red"
        )
        return None


if __name__ == "__main__":
    session = login_spacetrack()

    if not session:
        raise SystemExit(1)

    decay_data = fetch_decay_data(session, start_date="2000-01-01")
    satcat_data = fetch_satcat_data(
        session,
        start_date="2000-01-01",
        end_date="2024-12-31",
    )

    if not decay_data or not satcat_data:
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
