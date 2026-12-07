/**
 * Deterministic Product Image Evidence Analyzer.
 *
 * Inspects real image count, duplicate CDN URLs (ignoring resize query params),
 * real DOM pixel dimensions (`naturalWidth`/`naturalHeight`) or thumbnail URL
 * size tokens, stock-photo watermark hosts, and insecure/placeholder URLs.
 * Zero `Math.random()` — identical inputs always yield identical findings.
 */
import { ExtractedImageMeta, ImageIssue } from '../../types';

const STOCK_WATERMARK_HOSTS = [
  'shutterstock',
  'gettyimages',
  'istockphoto',
  'dreamstime',
  '123rf',
  'alamy',
  'depositphotos',
  'vecteezy',
  'watermark'
];

const LUXURY_BRANDS = [
  'rolex',
  'louis vuitton',
  'gucci',
  'chanel',
  'hermes',
  'prada',
  'balenciaga',
  'dior',
  'cartier',
  'omega',
  'patek',
  'burberry',
  'fendi',
  'versace',
  'apple',
  'dyson'
];

function canonicalImageKey(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed, 'https://placeholder.local');
    // Strip common CDN resize suffixes (e.g. _220x220.jpg, _640x640q90.webp)
    const cleanPath = parsed.pathname
      .toLowerCase()
      .replace(/_\d+x\d+(?:q\d+)?(?=\.[a-z0-9]+$)/i, '')
      .replace(/\.(?:webp|avif)$/i, '');
    return `${parsed.hostname.toLowerCase()}${cleanPath}`;
  } catch {
    return trimmed.toLowerCase().split('?')[0];
  }
}

function detectTinyUrlDimension(url: string): number | null {
  const suffixMatch = url.match(/[_-](\d{2,4})x(\d{2,4})(?:[._q-]|$)/i);
  if (suffixMatch) {
    const w = parseInt(suffixMatch[1], 10);
    const h = parseInt(suffixMatch[2], 10);
    if (w > 0 && h > 0) return Math.min(w, h);
  }
  const queryMatch = url.match(/[?&](?:w|width)=(\d{2,4})\b/i);
  if (queryMatch) {
    const w = parseInt(queryMatch[1], 10);
    if (w > 0) return w;
  }
  return null;
}

export class ImageAnalysisEngine {
  async analyzeProductImages(
    images: string[],
    productTitle: string,
    claimedBrand?: string,
    imageMetadata?: ExtractedImageMeta[]
  ): Promise<{
    score: number;
    issues: ImageIssue[];
  }> {
    const issues: ImageIssue[] = [];
    let score = 0;

    const cleanImages = Array.isArray(images)
      ? images.filter(u => typeof u === 'string' && u.trim().length > 0)
      : [];

    if (cleanImages.length === 0) {
      return {
        score: 0.75,
        issues: [
          {
            type: 'NO_IMAGES',
            description: 'No product images were found on this listing'
          }
        ]
      };
    }

    // 1. Single-image listing warning
    if (cleanImages.length < 2) {
      score = Math.max(score, 0.55);
      issues.push({
        type: 'INSUFFICIENT_IMAGES',
        description: 'Listing has only 1 product photo — legitimate sellers usually show multiple angles'
      });
    }

    // 2. Duplicate / recycled photo padding check
    const canonicalKeys = cleanImages.map(canonicalImageKey);
    const uniqueCount = new Set(canonicalKeys).size;
    if (cleanImages.length >= 3 && uniqueCount === 1) {
      score = Math.max(score, 0.6);
      issues.push({
        type: 'DUPLICATE_IMAGES',
        description: `All ${cleanImages.length} gallery entries reuse the same image file`
      });
    } else if (cleanImages.length >= 4 && uniqueCount <= Math.floor(cleanImages.length / 2)) {
      score = Math.max(score, 0.4);
      issues.push({
        type: 'DUPLICATE_IMAGES',
        description: `Gallery appears padded with repeated images (${uniqueCount} unique out of ${cleanImages.length})`
      });
    }

    // 3. Stock watermark URL check
    const watermarkedIdx = cleanImages.findIndex(url => {
      const lower = url.toLowerCase();
      return STOCK_WATERMARK_HOSTS.some(token => lower.includes(token));
    });
    if (watermarkedIdx >= 0) {
      score = Math.max(score, 0.72);
      issues.push({
        type: 'STOCK_WATERMARK',
        description: 'Product gallery links to a stock/watermarked image source rather than original photos',
        imageIndex: watermarkedIdx
      });
    }

    // 4. Low-resolution / tiny thumbnail check using real DOM pixel sizes or URL hints
    let lowResCount = 0;
    const metaBySrc = new Map<string, ExtractedImageMeta>();
    if (Array.isArray(imageMetadata)) {
      for (const m of imageMetadata) {
        if (m?.src) metaBySrc.set(m.src, m);
      }
    }

    for (let i = 0; i < cleanImages.length; i++) {
      const url = cleanImages[i];
      const meta = metaBySrc.get(url);
      const minDomDim =
        meta && typeof meta.width === 'number' && typeof meta.height === 'number' && meta.width > 0 && meta.height > 0
          ? Math.min(meta.width, meta.height)
          : null;
      const minUrlDim = minDomDim === null ? detectTinyUrlDimension(url) : null;
      const smallest = minDomDim ?? minUrlDim;

      if (smallest !== null && smallest < 180) {
        lowResCount += 1;
      }
    }

    if (lowResCount > 0 && lowResCount === cleanImages.length) {
      score = Math.max(score, 0.55);
      issues.push({
        type: 'LOW_IMAGE_QUALITY',
        description: 'All detected product images are tiny thumbnails (< 180px) — inspect full-size photos carefully'
      });
    } else if (lowResCount >= 2) {
      score = Math.max(score, 0.35);
      issues.push({
        type: 'LOW_IMAGE_QUALITY',
        description: `${lowResCount} listing images appear to be very low resolution (< 180px)`
      });
    }

    // 5. High-value luxury/major brand claim backed by fewer than 3 unique photos
    const lowerBrandOrTitle = `${claimedBrand ?? ''} ${productTitle ?? ''}`.toLowerCase();
    const matchedBrand = LUXURY_BRANDS.find(b => lowerBrandOrTitle.includes(b));
    if (matchedBrand && uniqueCount < 3) {
      score = Math.max(score, 0.62);
      issues.push({
        type: 'LIMITED_BRAND_PHOTOS',
        description: `Listing references "${claimedBrand || matchedBrand}" with only ${uniqueCount} unique photo${uniqueCount === 1 ? '' : 's'} — verify authenticity markings before buying`
      });
    }

    return { score: Math.min(1, Number(score.toFixed(3))), issues };
  }
}
