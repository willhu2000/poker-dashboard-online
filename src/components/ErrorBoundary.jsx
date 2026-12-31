import { Component } from 'react';
import { Icon } from './ui.jsx';

// Catches render-time errors in its subtree so one bad session/view can't blank
// out the whole app. Provide a `fallback(error, reset)` render prop, or use the
// default. Give it a `key` that changes on navigation so moving away clears it.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.reset = () => this.setState({ error: null });
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('ErrorBoundary caught an error:', error, info);
  }

  render() {
    if (this.state.error) {
      if (this.props.fallback) return this.props.fallback(this.state.error, this.reset);
      return (
        <div className="empty-state" role="alert">
          <Icon name="alert" />
          <h2 className="empty-title">Something went wrong</h2>
          <p className="empty-body error-detail">{String(this.state.error?.message || this.state.error)}</p>
          <div className="empty-actions">
            <button type="button" className="btn" onClick={this.reset}>
              <Icon name="refresh" />Try again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
