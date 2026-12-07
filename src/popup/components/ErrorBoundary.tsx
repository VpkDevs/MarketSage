import React from 'react';
import styles from '../styles/App.module.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Top-level React error boundary so unexpected rendering errors never leave
 * a buyer staring at a blank white extension popup.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected display error occurred.'
    };
  }

  componentDidCatch(error: Error): void {
    console.error('MarketSage UI ErrorBoundary caught error:', error);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className={styles.container} role="alert">
          <div className={styles.section}>
            <div className={styles.error}>
              <h2>Something went wrong</h2>
              <p>
                MarketSage hit an unexpected issue displaying this screen. Your saved
                items and settings are still safe on this device.
              </p>
              {this.state.message && (
                <p className={styles.metricNote}>{this.state.message}</p>
              )}
              <button
                type="button"
                className={styles.retryButton}
                onClick={this.handleReset}
              >
                Reload View
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
