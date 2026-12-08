from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from time import perf_counter
from urllib.parse import urlsplit
import logging

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from auth import router as auth
from database import engine, initialize
from schemas import MetricsOut, ServiceStatus
from workspace import router as workspace
from notebook import router as notebook

FRONTEND = Path(__file__).resolve().parent / "frontend"
logger = logging.getLogger("uvicorn.error")
metrics_lock = Lock()
metrics = {"requests": 0, "errors": 0, "seconds": 0.0}


@asynccontextmanager
async def lifespan(_app):
    initialize()
    yield


app = FastAPI(
    title="Timeline", version="1.1.0",
    description="Редактор вселенных, хронологии и связей. Вход создаёт сессию в cookie.",
    lifespan=lifespan,
)
app.include_router(auth)
app.include_router(workspace)
app.include_router(notebook)
app.mount("/static", StaticFiles(directory=FRONTEND), name="static")


@app.middleware("http")
async def protect_and_measure(request: Request, call_next):
    started = perf_counter()
    status = 500
    path = request.url.path
    try:
        origin = request.headers.get("origin")
        if request.method in {"POST", "PUT", "DELETE"} and origin and (
            urlsplit(origin).netloc.lower() != request.headers.get("host", "").lower()
        ):
            response = JSONResponse({"detail": "Запрос с другого сайта отклонён."}, status_code=403)
        else:
            response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        if path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        is_share = path.startswith(("/share/", "/api/share/"))
        if is_share:
            response.headers["Referrer-Policy"] = "no-referrer"
            response.headers["X-Robots-Tag"] = "noindex, nofollow"
            response.headers["Cache-Control"] = "no-store"
        if path == "/" or path.startswith(("/universe/", "/share/")):
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; "
                "img-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
            )
        status = response.status_code
        return response
    finally:
        if path.startswith("/api/"):
            elapsed = perf_counter() - started
            with metrics_lock:
                metrics["requests"] += 1
                metrics["errors"] += int(status >= 500)
                metrics["seconds"] += elapsed
            route = request.scope.get("route")
            logger.info(
                "api method=%s route=%s status=%d duration_ms=%.1f",
                request.method, getattr(route, "path", "(unmatched)"), status, elapsed * 1000,
            )


@app.get("/healthz", response_model=ServiceStatus, tags=["Эксплуатация"])
def health():
    return {"status": "ok"}


@app.get("/readyz", response_model=ServiceStatus, tags=["Эксплуатация"])
def ready():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError as error:
        raise HTTPException(503, "База данных недоступна.") from error
    return {"status": "ready"}


@app.get("/metrics", response_model=MetricsOut, tags=["Эксплуатация"])
def service_metrics():
    with metrics_lock:
        return {
            "requests": metrics["requests"],
            "errors": metrics["errors"],
            "average_ms": round(metrics["seconds"] * 1000 / max(metrics["requests"], 1), 2),
        }


@app.get("/", include_in_schema=False)
@app.get("/universe/{universe_id}/timeline", include_in_schema=False)
@app.get("/universe/{universe_id}/relations", include_in_schema=False)
@app.get("/universe/{universe_id}/settings", include_in_schema=False)
@app.get("/universe/{universe_id}/event/{item_id}", include_in_schema=False)
@app.get("/universe/{universe_id}/character/{item_id}", include_in_schema=False)
@app.get("/share/{token}", include_in_schema=False)
def frontend():
    return FileResponse(FRONTEND / "index.html")
