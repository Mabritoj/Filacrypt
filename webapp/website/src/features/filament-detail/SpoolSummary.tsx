import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../../api/client';
import { useUpdateSpool } from '../../api/spools';
import { usePreferences } from '../../api/user';
import type { Spool, UserPreferences } from '../../api/types';
import { Alert } from '../../components/Alert';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorMessage } from '../../components/ErrorMessage';
import { IconButton } from '../../components/IconButton';
import { MinusIcon, MoreIcon, PlusIcon } from '../../components/icons';
import { Menu, MenuGroup, MenuItem } from '../../components/Menu';
import { Slider } from '../../components/Slider';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import { Text } from '../../components/Text';
import { useIsPhone } from '../../hooks/useMediaQuery';
import { cx } from '../../utils/cx';
import { formatHours, humanizeEnum } from '../../utils/format';
import {
  formatExactWeight,
  formatLength,
  formatTemperature,
  formatTemperatureRange,
  formatWeight,
} from '../../utils/units';
import styles from './SpoolSummary.module.css';

export interface SpoolSummaryProps {
  workspaceId: string;
  spool: Spool;
  /** Whether to offer updating the weight. */
  canUpdate: boolean;
  /** A control to show beside "Update weight", where the header has no room for it. */
  action?: ReactNode;
  /** Leave out for someone who may not delete it. */
  onDelete?: () => void;
}

/**
 * What a spool is, how much is left, and how to print with it. "Update weight"
 * swaps the print settings for a slider, and the drawing and the numbers
 * follow it as it moves.
 */
export function SpoolSummary({
  workspaceId,
  spool,
  canUpdate,
  action,
  onDelete,
}: SpoolSummaryProps) {
  const preferences = usePreferences();
  const updateSpool = useUpdateSpool(workspaceId);
  const isPhone = useIsPhone();
  /** The weight on the slider, or null when it isn't out. */
  const [draftG, setDraftG] = useState<number | null>(null);
  /** What was left when the slider came out. */
  const [startG, setStartG] = useState(spool.remainingWeightG);
  const adjusting = draftG !== null;
  const sliderRef = useRef<HTMLInputElement>(null);
  const updateButtonRef = useRef<HTMLButtonElement>(null);
  const wasAdjusting = useRef(false);

  // The button and the slider take each other's place, so hand focus over.
  useEffect(() => {
    if (adjusting) sliderRef.current?.focus();
    else if (wasAdjusting.current) updateButtonRef.current?.focus();
    wasAdjusting.current = adjusting;
  }, [adjusting]);

  const shownG = draftG ?? spool.remainingWeightG;
  const usedG = spool.remainingWeightG - shownG;
  // A print can be recorded while the slider is out. The next save goes by the new weight.
  const weightChanged = adjusting && spool.remainingWeightG !== startG;
  const isRefusal =
    updateSpool.error instanceof ApiError && updateSpool.error.code === 'WEIGHT_CHANGED';
  // More than a full spool can't be saved.
  const maxG = spool.netWeightG;
  const percent = spool.netWeightG > 0 ? Math.round((shownG / spool.netWeightG) * 100) : 0;
  const { weightUnit } = preferences;
  const formatShown = adjusting ? formatExactWeight : formatWeight;

  function startAdjusting() {
    updateSpool.reset();
    setStartG(spool.remainingWeightG);
    setDraftG(Math.min(maxG, spool.remainingWeightG));
  }

  function step(grams: number) {
    setDraftG(Math.min(maxG, Math.max(0, Math.round(shownG) + grams)));
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (usedG === 0) return setDraftG(null);
    updateSpool.mutate(
      {
        id: spool.id,
        updates: { remainingWeightG: shownG },
        expectedRemainingWeightG: spool.remainingWeightG,
      },
      { onSuccess: () => setDraftG(null) },
    );
  }

  return (
    <Card
      as="section"
      aria-label="Overview"
      padding="none"
      className={cx(styles.summary, adjusting && styles.adjusting)}
    >
      <SpoolGraphic
        colorHex={spool.colorHex ?? '#888'}
        remainingWeightG={shownG}
        netWeightG={spool.netWeightG}
        showScale={!isPhone || adjusting}
        className={styles.spool}
      />

      <div className={styles.content}>
        <div className={styles.identity}>
          <Text variant="bodySm" tone="muted" as="p" className={styles.brand}>
            {spool.brand}
          </Text>
          <div className={styles.nameRow}>
            <div className={styles.titleRow}>
              <Text variant="display" className={styles.name}>
                {spool.materialName}
              </Text>
              {/* On a phone the name steps aside for the slider, and its menu with it. */}
              {onDelete && !(isPhone && adjusting) && (
                <div className={styles.menu}>
                  <Menu
                    label="Spool options"
                    trigger={(triggerProps) => (
                      <IconButton
                        {...triggerProps}
                        label="Spool options"
                        icon={<MoreIcon size={18} />}
                      />
                    )}
                  >
                    <MenuGroup>
                      <MenuItem tone="destructive" onClick={onDelete}>
                        Delete spool
                      </MenuItem>
                    </MenuGroup>
                  </Menu>
                </div>
              )}
            </div>
            <div className={styles.badges}>
              <Badge>{spool.materialType}</Badge>
              {spool.tags[0] && <Badge>{humanizeEnum(spool.tags[0])}</Badge>}
            </div>
          </div>
        </div>

        <div className={styles.weight}>
          <p className={styles.left}>
            <span className={styles.grams}>{formatShown(shownG, weightUnit)}</span>
            <Text tone="muted" as="span">
              left of {formatWeight(spool.netWeightG, weightUnit)} ({percent}%)
            </Text>
          </p>
          {adjusting ? (
            <div className={styles.steps}>
              <IconButton
                label="One gram less"
                size="lg"
                variant="outline"
                icon={<MinusIcon size={18} />}
                onClick={() => step(-1)}
                disabled={shownG <= 0}
              />
              <IconButton
                label="One gram more"
                size="lg"
                variant="outline"
                icon={<PlusIcon size={18} />}
                onClick={() => step(1)}
                disabled={shownG >= maxG}
              />
            </div>
          ) : (
            (canUpdate || action) && (
              <div className={styles.actions}>
                {canUpdate && (
                  <Button ref={updateButtonRef} size="lg" onClick={startAdjusting}>
                    Update weight
                  </Button>
                )}
                {action}
              </div>
            )
          )}
        </div>

        <div className={styles.lower}>
          <PrintFacts spool={spool} preferences={preferences} />
          {adjusting && (
            <form
              className={styles.adjust}
              onSubmit={save}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !updateSpool.isPending) setDraftG(null);
              }}
            >
              <Slider
                ref={sliderRef}
                aria-label="Weight left"
                value={shownG}
                max={maxG}
                onChange={setDraftG}
                valueText={formatExactWeight(shownG, weightUnit)}
                minLabel="Empty"
                maxLabel={formatWeight(maxG, weightUnit)}
                disabled={updateSpool.isPending}
              />
              {weightChanged && (
                <Alert tone="warning">
                  This spool&apos;s weight just changed. It has{' '}
                  {formatExactWeight(spool.remainingWeightG, weightUnit)} now.
                </Alert>
              )}
              {updateSpool.isError && !(isRefusal && weightChanged) && (
                <ErrorMessage message={updateSpool.error.message} />
              )}
              <div className={styles.adjustEnd}>
                <Text tone="brand" as="p" className={styles.change} aria-live="polite">
                  {usedG > 0 && `${formatExactWeight(usedG, weightUnit)} used`}
                  {usedG < 0 && `${formatExactWeight(-usedG, weightUnit)} added back`}
                  {usedG === 0 && 'No change yet'}
                </Text>
                <div className={styles.adjustActions}>
                  <Button
                    variant="secondary"
                    onClick={() => setDraftG(null)}
                    disabled={updateSpool.isPending}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" loading={updateSpool.isPending}>
                    {updateSpool.isPending ? 'Saving…' : 'Save weight'}
                  </Button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </Card>
  );
}

