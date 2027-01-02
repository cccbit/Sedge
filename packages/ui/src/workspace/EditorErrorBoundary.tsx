import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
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

function EditorErrorFallback({
  title,
  errorMessage,
  onReset,
  onFallbackAction,
  fallbackActionLabel,
}: {
  title?: string;
  errorMessage: string;
  onReset: () => void;
  onFallbackAction?: () => void;
  fallbackActionLabel?: string;
}) {
  const { t } = useTranslation('ui');
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--warning-soft)] text-[var(--warning)]">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <div className="space-y-1">
        <div className="text-sm font-medium text-[var(--fg-primary)]">
          {title ?? t('errorBoundary.defaultTitle')}
        </div>
        <div className="max-w-md break-words text-xs text-[var(--fg-muted)]">
          {errorMessage || t('errorBoundary.defaultMessage')}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button size="sm" variant="secondary" onClick={onReset}>
          <RotateCcw className="h-3.5 w-3.5" />
          {t('errorBoundary.reloadView')}
        </Button>
        {onFallbackAction && (
          <Button size="sm" variant="primary" onClick={onFallbackAction}>
            {fallbackActionLabel ?? t('errorBoundary.switchToRaw')}
          </Button>
        )}
      </div>
    </div>
  );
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
        <EditorErrorFallback
          title={this.props.title}
          errorMessage={this.state.errorMessage}
          onReset={this.handleReset}
          onFallbackAction={this.props.onFallbackAction}
          fallbackActionLabel={this.props.fallbackActionLabel}
        />
      );
    }

    return this.props.children;
  }
}
