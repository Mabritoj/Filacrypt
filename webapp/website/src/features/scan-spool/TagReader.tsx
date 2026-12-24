import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { NfcIcon } from '../../components/icons';
import { Text } from '../../components/Text';
import { cx } from '../../utils/cx';
import styles from './TagReader.module.css';

export interface TagReaderProps {
  isScanning: boolean;
  /** Why the last scan didn't work. */
  error?: string;
  onScan: () => void;
  onEnterManually: () => void;
}

/** Waits for a tag to be held to the phone. Tap it when the browser didn't let it start by itself. */
export function TagReader({ isScanning, error, onScan, onEnterManually }: TagReaderProps) {
  return (
    <>
      <div className={styles.reader}>
        <span className={styles.pulse} />
        <span className={cx(styles.pulse, styles.pulseDelayed)} />
        <button
          type="button"
          className={styles.readerButton}
          onClick={onScan}
          title="Tap, then hold the spool to your phone"
          aria-label="Scan a spool"
        >
          <NfcIcon size={52} />
        </button>
      </div>
      <Text variant="h1">Scan a spool</Text>
      <Text tone="muted" className={styles.instructions}>
        {isScanning
          ? "Hold the spool to the back of your phone. We'll fill in the rest."
          : 'Tap the reader above to start scanning, then hold your tagged spool against the back of your phone.'}
      </Text>
      <div className={styles.status} data-armed={isScanning}>
        <span className={styles.statusDot} />
        {isScanning ? 'Listening for a tag' : 'Tap the reader to start'}
      </div>
      {error && (
        <Alert tone="error" className={styles.error}>
          {error}
        </Alert>
      )}
      <Button variant="ghost" className={styles.manualLink} onClick={onEnterManually}>
        Enter manually instead
      </Button>
    </>
  );
}
