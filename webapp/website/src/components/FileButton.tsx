import { useRef } from 'react';
import { Button, type ButtonSize, type ButtonVariant } from './Button';
import type { ReactNode } from 'react';

export interface FileButtonProps {
  /** Which files the picker offers, as for `<input type="file">`. Anything can still arrive: check it. */
  accept?: string;
  multiple?: boolean;
  /** Called with at least one file, also when it's the same one as last time. */
  onFiles: (files: File[]) => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  children: ReactNode;
}

/** A button that opens the device's file picker. */
export function FileButton({ accept, multiple, onFiles, ...button }: FileButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button {...button} onClick={() => inputRef.current?.click()} />
      {/* The button stands in for it, for the keyboard and for screen readers too. */}
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Or choosing the same file again wouldn't be a change.
          event.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}
