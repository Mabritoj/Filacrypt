import { useId, useState } from 'react';
import type { SpoolNfcTagStatus } from '../../api/types';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { NfcIcon } from '../../components/icons';
import { ProgressBar } from '../../components/ProgressBar';
import { Stat } from '../../components/Stat';
import { Text } from '../../components/Text';
import { formatRelativeTime } from '../../utils/format';
import styles from './TagStrip.module.css';

/** The spool's NFC tag: one line that says it's fine, with the rest a tap away. */
export function TagStrip({ tag }: { tag: SpoolNfcTagStatus }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();

  return (
    <Card as="section" tone="accent" padding="none" className={styles.strip}>
      <div className={styles.line}>
        <NfcIcon size={20} className={styles.icon} />
        <Text variant="title" as="h2">
          NFC tag
        </Text>
        <Badge variant="status" tone={tag.healthy ? 'success' : 'warning'}>
          {tag.healthy ? 'Healthy' : 'Needs attention'}
        </Badge>
        <Text tone="muted" as="span" className={styles.scanned}>
          {tag.lastScannedAt
            ? `Last scanned ${formatRelativeTime(tag.lastScannedAt).toLowerCase()}`
            : 'Not scanned yet'}
        </Text>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide details' : 'Tag details'}
        </Button>
      </div>
      <div id={detailsId} hidden={!open}>
        <div className={styles.details}>
          <Stat size="sm" label="Tag UID" value={tag.uid} />
          <Stat size="sm" label="Type" value={tag.standard} />
          <Stat size="sm" label="Last written" value={formatRelativeTime(tag.lastWrittenAt)} />
          {tag.memoryUsedBytes !== undefined && tag.memoryTotalBytes && (
            <div>
              <Stat
                size="sm"
                label="Memory used"
                value={`${tag.memoryUsedBytes} / ${tag.memoryTotalBytes} bytes`}
              />
              <ProgressBar
                size="sm"
                label="Tag memory used"
                value={tag.memoryUsedBytes}
                max={tag.memoryTotalBytes}
                className={styles.memoryBar}
              />
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
