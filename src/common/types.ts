// Common types used throughout the application
export * from './types/scamDetection';

export enum Platform {
  ALIEXPRESS = 'aliexpress',
  TEMU = 'temu',
  DHGATE = 'dhgate',
  UNKNOWN = 'unknown'
}

export interface Price {
  current: number;
  original?: number;
  currency: string;
  discount?: number; // Percentage discount
  market?: number; // Average market price for similar products
}

export interface Seller {
  id: string;
  name?: string;
  rating?: number;
  totalSales?: number;
  reviewCount?: number;
  joinDate?: Date;
  accountAgeDays?: number;
  positiveFeedbackPercent?: number;
  followers?: number;
  listingCount?: number;
  responseRate?: number;
  disputeRate?: number;
}

export interface ExtractedReview {
  text: string;
  rating?: number;
  dateText?: string;
  verified?: boolean;
}

export interface ExtractedImageMeta {
  src: string;
  width?: number;
  height?: number;
  alt?: string;
}

export interface PageRiskSignals {
  hasCountdownTimer?: boolean;
  hasUrgencyBanner?: boolean;
  gimmicksHiddenCount?: number;
}

export interface SearchCatalogItem {
  id: string;
  title: string;
  platform: Platform;
  price: number;
  originalPrice?: number;
  shippingCost?: number;
  currency: string;
  rating?: number;
  reviewCount?: number;
  orderCount?: number;
  imageUrl?: string;
  url?: string;
  sellerName?: string;
  sellerId?: string;
  queryTag?: string;
  harvestedAt: string;
  isGimmickPromo?: boolean;
}

export interface RealCartExtractedItem {
  id: string;
  title: string;
  platform: Platform;
  unitPrice: number;
  quantity: number;
  shippingCost?: number;
  variant?: string;
  currency?: string;
  imageUrl?: string;
  url?: string;
  sellerName?: string;
}

export interface Product {
  id: string;
  title: string;
  description?: string;
  price: Price;
  shippingCost?: number;
  shippingText?: string;
  images?: string[];
  imageMetadata?: ExtractedImageMeta[];
  extractedReviews?: ExtractedReview[];
  orderCount?: number;
  variantPrices?: number[];
  pageSignals?: PageRiskSignals;
  url?: string;
  platform: Platform;
  seller?: Seller;
  rating?: number;
  reviewCount?: number;
  categoryId?: string;
  brand?: string;
  specifications?: Record<string, string | number>;
}

// Platform Configuration (per-marketplace selectors and endpoints).
// This is the single definition; common/types/index.ts re-exports it.
export interface PlatformConfig {
  name: Platform;
  baseUrl: string;
  selectors: {
    price: string;
    title: string;
    seller: string;
    shipping: string;
    description: string;
    specifications: string;
  };
  apiEndpoints?: {
    search?: string;
    product?: string;
    seller?: string;
  };
}

export interface Category {
  id: string;
  name: string;
  parentId?: string;
  level: number;
}

export interface User {
  id: string;
  name?: string;
  email?: string;
  preferences?: Record<string, any>;
}

export interface Review {
  id: string;
  productId: string;
  userId: string;
  rating: number;
  text?: string;
  date: Date;
  helpful?: number;
  verified?: boolean;
}

export interface SearchFilters {
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  categories?: string[];
  sortBy?: 'price' | 'rating' | 'relevance';
  sortOrder?: 'asc' | 'desc';
}
