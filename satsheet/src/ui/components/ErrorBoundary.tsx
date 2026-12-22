import { Component, type ReactNode } from 'react';
import { AlertTriangle } from '../components/icons';

interface Props {
  children: ReactNode;
  label?: string;
  resetKey?: unknown;
}
interface State {
  error: Error | null;
}

/** Catches render errors in a page/panel so one broken module never blanks the app. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State {
    return { error };
  }
  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    const ni = /not implemented/i.test(this.state.error.message);
    return (
      <div className={ni ? 'notready' : 'error-box'} role="alert">
        <AlertTriangle size={15} />
        <div>
          <strong>{ni ? `${this.props.label ?? 'This panel'} is waiting for its calculation module.` : `${this.props.label ?? 'This panel'} hit an error.`}</strong>
          {!ni && <pre>{this.state.error.message}</pre>}
          {!ni && (
            <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => this.setState({ error: null })}>
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }
}
