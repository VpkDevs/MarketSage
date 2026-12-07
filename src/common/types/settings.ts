/**
 * Shared extension preference types, defaults, and calculator defaults.
 *
 * Kept separate from `src/background/background.ts` so the popup and content
 * bundles can import defaults without dragging the background service worker
 * or registering duplicate Chrome runtime listeners.
 */

export interface ExtensionSettings {
  autoAnalyze: boolean;
  notificationsEnabled: boolean;
  priceAlerts: boolean;
  securityAlerts: boolean;
  showPageBadge: boolean;
  blockGimmicks: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  autoAnalyze: true,
  notificationsEnabled: true,
  priceAlerts: true,
  securityAlerts: true,
  showPageBadge: true,
  blockGimmicks: true
};

export type SellerTrustFlag = 'trusted' | 'blocked';

export interface SellerFlagRecord {
  sellerId: string;
  sellerName: string;
  platform: string;
  status: SellerTrustFlag;
  note?: string;
  updatedAt: string;
}

export interface SourcingDefaults {
  channelId: string;
  dutyPercent: number;
  purchaseTaxPercent: number;
  packagingPerUnit: number;
  outboundShippingPerUnit: number;
  targetMarginPercent: number;
}

export const DEFAULT_SOURCING_DEFAULTS: SourcingDefaults = {
  channelId: 'fb_local',
  dutyPercent: 0,
  purchaseTaxPercent: 0,
  packagingPerUnit: 0.5,
  outboundShippingPerUnit: 0,
  targetMarginPercent: 35
};
