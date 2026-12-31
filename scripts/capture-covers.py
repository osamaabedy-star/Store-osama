#!/usr/bin/env python3
"""Export page 1 of every published note into public/catalog/previews/.

The storefront catalog is static (scripts/capture-catalog.mjs), but covers used to be
served only by /api/preview-image, which reads Firestore on every cold request. When
the free daily read quota runs out that function answers 503 and every cover on the
home page breaks. This script copies the cover image out of Firestore once and stores
it in the repo, so the home page needs no Firestore read at all.

Usage: python3 scripts/capture-covers.py
"""
from __future__ import annotations

import base64
import io
import json
import os
import sys
import urllib.error
import urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG_PATH = os.path.join(ROOT, "firebase-applet-config.json")
OUT_DIR = os.path.join(ROOT, "public", "catalog", "previews")
MANIFEST_PATH = os.path.join(ROOT, "public", "catalog", "previews.json")

MAX_WIDTH = 520
JPEG_QUALITY = 76


def load_config() -> dict:
    with open(CONFIG_PATH, encoding="utf-8") as handle:
        return json.load(handle)


def api_get(url: str) -> dict | None:
    try:
        with urllib.request.urlopen(url, timeout=30) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", "replace")[:400]
        if error.code == 429 or "RESOURCE_EXHAUSTED" in body or "quota" in body.lower():
            raise SystemExit(
                "Firestore refused the request: daily read quota is exhausted. "
                "Run this again after the quota resets (midnight Pacific time).\n" + body
            )
        if error.code == 404:
            return None
        raise SystemExit(f"Firestore HTTP {error.code}: {body}")


def published_note_ids(base: str, api_key: str) -> list[str]:
    query = {
        "structuredQuery": {
            "from": [{"collectionId": "notes"}],
            "where": {
                "fieldFilter": {
                    "field": {"fieldPath": "isPublished"},
                    "op": "EQUAL",
                    "value": {"booleanValue": True},
                }
            },
            "limit": 500,
        }
    }
    request = urllib.request.Request(
        f"{base}/documents:runQuery?key={api_key}",
        data=json.dumps(query).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            rows = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", "replace")[:400]
        raise SystemExit(f"Firestore query failed: HTTP {error.code} {body}")
    ids = []
    for row in rows:
        document = row.get("document")
        if document:
            ids.append(document["name"].rsplit("/", 1)[-1])
    return ids


def cover_bytes(data_url: str) -> bytes | None:
    if not isinstance(data_url, str) or not data_url.startswith("data:image/"):
        return None
    header, _, payload = data_url.partition(",")
    if "base64" not in header:
        return None
    try:
        raw = base64.b64decode(payload)
    except Exception:
        return None
    if not raw:
        return None
    try:
        image = Image.open(io.BytesIO(raw))
    except Exception:
        return None
    if image.mode not in ("RGB", "L"):
        image = image.convert("RGB")
    if image.width > MAX_WIDTH:
        height = round(image.height * MAX_WIDTH / image.width)
        image = image.resize((MAX_WIDTH, height), Image.LANCZOS)
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=JPEG_QUALITY, optimize=True, progressive=True)
    return buffer.getvalue()


def main() -> None:
    config = load_config()
    base = (
        f"https://firestore.googleapis.com/v1/projects/{config['projectId']}"
        f"/databases/{config['firestoreDatabaseId']}"
    )
    api_key = config["apiKey"]

    note_ids = published_note_ids(base, api_key)
    print(f"published notes: {len(note_ids)}")
    os.makedirs(OUT_DIR, exist_ok=True)

    manifest: dict[str, str] = {}
    written = 0
    unchanged = 0
    missing: list[str] = []

    for note_id in note_ids:
        page = api_get(
            f"{base}/documents/notes/{note_id}/previewPages/page_1?key={api_key}"
        )
        data_url = None
        if page:
            data_url = (
                page.get("fields", {}).get("imageDataUrl", {}).get("stringValue")
            )
        image_bytes = cover_bytes(data_url) if data_url else None
        if image_bytes is None:
            missing.append(note_id)
            continue

        file_name = f"{note_id}.jpg"
        path = os.path.join(OUT_DIR, file_name)
        existing = None
        if os.path.exists(path):
            with open(path, "rb") as handle:
                existing = handle.read()
        if existing != image_bytes:
            with open(path, "wb") as handle:
                handle.write(image_bytes)
            written += 1
        else:
            unchanged += 1
        manifest[f"{note_id}:1"] = f"/catalog/previews/{file_name}"

    with open(MANIFEST_PATH, "w", encoding="utf-8") as handle:
        json.dump(dict(sorted(manifest.items())), handle, indent=1)
        handle.write("\n")

    total_bytes = sum(
        os.path.getsize(os.path.join(OUT_DIR, name)) for name in os.listdir(OUT_DIR)
    )
    print(
        f"covers in manifest: {len(manifest)} · written: {written} · unchanged: {unchanged} "
        f"· total size: {total_bytes / 1024 / 1024:.2f} MB"
    )
    if missing:
        print(f"notes without a page-1 cover ({len(missing)}): {', '.join(missing)}")
        print("those keep using /api/preview-image until a cover exists")


if __name__ == "__main__":
    sys.exit(main())
