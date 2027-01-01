import { useId, useState, type FormEvent } from 'react';
import { useChangeFilament } from '../../api/projects';
import { MATERIAL_TYPES, type MaterialType } from '../../api/types';
import { Button } from '../../components/Button';
import { ColorInput } from '../../components/ColorInput';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { Select } from '../../components/Select';
import { Text } from '../../components/Text';
import { filamentKey, filamentName, identityOf, type FilamentNeed } from './needs';
import { isColor } from './projectText';
import styles from './dialogs.module.css';

export interface CorrectFilamentDialogProps {
  workspaceId: string;
  projectId: string;
  need: FilamentNeed;
  needs: FilamentNeed[];
  onClose: () => void;
}

/** Says what a filament should have been, for a file that was sliced with whatever color was set. */
export function CorrectFilamentDialog({
  workspaceId,
  projectId,
  need,
  needs,
  onClose,
}: CorrectFilamentDialogProps) {
  const changeFilament = useChangeFilament(workspaceId, projectId);
  const formId = useId();
  const [color, setColor] = useState(need.colorHex ?? '');
  const [material, setMaterial] = useState<MaterialType | ''>(need.materialType ?? '');

  const colorHex = color.trim().toLowerCase() || undefined;
  const isValid = !colorHex || isColor(colorHex);
  const corrected = { colorHex, materialType: material || undefined };
  const same = needs.find(({ key }) => key !== need.key && key === filamentKey(corrected));
  const { isPending } = changeFilament;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!isValid) return;
    changeFilament.mutate([{ ...identityOf(need), correction: identityOf(corrected) }], {
      onSuccess: onClose,
    });
  }

  return (
    <Modal
      title={`Change ${filamentName(need)}`}
      size="md"
      onCancel={onClose}
      closeOnEscape={!isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={isPending} disabled={!isValid}>
            {isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={handleSubmit}>
        <Field
          label="Color"
          hint={
            need.isStarterColor
              ? "PrusaSlicer filled this in. Set the color you'll print, or save this one if it's right."
              : 'Changes it in every file of this project.'
          }
          error={isValid ? undefined : 'Use a color such as #cf9161.'}
        >
          <ColorInput value={color} onChange={setColor} />
        </Field>
        <Field label="Material">
          <Select
            value={material}
            onChange={(event) => setMaterial(event.target.value as MaterialType | '')}
          >
            <option value="">Not known</option>
            {MATERIAL_TYPES.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </Select>
        </Field>
        {same && isValid && (
          <Text variant="meta" as="p" role="status">
            This project has {filamentName(same)} in this color already. They become one, with the
            spools of both.
          </Text>
        )}
        {changeFilament.isError && <ErrorMessage message={changeFilament.error.message} />}
      </form>
    </Modal>
  );
}
