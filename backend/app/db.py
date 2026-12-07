"""SQLite access helpers.

The database is built by the pipeline and is read-only at runtime, so every
request opens a cheap read-only connection. All user input reaches SQL through
bound parameters, never string formatting.
"""
from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Sequence, Tuple

ROOT = Path(__file__).resolve().parents[2]
DB_PATH = Path(os.environ.get("CIP_DB_PATH", ROOT / "data" / "processed" / "cip.sqlite"))


class DatabaseMissing(RuntimeError):
    pass


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    if not DB_PATH.exists():
        raise DatabaseMissing(f"Database not found at {DB_PATH}. Run `python -m pipeline.build_all --download`.")
    con = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True, check_same_thread=False)
    con.row_factory = sqlite3.Row
    try:
        yield con
    finally:
        con.close()


def query(sql: str, params: Sequence[Any] = ()) -> List[Dict[str, Any]]:
    with connect() as con:
        return [dict(r) for r in con.execute(sql, params).fetchall()]


def query_one(sql: str, params: Sequence[Any] = ()) -> Optional[Dict[str, Any]]:
    rows = query(sql, params)
    return rows[0] if rows else None


@lru_cache(maxsize=32)
def artifact(name: str) -> Any:
    row = query_one("SELECT json FROM artifacts WHERE name = ?", (name,))
    if row is None:
        raise KeyError(name)
    return json.loads(row["json"])


def customer_filter_sql(gender: Optional[str] = None, age_band: Optional[str] = None,
                        income_band: Optional[str] = None, segment: Optional[str] = None,
                        cohort_year: Optional[int] = None, risk_tier: Optional[str] = None,
                        alias_c: str = "c", alias_f: str = "f") -> Tuple[str, List[Any]]:
    """Return a WHERE fragment (starting with ' AND' or empty) and its parameters."""
    clauses, params = [], []
    for col, val, alias in [("gender", gender, alias_c), ("age_band", age_band, alias_c),
                            ("income_band", income_band, alias_c), ("cohort_year", cohort_year, alias_c),
                            ("segment", segment, alias_f), ("risk_tier", risk_tier, alias_f)]:
        if val not in (None, "", "all"):
            clauses.append(f"{alias}.{col} = ?")
            params.append(val)
    return ("".join(f" AND {c}" for c in clauses), params)
