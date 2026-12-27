import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '../primitives/Button';

export interface EditorErrorBoundaryProps {
  readonly children: React.ReactNode;
  readonly resetKey?: string | number;
  readonly title?: string;
  readonly onFallbackAction?: () => void;
  readonly fallbackActionLabel?: string;
}

interface EditorErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class EditorErrorBoundary extends React.Component<
  EditorErrorBoundaryProps,
  EditorErrorBoundaryState
> {
  override state: EditorErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: unknown): EditorErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }

  override componentDidUpdate(prevProps: EditorErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--warning-soft)] text-[var(--warning)]">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <div className="text-sm font-medium text-[var(--fg-primary)]">
              {this.props.title ?? '当前编辑器视图渲染异常'}
            </div>
            <div className="max-w-md break-words text-xs text-[var(--fg-muted)]">
              {this.state.errorMessage || '发生了未预期的渲染错误，你的本地文件未被修改。'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={this.handleReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              重新加载视图
            </Button>
            {this.props.onFallbackAction && (
              <Button size="sm" variant="primary" onClick={this.props.onFallbackAction}>
                {this.props.fallbackActionLabel ?? '切换原始视图'}
              </Button>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
