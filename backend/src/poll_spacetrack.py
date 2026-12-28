"""Run Space-Track syncs on a conservative interval in a single worker."""

from __future__ import annotations

import time

from sqlalchemy import text

from src.database import engine, settings
from src.sync_spacetrack import main as sync_once

LOCK_ID = 7_318_420_261
RETRY_DELAYS_SECONDS = (300, 1_800, 7_200)


def main() -> None:
    interval_hours = settings.spacetrack_poll_interval_hours
    interval_seconds = interval_hours * 60 * 60
    print(f"Space-Track polling worker started; interval={interval_hours}h", flush=True)

    while True:
        for retry_delay in (0, *RETRY_DELAYS_SECONDS):
            if retry_delay:
                print(f"Retrying Space-Track sync in {retry_delay // 60} minutes", flush=True)
                time.sleep(retry_delay)
            try:
                with engine.connect() as lock_connection:
                    acquired = lock_connection.scalar(
                        text("SELECT pg_try_advisory_lock(:lock_id)"), {"lock_id": LOCK_ID}
                    )
                    if not acquired:
                        print("Another Space-Track polling worker holds the database lock; skipping", flush=True)
                        break
                    try:
                        sync_once()
                    finally:
                        lock_connection.execute(
                            text("SELECT pg_advisory_unlock(:lock_id)"), {"lock_id": LOCK_ID}
                        )
                break
            except Exception as exc:
                print(f"Space-Track polling failed: {exc}", flush=True)
        time.sleep(interval_seconds)


if __name__ == "__main__":
    main()
