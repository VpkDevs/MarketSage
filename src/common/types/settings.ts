/**
 * Shared extension preference types and defaults.
 *
 * Kept separate from `src/background/background.ts` so the popup bundle can
 * import defaults without dragging the background service worker or
 * registering duplicate Chrome runtime listeners inside popup.js.
 */

export interface ExtensionSettings {
  autoAnalyze: boolean;
  notificationsEnabled: boolean;
  priceAlerts: boolean;
  securityAlerts: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  autoAnalyze: true,
  notificationsEnabled: true,
  priceAlerts: true,
  securityAlerts: true
};
