import { ColorSwatch } from '../../components/ColorSwatch';
import { Text } from '../../components/Text';
import { humanizeEnum } from '../../utils/format';
import type { ReviewFormValues } from './ReviewForm';
import styles from './TagPreview.module.css';

/** What a tag says the spool is, at a glance. */
export function TagPreview({ values }: { values: ReviewFormValues }) {
  return (
    <div className={styles.preview}>
      <ColorSwatch color={values.colorHex} />
      <div>
        <div className={styles.name}>{values.materialName}</div>
        <div className={styles.brand}>
          {values.brand} · {values.materialType} {humanizeEnum(values.finish)}
        </div>
      </div>
      <div className={styles.weight}>
        <Text variant="label" as="div">
          On tag
        </Text>
        <div className={styles.weightValue}>{values.netWeightG} g</div>
      </div>
    </div>
  );
}
