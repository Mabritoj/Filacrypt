import { useId } from 'react';
import { Link } from 'react-router-dom';
import type { Printer } from '../../api/types';
import { Badge, type BadgeTone } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ColorSwatch } from '../../components/ColorSwatch';
import { IconButton } from '../../components/IconButton';
import { CloseIcon, PlusIcon, SpoolIcon } from '../../components/icons';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import spinStyles from '../../components/spoolSpin.module.css';
import { Text } from '../../components/Text';
import { cx } from '../../utils/cx';
import { LIMITS } from '../../utils/limits';
import { formatWeight, type WeightUnit } from '../../utils/units';
import { findSpool, placeLabel } from '../printers/printers';
import type { AllocatedNeed, SpoolUse } from './allocate';
import { filamentName } from './needs';
import { countNames, countOf, filamentInText, listNames, partsText } from './projectText';
import { wantedColor } from './suggest';
import styles from './NeedRow.module.css';

export interface NeedRowProps {
  need: AllocatedNeed;
  printers: Printer[];
  /** How many spools pass for it that aren't chosen yet. */
  closeCount: number;
  weightUnit: WeightUnit;
  /** Leave all out for someone who may only look. */
  onChoose?: () => void;
  onRemoveSpool?: (spoolId: string) => void;
  /** Opens what changes its color or material. */
  onCorrect?: () => void;
  /** Its parts in 3D, while there is a model to see them in. */
  picture?: string;
  /** The picture is on its way. */
  isDrawing?: boolean;
  /** Whether the model shows only these parts. */
  isHighlighted?: boolean;
  onHighlight?: () => void;
  /** A change to its spools is being saved. */
  isSaving?: boolean;
}

function badge(need: AllocatedNeed, weightUnit: WeightUnit): { tone: BadgeTone; text: string } {
  switch (need.status) {
    case 'printed':
      return { tone: 'neutral', text: 'Printed' };
    case 'open':
      return need.isStarterColor
        ? { tone: 'warning', text: 'Starter color' }
        : { tone: 'neutral', text: 'Choose a spool' };
    case 'short':
      return { tone: 'warning', text: `${formatWeight(need.missingG, weightUnit)} short` };
    case 'chosen':
      return { tone: 'success', text: 'Spool chosen' };
    case 'ready':
      return { tone: 'success', text: 'Ready' };
  }
}

/** What to do about it, when there is something: nothing close to add, a change of spool, prints without grams. */
function notes(need: AllocatedNeed, closeCount: number, weightUnit: WeightUnit): string[] {
  const { status, missingG, splits, uncounted, grams } = need;
  // Until its color is set there's nothing to be close to.
  const isUnset = need.isStarterColor && status === 'open';
  const amount = missingG > 0 ? `${formatWeight(missingG, weightUnit)} of ` : '';
  return [
    ...(closeCount === 0 && !isUnset && (status === 'open' || status === 'short')
      ? [
          `None of your ${status === 'short' ? 'other ' : ''}spools is close. You need ${amount}${filamentInText({ ...need, colorHex: wantedColor(need) })}.`,
        ]
      : []),
    ...splits.map(
      ({ name, spools }) =>
        `${name} needs a change of spool partway: ${listNames(spools.map(({ materialName }) => materialName))}.`,
    ),
    // Without any grams, amounts aren't mentioned at all.
    ...(grams > 0 && uncounted.length > 0
      ? [`Not counted, because it isn’t sliced yet: ${listNames(uncounted)}.`]
      : []),
  ];
}

