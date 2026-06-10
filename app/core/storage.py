"""
Storage abstraction layer.

Provides a unified interface for file storage, with two concrete
implementations:

    - LocalStorageBackend  — writes to the local filesystem (dev/POC)
    - S3StorageBackend     — writes to an Amazon S3 bucket (production)

The active backend is selected via the ``STORAGE_BACKEND`` setting
(``"local"`` or ``"s3"``).
"""

import logging
from abc import ABC, abstractmethod
from functools import lru_cache
from pathlib import Path

logger = logging.getLogger(__name__)


class StorageBackend(ABC):
    """Interface that every storage backend must implement."""

    @abstractmethod
    def upload(self, data: bytes, key: str) -> str:
        """Persist raw bytes under *key* and return the storage reference.

        For local storage the reference is a filesystem path.
        For S3 it is the S3 object key.
        """
        ...

    @abstractmethod
    def download(self, key: str) -> bytes:
        """Retrieve the raw bytes stored at *key*."""
        ...

    @abstractmethod
    def get_url(self, key: str) -> str:
        """Return a human-readable URL or path for *key*."""
        ...

    @abstractmethod
    def delete(self, key: str) -> None:
        """Delete the file stored at *key*."""
        ...

    @abstractmethod
    def delete_all(self) -> None:
        """Wipe all files from the storage backend."""
        ...


# ── Local filesystem backend ────────────────────────────────────────


class LocalStorageBackend(StorageBackend):
    """Stores files on the local filesystem (original POC behaviour)."""

    def __init__(self, base_dir: str) -> None:
        self._base = Path(base_dir)

    def upload(self, data: bytes, key: str) -> str:
        path = self._base / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        logger.info("LocalStorage — saved %d bytes → %s", len(data), path)
        return str(path)

    def download(self, key: str) -> bytes:
        path = self._base / key
        return path.read_bytes()

    def get_url(self, key: str) -> str:
        return str(self._base / key)

    def delete(self, key: str) -> None:
        path = self._base / key
        try:
            path.unlink(missing_ok=True)
            logger.info("LocalStorage — deleted %s", path)
        except Exception as e:
            logger.error("LocalStorage — failed to delete %s: %s", path, e)

    def delete_all(self) -> None:
        import shutil
        try:
            for item in self._base.iterdir():
                if item.is_dir():
                    shutil.rmtree(item, ignore_errors=True)
                else:
                    item.unlink(missing_ok=True)
            logger.warning("LocalStorage — entirely WIPPED directory %s", self._base)
        except Exception as e:
            logger.error("LocalStorage — failed to wipe directory: %s", e)


# ── Amazon S3 backend ───────────────────────────────────────────────


class S3StorageBackend(StorageBackend):
    """Stores files in an Amazon S3 bucket."""

    def __init__(
        self,
        bucket: str,
        region: str,
        aws_access_key_id: str | None = None,
        aws_secret_access_key: str | None = None,
    ) -> None:
        import boto3

        self._bucket = bucket
        self._region = region
        self._client = boto3.client(
            "s3",
            region_name=region,
            aws_access_key_id=aws_access_key_id,
            aws_secret_access_key=aws_secret_access_key,
        )
        logger.info(
            "S3Storage — initialised for bucket=%s region=%s",
            bucket,
            region,
        )

    def upload(self, data: bytes, key: str) -> str:
        self._client.put_object(Bucket=self._bucket, Key=key, Body=data)
        logger.info(
            "S3Storage — uploaded %d bytes → s3://%s/%s",
            len(data),
            self._bucket,
            key,
        )
        return key

    def download(self, key: str) -> bytes:
        response = self._client.get_object(Bucket=self._bucket, Key=key)
        data = response["Body"].read()
        logger.info(
            "S3Storage — downloaded %d bytes ← s3://%s/%s",
            len(data),
            self._bucket,
            key,
        )
        return data

    def get_url(self, key: str) -> str:
        return f"s3://{self._bucket}/{key}"

    def delete(self, key: str) -> None:
        try:
            self._client.delete_object(Bucket=self._bucket, Key=key)
            logger.info("S3Storage — deleted s3://%s/%s", self._bucket, key)
        except Exception as e:
            logger.error("S3Storage — failed to delete s3://%s/%s: %s", self._bucket, key, e)

    def delete_all(self) -> None:
        try:
            paginator = self._client.get_paginator("list_objects_v2")
            for page in paginator.paginate(Bucket=self._bucket):
                if "Contents" in page:
                    objects = [{"Key": obj["Key"]} for obj in page["Contents"]]
                    self._client.delete_objects(Bucket=self._bucket, Delete={"Objects": objects})
            logger.warning("S3Storage — entirely WIPPED bucket s3://%s", self._bucket)
        except Exception as e:
            logger.error("S3Storage — failed to wipe bucket s3://%s: %s", self._bucket, e)


# ── Factory ─────────────────────────────────────────────────────────


@lru_cache
def get_storage_backend() -> StorageBackend:
    """Return the storage backend configured via ``STORAGE_BACKEND``."""
    from app.core.config import get_settings

    settings = get_settings()

    if settings.STORAGE_BACKEND == "s3":
        return S3StorageBackend(
            bucket=settings.S3_BUCKET_NAME,
            region=settings.AWS_REGION,
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
        )

    # Default: local filesystem
    return LocalStorageBackend(base_dir=settings.UPLOAD_DIR)
