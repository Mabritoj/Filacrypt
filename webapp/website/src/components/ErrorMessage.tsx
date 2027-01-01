import { Alert } from './Alert';
import { Button } from './Button';
import styles from './ErrorMessage.module.css';

export interface ErrorMessageProps {
  message: string;
  /** For a part of a page that didn't load: gets it again. A whole page is a `LoadError`. */
  onRetry?: () => void;
}

/** An error Alert with the bottom spacing forms expect above their actions. */
export function ErrorMessage({ message, onRetry }: ErrorMessageProps) {
  return (
    <Alert tone="error" className={styles.spacing}>
      <span className={styles.message}>{message}</span>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </Alert>
  );
}
