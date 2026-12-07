"""FastAPI application entry point.

Run locally from the repository root:

    uvicorn backend.app.main:app --reload --port 8000

If ``frontend/dist`` exists (after ``npm run build``), the API also serves the
built frontend, so the whole platform can be deployed as one service.
"""
from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .db import DB_PATH, DatabaseMissing, artifact
from .routers import analytics, budget, customers, exports, overview

app = FastAPI(
    title="Customer Intelligence & Revenue Growth Platform API",
    description="Independent case study on public, simulated Starbucks rewards data and UCI Online Retail II. "
                "Not affiliated with Starbucks Corporation.",
    version="1.0.0",
)

origins = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"], allow_headers=["*"])
app.add_middleware(GZipMiddleware, minimum_size=1000)


@app.exception_handler(DatabaseMissing)
async def db_missing(_: Request, exc: DatabaseMissing):
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.exception_handler(KeyError)
async def artifact_missing(_: Request, exc: KeyError):
    return JSONResponse(status_code=503, content={"detail": f"Pipeline output missing: {exc}. Rebuild the database."})


@app.get("/api/health")
def health():
    ok = DB_PATH.exists()
    built = artifact("meta")["built_at"] if ok else None
    return {"status": "ok" if ok else "database_missing", "database_built_at": built}


for r in (overview.router, customers.router, analytics.router, budget.router, exports.router):
    app.include_router(r)

DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        target = DIST / path
        if path and target.is_file() and DIST in target.resolve().parents:
            return FileResponse(target)
        return FileResponse(DIST / "index.html")
