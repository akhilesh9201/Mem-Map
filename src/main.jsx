import { Component } from "react";
import { createRoot } from "react-dom/client";
import "./App.css";
import App from "./App.jsx";

// If anything throws while rendering, show a calm recovery screen instead of a blank page. Saved chats are untouched.
class ErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { console.error("[mem/map] render error:", err); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash">
        <div className="crash-card">
          <div className="crash-title">mem/map hit a snag</div>
          <p>Your chats, themes and knowledge base are saved in this browser. Reload to carry on.</p>
          <button type="button" onClick={() => location.reload()}>Reload</button>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById("root")).render(<ErrorBoundary><App /></ErrorBoundary>);
