import { SearchAndCartExtractor } from '../../../src/content/services/searchExtractor';
import { Platform } from '../../../src/common/types';

describe('SearchAndCartExtractor', () => {
  let extractor: SearchAndCartExtractor;

  beforeEach(() => {
    delete (window as any).location;
    window.location = new URL('https://www.temu.com') as any;
    extractor = new SearchAndCartExtractor();
  });

  it('harvests search cards on Temu / AliExpress / DHgate search pages', () => {
    window.location = new URL('https://www.temu.com/search_result.html?search_key=tumbler') as any;
    document.body.innerHTML = `
      <div class="search-card-item" data-product-id="601099111">
        <a href="/40oz-tumbler-g-601099111.html" title="40oz Stainless Tumbler">40oz Stainless Tumbler</a>
        <span class="price">$8.99</span>
        <del>$19.99</del>
        <span class="shipping-info">Free shipping</span>
        <span class="rating" data-rating="4.7">4.7</span>
        <span class="sold">500+ sold</span>
      </div>
      <div class="search-card-item" data-product-id="promo-999">
        <a href="/promo-wheel.html">Spin the Wheel to Claim $100 Cash!</a>
        <span class="price">$0.01</span>
      </div>
    `;

    expect(extractor.isSearchPage()).toBe(true);
    expect(extractor.getSearchQueryFromUrl()).toBe('tumbler');

    const items = extractor.harvestSearchResults();
    expect(items).toHaveLength(2);
    expect(items[0].platform).toBe(Platform.TEMU);
    expect(items[0].price).toBe(8.99);
    expect(items[0].shippingCost).toBe(0);
    expect(items[0].isGimmickPromo).toBe(false);
    expect(items[1].isGimmickPromo).toBe(true);
  });

  it('extracts live items from real marketplace cart pages', () => {
    window.location = new URL('https://www.aliexpress.com/p/shoppingcart/index.html') as any;
    document.body.innerHTML = `
      <div class="cart-item" data-item-id="100500112233">
        <a href="/item/100500112233.html" class="item-title">Mechanical Keyboard Switches 70pcs</a>
        <span class="item-price">$14.50</span>
        <input type="number" name="qty" value="2" />
        <span class="sku-attr">Tactile 55g</span>
        <span class="store-name">KeySwitch Direct</span>
      </div>
    `;

    expect(extractor.isCartPage()).toBe(true);
    const extracted = extractor.extractCartPageItems();
    expect(extracted.platform).toBe(Platform.ALIEXPRESS);
    expect(extracted.items).toHaveLength(1);
    expect(extracted.items[0]).toMatchObject({
      id: '100500112233',
      unitPrice: 14.5,
      quantity: 2,
      variant: 'Tactile 55g',
      sellerName: 'KeySwitch Direct'
    });
  });
});
