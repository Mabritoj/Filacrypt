import type { ReactNode } from 'react';
import { Button } from './Button';
import { EmptyState } from './EmptyState';

export interface LoadErrorProps {
  /** What is missing, as a sentence, e.g. "Your inventory didn't load." */
  message: string;
  /** Gets it again. For a page's own data, `() => retryFailed([…])`. */
  onRetry: () => void;
  /** A way out beside "Try again", e.g. a Button link to the page above this one. */
  action?: ReactNode;
}

/**
 * A whole page whose data didn't load, in a centered `PageShell`. For a part of
 * a page, use `ErrorMessage` in its place.
 */
export function LoadError({ message, onRetry, action }: LoadErrorProps) {
  return (
    <div role="alert">
      <EmptyState
        picture="error"
        title="Something went wrong"
        titleAs="h1"
        action={
          <>
            <Button onClick={onRetry}>Try again</Button>
            {action}
          </>
        }
      >
        {message} Check your connection, then try again.
      </EmptyState>
    </div>
  );
}
