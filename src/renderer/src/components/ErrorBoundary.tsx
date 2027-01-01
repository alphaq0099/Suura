import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Last-resort boundary around the renderer tree so an unexpected render error
 * shows a recoverable screen instead of a blank Electron window.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep this visible in DevTools even if the IPC bridge itself failed.
    console.error('Suura renderer crashed', error, info.componentStack)
  }

  private handleReload = (): void => {
    window.location.reload()
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="boot-screen" role="alert">
        <h1>Suura</h1>
        <p>Something went wrong while drawing the player.</p>
        <p>{this.state.error.message}</p>
        <button type="button" onClick={this.handleReload}>
          Reload
        </button>
      </div>
    )
  }
}
