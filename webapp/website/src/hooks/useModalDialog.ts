import {
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type RefObject,
  type SyntheticEvent,
} from 'react';

export interface ModalDialogOptions {
  /** The dialog asks to close: Escape, a backdrop click, or a native close. */
  onCancel: () => void;
  closeOnEscape: boolean;
  closeOnBackdropClick: boolean;
}

export interface ModalDialogProps {
  ref: RefObject<HTMLDialogElement | null>;
  onCancel: (event: SyntheticEvent<HTMLDialogElement>) => void;
  onClick: (event: MouseEvent<HTMLDialogElement>) => void;
}

/**
 * Props for a native <dialog> that is open for as long as it's rendered. The
 * browser handles the top layer, page inertness and focus trapping; focus
 * returns to whatever had it before the dialog opened. Give the dialog no
 * padding of its own, so a click that lands on it can only be on the backdrop.
 */
export function useModalDialog({
  onCancel,
  closeOnEscape,
  closeOnBackdropClick,
}: ModalDialogOptions): ModalDialogProps {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let closingOnUnmount = false;

    // A native close we didn't ask for -- e.g. Chrome lets a repeated Escape
    // through even when `cancel` is prevented. Report it so the parent's
    // state matches what's on screen instead of leaving an invisible dialog.
    // `close` fires asynchronously, so one queued by an earlier cleanup (React
    // StrictMode mounts effects twice in dev) can land after the dialog has
    // been reopened -- only an event that finds it actually closed counts.
    function handleClose() {
      if (!closingOnUnmount && !dialog?.open) onCancelRef.current();
    }

    dialog.addEventListener('close', handleClose);
    if (!dialog.open) dialog.showModal();

    return () => {
      closingOnUnmount = true;
      dialog.removeEventListener('close', handleClose);
      dialog.close();
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  return {
    ref: dialogRef,
    onCancel(event) {
      // `cancel` also bubbles up from a dialog or file input inside this one.
      if (event.target !== event.currentTarget) return;
      // Escape. Prevent the native close either way; if allowed, close through
      // the parent so the dialog unmounts like every other way of closing.
      event.preventDefault();
      if (closeOnEscape) onCancel();
    },
    onClick(event) {
      if (closeOnBackdropClick && event.target === event.currentTarget) onCancel();
    },
  };
}
