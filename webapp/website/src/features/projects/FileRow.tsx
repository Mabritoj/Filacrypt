import type { ProjectFile } from '../../api/types';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { FileButton } from '../../components/FileButton';
import { IconButton } from '../../components/IconButton';
import { MoreIcon } from '../../components/icons';
import { Menu, MenuGroup, MenuItem } from '../../components/Menu';
import { Text } from '../../components/Text';
import { formatWeight, type WeightUnit } from '../../utils/units';
import { printUnits, type PrintUnit } from './needs';
import { ProjectPicture } from './ProjectPicture';
import { listNames } from './projectText';
import { PRINT_FILES } from './reading/readPrintFile';
import styles from './FileRow.module.css';

export interface FileActions {
  onPrinted: (unit: PrintUnit, printed: number) => void;
  onAddSliced: (files: File[]) => void;
  onRemoveSliced: (bed: number) => void;
  onRemove: () => void;
}

export interface FileRowProps {
  file: ProjectFile;
  weightUnit: WeightUnit;
  /** Leave out for someone who may only look. */
  actions?: FileActions;
  isSaving?: boolean;
}

/** Where its grams come from, or that it has none. */
function about({ kind, beds, bedCount }: ProjectFile, weightUnit: WeightUnit): string {
  const grams = beds.flatMap((bed) => bed.grams).reduce((sum, used) => sum + used.grams, 0);
  const weight = grams > 0 ? formatWeight(grams, weightUnit) : undefined;
  const parts =
    kind === 'sliced'
      ? [weight ?? 'Colors only']
      : beds.length === 0
        ? [bedCount > 1 ? `${bedCount} beds, colors only` : 'Colors only']
        : bedCount === 1
          ? [weight, `Grams from ${beds[0].name}`]
          : [weight, `${beds.length} of ${bedCount} beds sliced`];
  return parts.filter(Boolean).join(' · ');
}

/** Which bed it is, as far as that's known, and its sliced file. */
function unitText({ bed, name, numbers }: PrintUnit): string {
  if (numbers.length === 0) return name;
  const beds = `${numbers.length === 1 ? 'Bed' : 'Beds'} ${listNames(numbers.map(String))}`;
  return bed === undefined ? `${beds}, not sliced yet` : `${beds}: ${name}`;
}

/** A file of a project: what it is, and how much of it is printed. */
export function FileRow({ file, weightUnit, actions, isSaving }: FileRowProps) {
  const units = printUnits(file);
  const isUnsliced = file.kind === 'model' && file.beds.length < file.bedCount;

  return (
    <Card as="li" padding="none" className={styles.file}>
      <div className={styles.head}>
        <ProjectPicture picture={file.picture} filaments={file.filaments} />
        <div className={styles.text}>
          <Text variant="title" as="h3">
            {file.name}
          </Text>
          <Text variant="meta" as="p">
            {about(file, weightUnit)}
          </Text>
        </div>
        <div className={styles.actions}>
          {units.length === 1 && <Printed unit={units[0]} actions={actions} isSaving={isSaving} />}
          {actions && isUnsliced && (
            <FileButton
              variant="secondary"
              size="sm"
              accept={PRINT_FILES}
              multiple={file.bedCount > 1}
              onFiles={actions.onAddSliced}
              disabled={isSaving}
            >
              Add sliced file
            </FileButton>
          )}
        </div>
        {actions && (
          <div className={styles.menu}>
            <Menu
              label={`${file.name} options`}
              trigger={(triggerProps) => (
                <IconButton
                  {...triggerProps}
                  label={`${file.name} options`}
                  icon={<MoreIcon size={18} />}
                />
              )}
            >
              {file.kind === 'model' && file.beds.length > 0 && (
                <MenuGroup>
                  {file.beds.map((bed, i) => (
                    <MenuItem key={bed.name} onClick={() => actions.onRemoveSliced(i)}>
                      Take off {bed.name}
                    </MenuItem>
                  ))}
                </MenuGroup>
              )}
              <MenuGroup>
                <MenuItem tone="destructive" onClick={actions.onRemove}>
                  Remove file
                </MenuItem>
              </MenuGroup>
            </Menu>
          </div>
        )}
      </div>
      {units.length > 1 && (
        <ul className={styles.units}>
          {units.map((unit) => (
            <li key={unit.name} className={styles.unit}>
              <span className={styles.unitName}>{unitText(unit)}</span>
              <Printed unit={unit} actions={actions} isSaving={isSaving} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface PrintedProps extends Pick<FileRowProps, 'actions' | 'isSaving'> {
  unit: PrintUnit;
}

/** How many copies are printed, with a button for the next one and one to take it back. */
function Printed({ unit, actions, isSaving }: PrintedProps) {
  const { printed, copies, name } = unit;
  const isDone = printed >= copies;
  return (
    <div className={styles.printed}>
      {isDone ? (
        <Badge variant="status" tone="success">
          Printed
        </Badge>
      ) : (
        copies > 1 && (
          <Text variant="meta">
            {printed} of {copies} printed
          </Text>
        )
      )}
      {actions && printed > 0 && (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Undo printed, ${name}`}
          onClick={() => actions.onPrinted(unit, printed - 1)}
          disabled={isSaving}
        >
          Undo
        </Button>
      )}
      {actions && !isDone && (
        <Button
          variant="secondary"
          size="sm"
          aria-label={`${copies > 1 ? 'Mark one printed' : 'Mark printed'}, ${name}`}
          onClick={() => actions.onPrinted(unit, printed + 1)}
          disabled={isSaving}
        >
          {copies > 1 ? 'Mark one printed' : 'Mark printed'}
        </Button>
      )}
    </div>
  );
}
