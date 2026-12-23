import { useId, type ReactNode } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import { CloseIcon } from './icons';
import { Alert } from './Alert';
import { IconButton } from './IconButton';
import { Text } from './Text';
import styles from './SidePanel.module.css';

export interface SidePanelProps {
  title: string;
  /** Scrolls on its own, under a title and above a footer that stay put. */
  children: ReactNode;
  /** Actions row at the bottom, right-aligned -- usually Buttons. */
  footer?: ReactNode;
  /** Why the last attempt to save failed, shown above the footer so it's never scrolled away. */
  error?: string;
  /** Called by the close button, by Escape, and by a backdrop click if that's on. */
  onClose: () => void;
  /** Turn off while closing would be wrong, e.g. mid-request. */
  closeOnEscape?: boolean;
  /** Off by default: a stray tap shouldn't throw away what someone typed. */
  closeOnBackdropClick?: boolean;
}

/**
 * A modal panel along the right edge, with the page dimmed behind it; the
 * whole screen on phones. For editing something on the page without leaving
 * it. Mount it to show it, unmount it to close it, like Modal.
 */
export function SidePanel({
  title,
  children,
  footer,
  error,
  onClose,
  closeOnEscape = true,
  closeOnBackdropClick = false,
}: SidePanelProps) {
  const titleId = useId();
  const dialogProps = useModalDialog({ onCancel: onClose, closeOnEscape, closeOnBackdropClick });

  return (
    <dialog {...dialogProps} className={styles.panel} aria-labelledby={titleId}>
      <div className={styles.content}>
        <div className={styles.header}>
          <Text variant="h2" id={titleId}>
            {title}
          </Text>
          <IconButton
            label="Close"
            icon={<CloseIcon size={18} />}
            onClick={onClose}
            disabled={!closeOnEscape}
          />
        </div>
        <div className={styles.body}>{children}</div>
        {error && (
          <Alert tone="error" className={styles.error}>
            {error}
          </Alert>
        )}
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </dialog>
  );
}
