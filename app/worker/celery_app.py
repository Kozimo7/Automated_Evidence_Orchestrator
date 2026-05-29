"""
Celery application instance.

Broker and result backend both point to the local Redis instance.
Task modules are auto-imported so workers discover them on startup.
"""

from celery import Celery

from app.core.config import get_settings

settings = get_settings()

celery_app = Celery(
    "evidence_orchestrator",
    broker=settings.REDIS_URL,
    backend=settings.REDIS_URL,
)

celery_app.conf.update(
    # Serialisation
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],

    # Timezone
    timezone="UTC",
    enable_utc=True,

    # Tracking
    task_track_started=True,

    # Auto-discover tasks in each module
    # Add future modules here: "app.extraction.tasks", etc.
    imports=[
        "app.ingestion.tasks",
    ],
)
