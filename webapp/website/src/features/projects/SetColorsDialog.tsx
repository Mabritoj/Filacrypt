import { useId, useState, type FormEvent } from 'react';
import type { FilamentChange } from '../../api/projects';
import { Button } from '../../components/Button';
import { ColorInput } from '../../components/ColorInput';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { Text } from '../../components/Text';
import { filamentName, identityOf, type FilamentNeed } from './needs';
import { isColor, partsText } from './projectText';
import styles from './dialogs.module.css';

export interface SetColorsDialogProps {
  /** The filaments with a color the slicer filled in. */
  needs: FilamentNeed[];
  pending: boolean;
  error?: string;
  onSave: (changes: FilamentChange[]) => void;
  onClose: () => void;
}

/** Asks which colors are really wanted, for a file that still has the ones its slicer starts with. */
export function SetColorsDialog({ needs, pending, error, onSave, onClose }: SetColorsDialogProps) {
  const formId = useId();
  /** The changed ones, by the filament's key. */
  const [colors, setColors] = useState<Record<string, string>>({});
  const colorFor = ({ key, colorHex = '' }: FilamentNeed) => colors[key]?.trim() ?? colorHex;
  const isValid = needs.every((need) => isColor(colorFor(need)));

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!isValid) return;
    onSave(
      needs.map((need) => ({
        ...identityOf(need),
        correction: identityOf({
          colorHex: colorFor(need).toLowerCase(),
          materialType: need.materialType,
        }),
      })),
    );
  }

  return (
    <Modal
      title="Which colors do you want?"
      size="md"
      onCancel={onClose}
      closeOnEscape={!pending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={pending} disabled={!isValid}>
            {pending ? 'Saving…' : 'Save colors'}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={handleSubmit}>
        <Text as="p">
          PrusaSlicer filled these in. Change them to the colors you’ll print, or save them as they
          are.
        </Text>
        {needs.map((need) => (
          <Field
            key={need.key}
            label={filamentName(need)}
            hint={partsText(need.parts)}
            error={isColor(colorFor(need)) ? undefined : 'Use a color such as #cf9161.'}
          >
            <ColorInput
              label={filamentName(need)}
              value={colors[need.key] ?? need.colorHex ?? ''}
              onChange={(hex) => setColors((current) => ({ ...current, [need.key]: hex }))}
            />
          </Field>
        ))}
        {error && <ErrorMessage message={error} />}
      </form>
    </Modal>
  );
}
