import { useId, type ReactNode } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import { cx } from '../utils/cx';
import styles from './Modal.module.css';

export interface ModalProps {
  title: string;
  children: ReactNode;
  /** Actions row under the body, right-aligned -- usually Buttons. */
  footer?: ReactNode;
  /**
   * Called when the dialog asks to close: on Escape (unless `closeOnEscape`
   * is off), on a backdrop click (if `closeOnBackdropClick`), and whenever the
   * browser closes it natively.
   */
  onCancel: () => void;
  /**
   * Escape closes it -- the standard dialog key, and always deliberate.
   * Turn off while closing would be wrong, e.g. mid-request.
   */
  closeOnEscape?: boolean;
  /**
   * A click/tap outside closes it. Off by default: on a phone or iPad a stray
   * tap is easy, and it shouldn't throw away a decision in progress.
   */
  closeOnBackdropClick?: boolean;
  size?: 'sm' | 'md';
}

/**
 * A modal dialog, open for as long as it's rendered: mount it to show it,
 * unmount it to close it. For a form longer than a few fields, use SidePanel.
 */
export function Modal({
  title,
  children,
  footer,
  onCancel,
  closeOnEscape = true,
  closeOnBackdropClick = false,
  size = 'sm',
}: ModalProps) {
  const titleId = useId();
  const dialogProps = useModalDialog({ onCancel, closeOnEscape, closeOnBackdropClick });

  return (
    <dialog {...dialogProps} className={cx(styles.dialog, styles[size])} aria-labelledby={titleId}>
      <div className={styles.content}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </dialog>
  );
}
