import type { StudyNote } from '../types';

// Sample products are intentionally empty: the store must never render stand-in
// products a student could try to order. When the catalog cannot be read, the
// storefront shows an empty state instead.
export const SAMPLE_NOTES: StudyNote[] = [];