/** What to set the printer to, each fact once. Ones that aren't known are left out. */
function PrintFacts({ spool, preferences }: { spool: Spool; preferences: UserPreferences }) {
  const { temperatureUnit, lengthUnit } = preferences;
  const { minNozzleTempC, maxNozzleTempC, minBedTempC, idealChamberTempC } = spool;
  const nozzleFrom = minNozzleTempC ?? maxNozzleTempC;
  const drying = [
    spool.dryingTempC && formatTemperature(spool.dryingTempC, temperatureUnit),
    spool.dryingTimeMin && formatHours(spool.dryingTimeMin),
  ].filter(Boolean);

  const facts: [label: string, value: string | undefined | false][] = [
    [
      'Nozzle',
      nozzleFrom !== undefined &&
        formatTemperatureRange(nozzleFrom, maxNozzleTempC ?? nozzleFrom, temperatureUnit),
    ],
    ['Bed', minBedTempC !== undefined && formatTemperature(minBedTempC, temperatureUnit)],
    [
      'Chamber',
      idealChamberTempC ? formatTemperature(idealChamberTempC, temperatureUnit) : 'Ambient',
    ],
    ['Diameter', `${spool.filamentDiameterMm} mm`],
    ['Flow limit', spool.maxVolumetricFlowMm3s && `${spool.maxVolumetricFlowMm3s} mm³/s`],
    ['Fan', spool.partCoolingFanPct !== undefined && `${spool.partCoolingFanPct}%`],
    ['Dry first', drying.join(', ')],
    [
      'Length left',
      spool.totalLengthMm &&
        spool.netWeightG > 0 &&
        formatLength((spool.totalLengthMm * spool.remainingWeightG) / spool.netWeightG, lengthUnit),
    ],
  ].filter((fact): fact is [string, string] => Boolean(fact[1]));

  return (
    <dl className={styles.facts}>
      {facts.map(([label, value]) => (
        <div key={label}>
          <Text variant="bodySm" tone="muted" as="dt">
            {label}
          </Text>
          <Text as="dd" className={styles.factValue}>
            {value}
          </Text>
        </div>
      ))}
    </dl>
  );
}
