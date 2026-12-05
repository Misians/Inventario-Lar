import { Component, StrictMode } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, fontFamily: 'sans-serif', background: '#f2f6f9', color: '#0f1f2a' }}>
          <div style={{ maxWidth: 480, background: '#fff', border: '1px solid #dde7ee', borderRadius: 16, padding: 24 }}>
            <h2 style={{ margin: '0 0 8px' }}>Algo deu errado ao carregar a tela</h2>
            <p style={{ margin: '0 0 16px', color: '#3e5260', fontSize: 14 }}>{this.state.error.message}</p>
            <button type="button" onClick={() => window.location.reload()} style={{ padding: '10px 16px', borderRadius: 10, border: 0, background: '#0e6f91', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
              Recarregar página
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
