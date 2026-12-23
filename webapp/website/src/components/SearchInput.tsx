import { useRef } from 'react';
import { cx } from '../utils/cx';
import { IconButton } from './IconButton';
import { CloseIcon, SearchIcon } from './icons';
import styles from './SearchInput.module.css';

export interface SearchInputProps {
  /** Accessible name, e.g. "Search spools". */
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Defaults to the label. */
  placeholder?: string;
  className?: string;
}

/** A search box that filters as you type, with a button to clear it. */
export function SearchInput({
  label,
  value,
  onValueChange,
  placeholder = label,
  className,
}: SearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div role="search" className={cx(styles.box, className)}>
      <SearchIcon className={styles.icon} />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        className={styles.input}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      />
      {value && (
        <IconButton
          label="Clear search"
          size="sm"
          icon={<CloseIcon size={14} />}
          className={styles.clear}
          onClick={() => {
            onValueChange('');
            inputRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
