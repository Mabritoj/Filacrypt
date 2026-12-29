import { useId, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePreferences } from '../../api/user';
import {
  numberUnits,
  toFormValues,
  toSpoolUpdates,
  validateSpoolForm,
  type SpoolDraft,
  type SpoolField,
  type SpoolFormErrors,
  type SpoolFormValues,
} from './spoolForm';

/**
 * What's typed into a form about a spool, in the person's own units, and what
 * is wrong with it. Lay the fields out with SpoolFields. Later changes to
 * `spool` are ignored, so nothing moves while someone is typing.
 */
export function useSpoolForm(spool: SpoolDraft) {
  const preferences = usePreferences();
  const id = useId();
  const [initial] = useState(() => toFormValues(spool, preferences));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<SpoolFormErrors>({});

  /** Points at what's wrong, with the first of it in focus. */
  function showErrors(
    found: SpoolFormErrors,
    form: HTMLFormElement,
    onInvalid?: (fields: SpoolField[]) => void,
  ) {
    // Rendered right away, so the field can take the focus.
    flushSync(() => {
      setErrors(found);
      onInvalid?.(Object.keys(found) as SpoolField[]);
    });
    form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  return {
    id,
    values,
    errors,
    units: numberUnits(preferences),
    showErrors,
    changed: JSON.stringify(values) !== JSON.stringify(initial),
    fieldId: (field: SpoolField) => `${id}-${field}`,

    update(field: SpoolField, value: string) {
      setValues((current) => ({ ...current, [field]: value }));
      setErrors((current) => ({
        ...current,
        [field]: undefined,
        // Either side of a comparison can put it right.
        ...(field === 'minNozzleTempC' && { maxNozzleTempC: undefined }),
        ...(field === 'remainingWeightG' && { netWeightG: undefined }),
      }));
    },

    /**
     * What to save, or `null` after pointing at what's wrong. `entered` stands
     * in for the typed values when the form works some of them out itself.
     * `onInvalid` runs before the first wrong field gets the focus, to reveal it.
     */
    submit(
      form: HTMLFormElement,
      {
        entered = values,
        onInvalid,
      }: { entered?: SpoolFormValues; onInvalid?: (fields: SpoolField[]) => void } = {},
    ) {
      // One that is already saved has an ID.
      const saved = spool.id ? initial : undefined;
      const found = validateSpoolForm(entered, preferences, saved);
      // A number input reports half-typed text ("1e") as empty, which would
      // otherwise be saved as leaving the field blank.
      for (const input of form.querySelectorAll('input')) {
        if (input.validity.badInput) {
          found[input.id.slice(id.length + 1) as SpoolField] = 'Enter a number.';
        }
      }
      if (Object.keys(found).length === 0) {
        return toSpoolUpdates(initial, entered, spool, preferences);
      }
      showErrors(found, form, onInvalid);
      return null;
    },
  };
}

export type SpoolForm = ReturnType<typeof useSpoolForm>;
