import React from "react";
import { ErrorState } from "@/components/ui-state";

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message?: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("UI error boundary caught an error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <ErrorState
          title="Page could not display"
          description={this.state.message || "This page had a display problem. Refresh the page or return to the dashboard."}
        />
      );
    }
    return this.props.children;
  }
}
