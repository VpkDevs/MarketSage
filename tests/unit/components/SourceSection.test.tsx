import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SourceSection } from '../../../src/popup/components/source/SourceSection';

describe('SourceSection — Profit Calculator & Unified Cart', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await chrome.storage.local.clear();
  });

  it('calculates profit live and switches channels', async () => {
    const user = userEvent.setup();
    render(<SourceSection isActive={true} />);

    expect(screen.getByText('Sourcing & Profit')).toBeInTheDocument();
    expect(screen.getByText('Profit Calc')).toBeInTheDocument();

    const channelSelect = screen.getByLabelText('Resale channel');
    await user.selectOptions(channelSelect, 'ebay_standard');

    expect(screen.getByText(/13\.25% \+ \$0\.30/)).toBeInTheDocument();
  });

  it('saves a calculated item into the unified cross-store cart and shows totals', async () => {
    const user = userEvent.setup();
    const onCount = jest.fn();
    render(
      <SourceSection
        isActive={true}
        seedProduct={{
          id: 'ali-99',
          title: 'Stainless Steel Tumbler',
          platform: 'aliexpress',
          unitPrice: 10,
          safetyScore: 88,
          url: 'https://www.aliexpress.com/item/99.html',
          nonce: 1
        }}
        onCartCountChange={onCount}
      />
    );

    await user.click(screen.getByRole('button', { name: '+ Save to Cart' }));

    await waitFor(() => {
      expect(screen.getByText('Saved to your cross-store cart.')).toBeInTheDocument();
    });
    expect(onCount).toHaveBeenCalledWith(1);

    await user.click(screen.getByRole('tab', { name: /Unified Cart \(1\)/ }));
    expect(screen.getByText('Stainless Steel Tumbler')).toBeInTheDocument();
    expect(screen.getByText('Safety 88')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Increase quantity' }));
    await waitFor(() => {
      const stepper = screen.getByLabelText('Quantity for Stainless Steel Tumbler');
      expect(within(stepper).getByText('2')).toBeInTheDocument();
      expect(screen.getAllByText('$20.00').length).toBeGreaterThan(0);
    });
  });

  it('compares all 8 channels and lets user click a row to switch channel', async () => {
    const user = userEvent.setup();
    render(<SourceSection isActive={true} />);

    await user.click(screen.getByRole('tab', { name: 'Compare 8' }));
    expect(screen.getByText(/Facebook Marketplace \(Local Cash\)/)).toBeInTheDocument();
    expect(screen.getByText('🏆 Best')).toBeInTheDocument();

    await user.click(screen.getByText(/Poshmark/));
    expect(screen.getByRole('tab', { name: 'Profit Calc' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByText(/\$2\.95 flat under \$15/)).toBeInTheDocument();
  });

  it('renders nothing when inactive', () => {
    const { container } = render(<SourceSection isActive={false} />);
    expect(container).toBeEmptyDOMElement();
  });
});
