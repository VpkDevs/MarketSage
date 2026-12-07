import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../../src/popup/components/App';
import { ErrorBoundary } from '../../../src/popup/components/ErrorBoundary';
import { AI_SETTINGS_KEY } from '../../../src/background/services/protect/scamExplainer';

const Bomb: React.FC<{ explode: boolean }> = ({ explode }) => {
  if (explode) throw new Error('Simulated render failure');
  return <div>Recovered safely</div>;
};

describe('App shell, keyboard navigation, Settings & ErrorBoundary', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await chrome.storage.local.clear();
    (chrome.tabs.query as jest.Mock).mockResolvedValue([{ id: 1, url: 'https://www.temu.com/item' }]);
    (chrome.runtime.sendMessage as jest.Mock).mockResolvedValue({
      success: true,
      data: {
        product: {
          id: 'p1',
          title: 'Travel Bottle',
          platform: 'temu',
          price: { current: 14, currency: 'USD' },
          url: 'https://www.temu.com/item'
        },
        security: {
          riskScore: 86,
          sellerTrust: 90,
          warnings: [],
          breakdown: {
            scamCheck: 95,
            sellerTrust: 90,
            priceConsistency: 80,
            listingQuality: 75,
            verdict: 'strong'
          }
        },
        pricing: {
          currentPrice: 14,
          marketAverage: 14,
          marketSampleSize: 1,
          priceHistory: [{ price: 14, timestamp: '2026-12-01T00:00:00.000Z' }],
          valueScore: 1,
          trend: 'stable',
          recommendations: []
        },
        insights: [],
        historyCount: 1,
        results: [],
        totalCandidates: 0,
        mode: 'value',
        basis: 'Local only'
      }
    });
  });

  it('supports keyboard ArrowRight navigation across tabs and shows signal breakdown', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Signal Breakdown')).toBeInTheDocument();
    });

    const protectTab = screen.getByRole('tab', { name: /Protect/ });
    protectTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: /Insight/ })).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: /Source/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('persists Gemini API key, model selection, and alert toggles in Settings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Security Dashboard')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.type(screen.getByLabelText('Gemini API key'), 'my-byok-key');
    await user.selectOptions(screen.getByLabelText('Gemini model'), 'gemini-2.5-flash');
    await user.click(screen.getByRole('button', { name: 'Save key' }));

    const stored = await chrome.storage.local.get(AI_SETTINGS_KEY);
    expect(stored[AI_SETTINGS_KEY]).toEqual({
      geminiApiKey: 'my-byok-key',
      geminiModel: 'gemini-2.5-flash'
    });

    await user.click(screen.getByLabelText(/Auto-scan Temu/));
    const prefs = await chrome.storage.local.get('settings');
    expect(prefs.settings.autoAnalyze).toBe(false);
  });

  it('catches rendering exceptions cleanly in ErrorBoundary', () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Bomb explode={true} />
      </ErrorBoundary>
    );
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload View' })).toBeInTheDocument();
    errSpy.mockRestore();
  });
});
