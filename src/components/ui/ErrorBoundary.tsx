'use client'
import { Component, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  label?: string
}

interface State {
  hasError: boolean
  message: string
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message }
  }

  componentDidCatch(error: Error, info: { componentStack: string }) {
    console.error(`[ErrorBoundary] ${this.props.label ?? 'panel'}:`, error, info.componentStack)
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-line p-6 text-center">
        <p className="font-medium">Nie udało się wyświetlić panelu{this.props.label ? `: ${this.props.label}` : ''}</p>
        {this.state.message && <p className="max-w-full break-words text-xs text-muted">{this.state.message}</p>}
        <button type="button" onClick={() => this.setState({ hasError: false, message: '' })} className="btn">Spróbuj ponownie</button>
      </div>
    )
  }
}