/** One filament a project needs: what for, how much, and the spools chosen for it. */
export function NeedRow({
  need,
  printers,
  closeCount,
  weightUnit,
  onChoose,
  onRemoveSpool,
  onCorrect,
  picture,
  isDrawing = false,
  isHighlighted = false,
  onHighlight,
  isSaving,
}: NeedRowProps) {
  const headingId = useId();
  const name = filamentName(need);
  const { tone, text } = badge(need, weightUnit);
  const { status, uses, missingG, uncounted } = need;
  const canAdd = onChoose && uses.length < LIMITS.filamentSpools;
  // Without all the grams nobody can tell whether the chosen ones are enough.
  const mayNeedMore = status === 'chosen' || (status === 'ready' && uncounted.length > 0);
  const color = need.colorHex ?? 'var(--color-chip)';

  return (
    <Card as="section" padding="none" aria-labelledby={headingId} className={styles.need}>
      <div className={styles.head}>
        {onCorrect ? (
          <ColorSwatch
            color={color}
            aria-label={`Change color, ${name}`}
            onClick={onCorrect}
            disabled={isSaving}
          />
        ) : (
          <ColorSwatch color={color} round />
        )}
        <div className={styles.what}>
          <Text variant="title" as="h3" id={headingId}>
            {name}
            {need.grams > 0 && `, ${formatWeight(need.grams, weightUnit)}`}
          </Text>
          <Text variant="meta" as="p" className={styles.parts}>
            {partsText(need.parts)}
          </Text>
          <Badge variant="status" tone={tone} className={styles.badge}>
            {text}
          </Badge>
        </div>
        {isDrawing && (
          <span className={cx(styles.show, styles.drawing)} aria-hidden="true">
            <SpoolIcon size={26} className={spinStyles.spin} />
          </span>
        )}
        {picture && (
          <Card
            as="button"
            type="button"
            tone="sunken"
            padding="none"
            interactive
            aria-pressed={isHighlighted}
            aria-label={`Show only these parts, ${name}`}
            onClick={onHighlight}
            className={styles.show}
          >
            <img src={picture} alt="" className={styles.picture} />
          </Card>
        )}
      </div>

      <div className={styles.spools}>
        {uses.length > 0 && (
          <ul className={styles.list} aria-label={`Spools for ${name}`}>
            {uses.map((use) => (
              <li key={use.spool.id}>
                <ChosenSpool
                  use={use}
                  printers={printers}
                  weightUnit={weightUnit}
                  showGrams={need.grams > 0}
                  // With one spool, it's simply all of them.
                  showPrints={uses.length > 1}
                  onRemove={onRemoveSpool && (() => onRemoveSpool(use.spool.id))}
                  isSaving={isSaving}
                />
              </li>
            ))}
          </ul>
        )}
        {canAdd && (status === 'open' || status === 'short') && (
          <Button
            variant="dashed"
            icon={<PlusIcon size={12} />}
            onClick={onChoose}
            disabled={isSaving}
            className={styles.add}
          >
            {status === 'short'
              ? `Add another spool for the last ${formatWeight(missingG, weightUnit)}`
              : closeCount > 0
                ? `Choose a spool, ${countOf(closeCount, 'close match', 'close matches')}`
                : 'Choose a spool'}
          </Button>
        )}
        {canAdd && mayNeedMore && (
          <Button
            variant="ghost"
            size="sm"
            icon={<PlusIcon size={12} />}
            onClick={onChoose}
            disabled={isSaving}
            className={styles.another}
          >
            Add another spool
          </Button>
        )}
        {status !== 'printed' &&
          notes(need, closeCount, weightUnit).map((note) => (
            <Text key={note} variant="meta" as="p" className={styles.note}>
              {note}
            </Text>
          ))}
      </div>
    </Card>
  );
}

interface ChosenSpoolProps {
  use: SpoolUse;
  printers: Printer[];
  weightUnit: WeightUnit;
  showGrams: boolean;
  showPrints: boolean;
  onRemove?: () => void;
  isSaving?: boolean;
}

function ChosenSpool({
  use: { spool, availableG, grams, prints, isCloseCall },
  printers,
  weightUnit,
  showGrams,
  showPrints,
  onRemove,
  isSaving,
}: ChosenSpoolProps) {
  const place = findSpool(printers, spool.id);
  const where = place ? placeLabel(place.printer, place.slot) : spool.storageLocation;
  const left = formatWeight(availableG, weightUnit);

  return (
    <Card tone="sunken" padding="none" className={styles.spool}>
      <SpoolGraphic
        colorHex={spool.colorHex ?? 'var(--color-chip)'}
        remainingWeightG={spool.remainingWeightG}
        netWeightG={spool.netWeightG}
        showScale={false}
        className={styles.graphic}
      />
      <div className={styles.spoolText}>
        <Link to={`/inventory/${spool.id}`} className={styles.spoolName}>
          {spool.materialName}
        </Link>
        <Text variant="meta" as="p">
          {[`${spool.brand} ${spool.materialType}`, where].filter(Boolean).join(' · ')}
        </Text>
        {showPrints && prints.length > 0 && (
          <Text variant="meta" as="p">
            For {countNames(prints)}
          </Text>
        )}
        {isCloseCall && (
          <Text variant="meta" tone="warning" as="p">
            Cutting it close
          </Text>
        )}
      </div>
      <div className={styles.amount}>
        <span className={styles.grams}>{showGrams ? formatWeight(grams, weightUnit) : left}</span>
        {showGrams && <Text variant="meta">of {left} left</Text>}
      </div>
      {onRemove && (
        <IconButton
          label={`Don’t use ${spool.materialName}`}
          icon={<CloseIcon size={14} />}
          onClick={onRemove}
          disabled={isSaving}
        />
      )}
    </Card>
  );
}
