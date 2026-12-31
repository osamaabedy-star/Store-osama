/**
 * Static preview covers.
 *
 * Covers used to come only from /api/preview-image, which reads Firestore for every
 * cold request. When the free daily Firestore read quota runs out, the function
 * answers 503 and every cover on the storefront turns into a broken image even though
 * the catalog itself is static. scripts/capture-covers.py exports page 1 of every
 * published note into public/catalog/previews/ and writes public/catalog/previews.json,
 * so the home page renders covers with no Firestore read at all.
 */
type PreviewManifest = Record<string, string>;

let manifest: PreviewManifest | null = null;
let pending: Promise<PreviewManifest> | null = null;

export function loadStaticPreviews(): Promise<PreviewManifest> {
  if (manifest) return Promise.resolve(manifest);
  if (!pending) {
    pending = fetch('/catalog/previews.json', { cache: 'force-cache' })
      .then((res) => (res.ok ? res.json() : {}))
      .then((data: unknown) => {
        manifest = data && typeof data === 'object' ? (data as PreviewManifest) : {};
        return manifest;
      })
      .catch(() => {
        manifest = {};
        return manifest;
      });
  }
  return pending;
}

/** Path of the exported cover (small, for cards), when one was captured. */
export function staticCoverPath(
  noteId: string,
  current: PreviewManifest | null = manifest
): string | undefined {
  if (!current) return undefined;
  const cover = current[`${noteId}:cover`];
  if (typeof cover === 'string' && cover) return cover;
  return staticPreviewPath(noteId, 1, current);
}

/** Path of the exported static image for this note page, when one was captured. */
export function staticPreviewPath(
  noteId: string,
  page = 1,
  current: PreviewManifest | null = manifest
): string | undefined {
  if (!current) return undefined;
  const path = current[`${noteId}:${page}`];
  return typeof path === 'string' && path ? path : undefined;
}
