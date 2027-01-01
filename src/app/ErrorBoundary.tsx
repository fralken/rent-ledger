import { Component, type ReactNode } from 'react'
import { describeError } from '../ui/messages'

/** Keeps the navigation usable when a screen breaks. Give it a new key to try again. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null }

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="notice">
        <p>Questa pagina non si può mostrare. I dati già salvati sono al sicuro.</p>
        <p>{describeError(this.state.error)}</p>
        <a href="#/">Torna alla home</a>
      </div>
    )
  }
}
