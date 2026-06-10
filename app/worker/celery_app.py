"""
Celery application instance.

Broker and result backend both point to the local Redis instance.
Task modules are auto-imported so workers discover them on startup.
"""

import logging
import os
from celery import Celery
from celery.signals import setup_logging

from app.core.config import get_settings

settings = get_settings()

celery_app = Celery(
    "evidence_orchestrator",
    broker=settings.REDIS_URL,
    backend=settings.REDIS_URL,
)

celery_app.conf.update(
    # Broker Options
    broker_transport_options={
        'priority_steps': list(range(10)),
        'queue_order_strategy': 'priority',
    },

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
        "app.orchestration.tasks",
    ],
)

@setup_logging.connect
def config_loggers(*args, **kwargs):
    """Configure Celery to write logs to a shared file."""
    # Run the default Celery logging configuration
    from celery.app.log import TaskFormatter
    
    logger = logging.getLogger()
    
    # Ensure the storage directory exists
    log_file = "/app/storage/worker.log"
    os.makedirs(os.path.dirname(log_file), exist_ok=True)
    
    # File handler
    fh = logging.FileHandler(log_file)
    fh.setLevel(logging.INFO)
    
    # Simple formatter
    formatter = logging.Formatter("[%(asctime)s] %(levelname)s | %(name)s — %(message)s", datefmt="%H:%M:%S")
    fh.setFormatter(formatter)
    
    logger.addHandler(fh)
    logger.setLevel(logging.INFO)
