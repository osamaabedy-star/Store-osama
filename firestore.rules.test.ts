/**
 * Security Rules Specification Verification Tests (Dirty Dozen)
 * Documents the expected PERMISSION_DENIED outcomes for adversarial payloads.
 */
export const dirtyDozenCases = [
  { name: 'Unauthenticated read of noteSecrets', path: '/noteSecrets/note_1', operation: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin list of noteSecrets', path: '/noteSecrets', operation: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email spoofing admin on notes create', path: '/notes/note_1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Public list of unpublished draft notes', path: '/notes', operation: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field injection on notes', path: '/notes/note_1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Oversized ID poisoning (>128 chars)', path: `/notes/${'a'.repeat(200)}`, operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Client-forged createdAt timestamp', path: '/notes/note_1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Spoofed ownerUid on create', path: '/notes/note_1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Mutating immutable ownerUid on update', path: '/notes/note_1', operation: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Preview page beyond 7-page cap (pageNumber: 8)', path: '/notes/note_1/previewPages/page_8', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Invalid WhatsApp format in storeSettings', path: '/storeSettings/main', operation: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin modifying storeSettings', path: '/storeSettings/main', operation: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin list of downloadCodes', path: '/downloadCodes', operation: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Unauthenticated get of active downloadCode', path: '/downloadCodes/K7M9P4X2', operation: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Client update of downloadCode revocation', path: '/downloadCodes/K7M9P4X2', operation: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin read/list of noteStats', path: '/noteStats/note_1', operation: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Forged downloadCount jump (+100) on noteStats', path: '/noteStats/note_1', operation: 'update', expected: 'PERMISSION_DENIED' }
] as const;
