import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  failed: boolean;
}

/** Last line of defence: a render crash shows a recoverable message, not a white page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Hook for an error-reporting service (e.g. Sentry) once one is chosen.
    console.error('Unhandled render error', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="surface-dark flex min-h-screen flex-col items-start justify-center gap-4 px-6">
        <div className="mx-auto max-w-lg">
          <h1 className="text-3xl">This page ran into a problem</h1>
          <p className="mt-3 text-mist-400">Nothing you entered has been lost on our side. Reload the page to continue.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex min-h-11 items-center rounded-control bg-gold px-5 text-sm font-semibold text-ink"
          >
            Reload the page
          </button>
        </div>
      </div>
    );
  }
}
