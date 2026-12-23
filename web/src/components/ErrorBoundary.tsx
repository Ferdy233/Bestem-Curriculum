import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "./ui";

/** Keeps one broken screen from blanking the whole app. Give it a `key` to reset it, e.g. the page's path. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Page crashed:", error, info.componentStack);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto max-w-md px-6 py-20 text-center">
        <h1 className="text-xl font-semibold text-slate-900">This page couldn't be shown</h1>
        <p className="mt-2 text-sm text-slate-600">Nothing you saved is lost. Reload to try again. If it keeps happening, tell an administrator which page you were on.</p>
        <Button className="mt-5" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  }
}
