import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProtectSection } from '../../../src/popup/components/protect/ProtectSection';
import { renderWithProviders } from '../../setup/utils/reactTestUtils';

describe('ProtectSection — explain in plain language', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (chrome.tabs.query as jest.Mock).mockResolvedValue([{ id: 1 }]);
    (chrome.runtime.sendMessage as jest.Mock).mockImplementation(async (message: any) => {
      if (message.type === 'ANALYZE_CURRENT_PAGE') {
        return {
          success: true,
          data: {
            product: { id: 'prod-1' },
            security: { riskScore: 42, warnings: ['Price is suspiciously low compared to history'], sellerTrust: 35 }
          }
        };
      }
      if (message.type === 'EXPLAIN_RISK') {
        return {
          success: true,
          data: {
            summary: 'MarketSage flagged one thing to look at before buying this item:',
            points: ['The price is far below what this kind of item normally sells for.'],
            source: 'fallback'
          }
        };
      }
      return { success: false, error: 'Unknown request type' };
    });
  });

  it('fetches and renders the explanation for the analyzed product', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProtectSection isActive={true} />);

    await waitFor(() => {
      expect(screen.getByText('Why this score?')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Explain in plain language' }));

    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'EXPLAIN_RISK',
      productId: 'prod-1'
    });

    await waitFor(() => {
      expect(
        screen.getByText(/MarketSage flagged one thing to look at/)
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/far below what this kind of item normally sells for/)).toBeInTheDocument();
    // The no-key built-in source is labeled, not passed off as AI
    expect(screen.getByText('Built-in explanation (no AI key set)')).toBeInTheDocument();
  });

  it('surfaces explicit coded BYOK error when a configured Gemini key fails', async () => {
    (chrome.runtime.sendMessage as jest.Mock).mockImplementation(async (message: any) => {
      if (message.type === 'ANALYZE_CURRENT_PAGE') {
        return {
          success: true,
          data: {
            product: { id: 'prod-1' },
            security: { riskScore: 42, warnings: ['Price is suspiciously low compared to history'], sellerTrust: 35 }
          }
        };
      }
      if (message.type === 'EXPLAIN_RISK') {
        return {
          success: true,
          data: {
            summary: 'MarketSage flagged one thing to look at before buying this item:',
            points: ['The price is far below what this kind of item normally sells for.'],
            source: 'fallback',
            errorCode: 'BYOK_INVALID_KEY',
            errorMessage: 'Gemini rejected your API key (HTTP 401). Verify your key in Settings.'
          }
        };
      }
      return { success: false, error: 'Unknown request type' };
    });

    const user = userEvent.setup();
    renderWithProviders(<ProtectSection isActive={true} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Explain in plain language' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Explain in plain language' }));

    await waitFor(() => {
      expect(screen.getByText(/BYOK_INVALID_KEY/)).toBeInTheDocument();
    });
    expect(screen.getByText(/Gemini rejected your API key/)).toBeInTheDocument();
  });

  it('routes Quick Check manual listing explanations through EXPLAIN_SIGNALS with coded BYOK errors', async () => {
    (chrome.runtime.sendMessage as jest.Mock).mockImplementation(async (message: any) => {
      if (message.type === 'ANALYZE_CURRENT_PAGE') {
        return { success: false, error: 'Receiving end does not exist' };
      }
      if (message.type === 'ANALYZE_MANUAL_LISTING') {
        return {
          success: true,
          data: {
            product: message.product,
            security: {
              riskScore: 18,
              sellerTrust: 40,
              warnings: ['Impossible storage capacity']
            }
          }
        };
      }
      if (message.type === 'EXPLAIN_SIGNALS') {
        return {
          success: true,
          data: {
            summary: 'MarketSage flagged one thing to look at before buying this item:',
            points: ['Cheap multi-terabyte USB drives are frequently spoofed.'],
            source: 'fallback',
            errorCode: 'BYOK_INVALID_KEY',
            errorMessage: 'Gemini rejected your API key (HTTP 401). Verify your key in Settings.'
          }
        };
      }
      return { success: false, error: 'Unknown request type' };
    });

    const user = userEvent.setup();
    renderWithProviders(<ProtectSection isActive={true} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Try Sample Scam' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Try Sample Scam' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Explain in plain language' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Explain in plain language' }));

    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'EXPLAIN_SIGNALS',
        signals: expect.objectContaining({
          warnings: ['Impossible storage capacity']
        })
      })
    );

    await waitFor(() => {
      expect(screen.getByText(/BYOK_INVALID_KEY/)).toBeInTheDocument();
    });
  });
});
