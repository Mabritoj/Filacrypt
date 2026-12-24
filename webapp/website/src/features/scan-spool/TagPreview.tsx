import { ColorSwatch } from '../../components/ColorSwatch';
import { Text } from '../../components/Text';
import { humanizeEnum } from '../../utils/format';
import type { SpoolDraft } from '../spool-form/spoolForm';
import styles from './TagPreview.module.css';

/** What a tag says the spool is, at a glance. */
export function TagPreview({ draft }: { draft: SpoolDraft }) {
  const [finish] = draft.tags;
  const material = [draft.materialType, finish && humanizeEnum(finish)].filter(Boolean).join(' ');

  return (
    <div className={styles.preview}>
      <ColorSwatch color={draft.colorHex ?? 'var(--color-chip)'} />
      <div>
        <div className={styles.name}>{draft.materialName}</div>
        <div className={styles.brand}>{[draft.brand, material].filter(Boolean).join(' · ')}</div>
      </div>
      <div className={styles.weight}>
        <Text variant="label" as="div">
          On tag
        </Text>
        <div className={styles.weightValue}>{draft.netWeightG} g</div>
      </div>
    </div>
  );
}
