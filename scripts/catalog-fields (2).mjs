// Fields of storeSettings/main that are safe to publish in the static catalog.
// Both the full export (capture-catalog.mjs) and the scheduled refresh
// (sync-settings.mjs) read this list, so the two never drift apart.
export const SETTINGS_FIELDS = [
  'storeName', 'tagline', 'tiktokHandle', 'whatsappNumber',
  'currency', 'transferTitle', 'transferInstructions', 'transferAccountNumber',
  'transferAccountName', 'closedStages', 'closedGrades', 'closedStageMessage',
  'isStoreClosed', 'closedStoreMessage', 'closedSemesters', 'closedSubjects',
  'bundlePromoMode', 'tier2Percent', 'tier3Percent', 'tier4Percent',
  'flatBundlePercent', 'fullGradeBundlePercent', 'promoBannerEnabled', 'promoBannerText',
  'promoBannerStyle', 'hiddenAutoBundleGrades', 'appIconUrl', 'isQuizClosed',
  'closedQuizMessage', 'isSpeedReadingClosed', 'closedSpeedReadingMessage',
];
