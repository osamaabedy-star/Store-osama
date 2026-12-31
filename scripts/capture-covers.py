#!/usr/bin/env python3
"""Export note covers and preview pages into public/catalog/previews/.

The storefront catalog is static (scripts/capture-catalog.mjs), but cover images and
the flipbook preview pages used to be served only by /api/preview-image, which reads
Firestore on every cold request. When the free daily read quota runs out that function
answers 503 and every cover on the home page breaks. This script copies the images out
of Firestore once and stores them in the repo, so browsing the store needs no Firestore
read at all.

Per published note it writes:
  public/catalog/previews/<noteId>-cover.jpg    page 1, small, for the catalog cards
  public/catalog/previews/<noteId>-p<N>.jpg     preview pages 1..7, readable size

and public/catalog/previews.json, which maps "<noteId>:cover" and "<noteId>:<page>"
to those files. The app reads the static file first and falls back to
/api/preview-image for anything that was never exported (a note published after the
last run).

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

MAX_PREVIEW_PAGES = 7
COVER_WIDTH = 520
PAGE_WIDTH = 1000
JPEG_QUALITY = 76


def load_config() -> dict:
    with open(CONFIG_PATH, encoding="utf-8") as handle:
        return json.load(handle)


def quota_error(body: str) -> bool:
    lowered = body.lower()
    return "resource_exhausted" in lowered or "quota" in lowered


def api_get(url: str) -> dict | None:
    try:
        with urllib.request.urlopen(url, timeout=30) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", "replace")[:400]
        if error.code == 429 or quota_error(body):
            raise SystemExit(
                "Firestore refused the request: daily read quota is exhausted. "
                "Run this again after the quota resets (midnight Pacific time).\n" + body
            )
        if error.code == 404:
            return None
        raise SystemExit(f"Firestore HTTP {error.code}: {body}")


def published_notes(base: str, api_key: str) -> list[tuple[str, int]]:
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
        if error.code == 429 or quota_error(body):
            raise SystemExit(
                "Firestore refused the query: daily read quota is exhausted. "
                "Run this again after the quota resets (midnight Pacific time).\n" + body
            )
        raise SystemExit(f"Firestore query failed: HTTP {error.code} {body}")

    notes: list[tuple[str, int]] = []
    for row in rows:
        document = row.get("document")
        if not document:
            continue
        note_id = document["name"].rsplit("/", 1)[-1]
        raw_pages = (
            document.get("fields", {})
            .get("previewCount", {})
            .get("integerValue")
        )
        try:
            pages = int(raw_pages)
        except (TypeError, ValueError):
            pages = MAX_PREVIEW_PAGES
        notes.append((note_id, max(1, min(pages, MAX_PREVIEW_PAGES))))
    return notes


def render_jpeg(data_url: str, max_width: int) -> bytes | None:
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
    if image.width > max_width:
        height = round(image.height * max_width / image.width)
        image = image.resize((max_width, height), Image.LANCZOS)
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=JPEG_QUALITY, optimize=True, progressive=True)
    return buffer.getvalue()


def write_if_changed(path: str, payload: bytes) -> bool:
    if os.path.exists(path):
        with open(path, "rb") as handle:
            if handle.read() == payload:
                return False
    with open(path, "wb") as handle:
        handle.write(payload)
    return True


def main() -> None:
    config = load_config()
    base = (
        f"https://firestore.googleapis.com/v1/projects/{config['projectId']}"
        f"/databases/{config['firestoreDatabaseId']}"
    )
    api_key = config["apiKey"]

    notes = published_notes(base, api_key)
    print(f"published notes: {len(notes)}")
    os.makedirs(OUT_DIR, exist_ok=True)

    manifest: dict[str, str] = {}
    written = 0
    unchanged = 0
    missing: list[str] = []

    for note_id, page_count in notes:
        for page_number in range(1, page_count + 1):
            doc = api_get(
                f"{base}/documents/notes/{note_id}/previewPages/page_{page_number}?key={api_key}"
            )
            data_url = None
            if doc:
                data_url = doc.get("fields", {}).get("imageDataUrl", {}).get("stringValue")
            if not data_url:
                missing.append(f"{note_id}#{page_number}")
                continue

            page_bytes = render_jpeg(data_url, PAGE_WIDTH)
            if page_bytes is None:
                missing.append(f"{note_id}#{page_number}")
                continue
            page_file = f"{note_id}-p{page_number}.jpg"
            if write_if_changed(os.path.join(OUT_DIR, page_file), page_bytes):
                written += 1
            else:
                unchanged += 1
            manifest[f"{note_id}:{page_number}"] = f"/catalog/previews/{page_file}"

            if page_number == 1:
                cover_bytes = render_jpeg(data_url, COVER_WIDTH)
                if cover_bytes is not None:
                    cover_file = f"{note_id}-cover.jpg"
                    if write_if_changed(os.path.join(OUT_DIR, cover_file), cover_bytes):
                        written += 1
                    else:
                        unchanged += 1
                    manifest[f"{note_id}:cover"] = f"/catalog/previews/{cover_file}"
        print(f"  {note_id}: {page_count} page(s)")

    with open(MANIFEST_PATH, "w", encoding="utf-8") as handle:
        json.dump(dict(sorted(manifest.items())), handle, indent=1)
        handle.write("\n")

    files = os.listdir(OUT_DIR)
    total_bytes = sum(os.path.getsize(os.path.join(OUT_DIR, name)) for name in files)
    print(
        f"manifest entries: {len(manifest)} · files: {len(files)} · written: {written} "
        f"· unchanged: {unchanged} · total size: {total_bytes / 1024 / 1024:.2f} MB"
    )
    if missing:
        print(f"missing images ({len(missing)}): {', '.join(missing[:20])}")
        print("those keep using /api/preview-image")


if __name__ == "__main__":
    sys.exit(main())
