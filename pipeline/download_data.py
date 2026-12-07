"""Download the public source datasets into data/raw/.

Raw data is not committed to the repository. Run:

    python -m pipeline.download_data

Sources
-------
* Starbucks rewards-app offer data (simulated by Starbucks for the Udacity Data
  Scientist Nanodegree capstone). The original folder has been removed from
  udacity/DSND_Term2, so we fetch an unmodified public mirror and verify the
  canonical row counts (10 offers, 17,000 profiles, 306,534 events).
* UCI Online Retail II (Chen, 2019), CC BY 4.0,
  https://archive.ics.uci.edu/dataset/502/online+retail+ii
"""
from __future__ import annotations

import io
import json
import sys
import urllib.request
import zipfile

from .config import RETAIL_DIR, STARBUCKS_DIR

STARBUCKS_MIRROR = "https://raw.githubusercontent.com/seifip/starbucks-customer-segmentation/master/data/"
STARBUCKS_FILES = {"portfolio.json": 10, "profile.json": 17_000, "transcript.json": 306_534}
RETAIL_URL = "https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip"


def _fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "cip-data-downloader"})
    with urllib.request.urlopen(req, timeout=120) as resp:  # noqa: S310 - fixed public URLs
        return resp.read()


def download_starbucks(force: bool = False) -> None:
    STARBUCKS_DIR.mkdir(parents=True, exist_ok=True)
    for name, expected_rows in STARBUCKS_FILES.items():
        path = STARBUCKS_DIR / name
        if path.exists() and not force:
            print(f"  exists: {path.name}")
            continue
        print(f"  downloading {name} ...")
        data = _fetch(STARBUCKS_MIRROR + name)
        rows = [line for line in data.decode("utf-8").splitlines() if line.strip()]
        json.loads(rows[0])  # sanity: valid JSON lines
        if len(rows) != expected_rows:
            raise RuntimeError(f"{name}: expected {expected_rows} rows, got {len(rows)}")
        path.write_bytes(data)


def download_retail(force: bool = False) -> None:
    RETAIL_DIR.mkdir(parents=True, exist_ok=True)
    path = RETAIL_DIR / "online_retail_II.xlsx"
    if path.exists() and not force:
        print(f"  exists: {path.name}")
        return
    print("  downloading UCI Online Retail II (~45 MB) ...")
    with zipfile.ZipFile(io.BytesIO(_fetch(RETAIL_URL))) as zf:
        zf.extract("online_retail_II.xlsx", RETAIL_DIR)


def main() -> None:
    force = "--force" in sys.argv
    print("Starbucks offer dataset")
    download_starbucks(force)
    print("UCI Online Retail II")
    download_retail(force)
    print("Done.")


if __name__ == "__main__":
    main()
