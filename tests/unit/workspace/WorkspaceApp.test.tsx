import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WorkspaceApp } from '../../../src/workspace/WorkspaceApp';
import { Platform } from '../../../src/common/types';

const mockCollationReport = {
  visible: [
    {
      id: 't1',
      title: '40oz Insulated Tumbler',
      platform: Platform.TEMU,
      price: 8.4,
      shippingCost: 0,
      deliveredPrice: 8.4,
      currency: 'USD',
      rating: 4.7,
      safetyScore: 88,
      scamReasons: [],
      isObviousScam: false,
      isGimmickPromo: false,
      isBestDeal: true,
      bestDealReason: 'Lowest across 2 stores (save $3.60)',
      crossStorePeers: [
        {
          id: 'a1',
          platform: Platform.ALIEXPRESS,
          title: '40oz Insulated Tumbler Pro',
          deliveredPrice: 12,
          savingsDelta: -3.6
        }
      ],
      dealRankScore: 95
    }
  ],
  filteredScams: [
    {
      id: 's1',
      title: '16TB USB Drive WhatsApp Discount',
      platform: Platform.ALIEXPRESS,
      price: 11.99,
      shippingCost: 9.5,
      deliveredPrice: 21.49,
      currency: 'USD',
      safetyScore: 14,
      scamReasons: ['Impossible storage spec'],
      isObviousScam: true,
      isGimmickPromo: false,
      isBestDeal: false,
      crossStorePeers: [],
      dealRankScore: 10
    }
  ],
  filteredGimmicks: [
    {
      id: 'g1',
      title: 'Spin the wheel',
      platform: Platform.TEMU,
      price: 0.01,
      shippingCost: 0,
      deliveredPrice: 0.01,
      currency: 'USD',
      safetyScore: 30,
      scamReasons: [],
      isObviousScam: false,
      isGimmickPromo: true,
      isBestDeal: false,
      crossStorePeers: [],
      dealRankScore: 10
    }
  ],
  bestDeals: [],
  comparisonClusters: [
    {
      anchorTitle: '40oz Insulated Tumbler',
      cheapestPlatform: Platform.TEMU,
      cheapestDelivered: 8.4,
      priciestDelivered: 12,
      maxSavings: 3.6,
      listings: [
        {
          id: 't1',
          title: '40oz Insulated Tumbler',
          platform: Platform.TEMU,
          price: 8.4,
          shippingCost: 0,
          deliveredPrice: 8.4,
          currency: 'USD',
          safetyScore: 88,
          scamReasons: [],
          isObviousScam: false,
          isGimmickPromo: false,
          isBestDeal: true,
          crossStorePeers: [],
          dealRankScore: 95
        },
        {
          id: 'a1',
          title: '40oz Insulated Tumbler Pro',
          platform: Platform.ALIEXPRESS,
          price: 12,
          shippingCost: 0,
          deliveredPrice: 12,
          currency: 'USD',
          safetyScore: 82,
          scamReasons: [],
          isObviousScam: false,
          isGimmickPromo: false,
          isBestDeal: false,
          crossStorePeers: [],
          dealRankScore: 70
        }
      ]
    }
  ],
  totalScanned: 3,
  countsByPlatform: { temu: 1, aliexpress: 0, dhgate: 0 }
};

describe('WorkspaceApp — Unified Search, Calm Mode & Pseudo-Symlink Cart', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await chrome.storage.local.clear();
    (chrome.runtime.sendMessage as jest.Mock).mockImplementation(async (msg: any) => {
      if (msg.type === 'GET_COLLATED_SEARCH') {
        return { success: true, data: mockCollationReport };
      }
      if (msg.type === 'GET_GIMMICK_STATS') {
        return { success: true, data: { totalBlocked: 5 } };
      }
      return { success: true, data: {} };
    });
  });

  it('renders collated search results, scam/gimmick counters, and adds to Unified Cart', async () => {
    const user = userEvent.setup();
    render(<WorkspaceApp />);

    await waitFor(() => {
      expect(screen.getByText('1 obvious scams hidden')).toBeInTheDocument();
    });

    expect(screen.getByText('1 spin-wheel / cash-bait cards stripped')).toBeInTheDocument();
    expect(screen.getByText('5 on-page popups & timers blocked')).toBeInTheDocument();
    expect(screen.getByText('Save $3.60 on temu')).toBeInTheDocument();
    expect(screen.getAllByText('40oz Insulated Tumbler').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: '+ Unified Cart' }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Unified Cart \(1\)/ })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: /Unified Cart \(1\)/ }));
    expect(screen.getByText(/Guided Store Checkout/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Temu Cart/ })).toBeInTheDocument();
  });
});
