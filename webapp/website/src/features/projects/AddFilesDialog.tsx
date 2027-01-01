import { Button } from '../../components/Button';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/Modal';
import { Radio } from '../../components/Radio';
import { Text } from '../../components/Text';
import type { Question } from './additions';
import { BedPictures } from './BedPictures';
import type { Pictures } from './model/pictures';
import { countOf } from './projectText';
import type { AddFiles } from './useAddFiles';
import styles from './dialogs.module.css';

/** What to ask, and the two answers: first the one that is likely. */
function wording(question: Question): { ask: string; yes: string; no: string } {
  if (question.kind === 'belongs') {
    return {
      ask: `Was ${question.name} sliced from ${question.modelName}?`,
      yes: `Yes, use its grams for ${question.modelName}`,
      no: "No, it's a print of its own",
    };
  }
  return {
    ask: `${question.name} is in this project already`,
    yes: question.isBed ? 'Replace it' : 'Replace it with this version',
    no: 'Keep both',
  };
}

/** What has to be known before the files are added, and which ones can't be. */
export function AddFilesDialog({ adding, pictures }: { adding: AddFiles; pictures: Pictures }) {
  const { waiting, isSaving, error, answer, choices, chooseBed, confirm, close } = adding;
  if (!waiting) return null;
  const { failures, questions, yes, count } = waiting;

  return (
    <Modal
      title={count > 0 ? `Add ${countOf(count, 'file')}` : 'Nothing to add'}
      size="md"
      onCancel={close}
      closeOnEscape={!isSaving}
      footer={
        count > 0 ? (
          <>
            <Button variant="secondary" onClick={close} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              onClick={confirm}
              loading={isSaving}
              disabled={choices.some(({ chosen }) => !chosen)}
            >
              {isSaving ? 'Adding…' : `Add ${countOf(count, 'file')}`}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={close}>
            Close
          </Button>
        )
      }
    >
      <div className={styles.form}>
        {questions.map((question) => {
          const { ask, yes: yesLabel, no } = wording(question);
          const isYes = yes.has(question.id);
          return (
            <fieldset key={question.id} className={styles.question} disabled={isSaving}>
              <legend className={styles.legend}>{ask}</legend>
              <Radio name={question.id} checked={isYes} onChange={() => answer(question.id, true)}>
                {yesLabel}
              </Radio>
              <Radio
                name={question.id}
                checked={!isYes}
                onChange={() => answer(question.id, false)}
              >
                {no}
              </Radio>
            </fieldset>
          );
        })}
        {choices.map(({ id, name, modelName, options, chosen, ...choice }) => (
          <fieldset key={id} className={styles.question} disabled={isSaving}>
            <legend className={styles.legend}>
              Which bed of {modelName} is {name}?
            </legend>
            <div className={styles.beds}>
              <BedPictures
                sliced={choice.picture}
                model={choice.model}
                newModel={choice.newModel}
                options={options}
                chosen={chosen}
                pictures={pictures}
              />
              <div className={styles.question}>
                {options.map(({ number, filaments, replaces }) => (
                  <Radio
                    key={number}
                    name={id}
                    checked={chosen === number}
                    onChange={() => chooseBed(id, number)}
                  >
                    {[
                      `Bed ${number}`,
                      filaments && countOf(filaments, 'filament'),
                      replaces && `replaces ${replaces}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Radio>
                ))}
              </div>
            </div>
          </fieldset>
        ))}
        {failures.length > 0 && (
          <div>
            <p className={styles.legend}>
              {failures.length === 1 ? "This one can't be added:" : "These can't be added:"}
            </p>
            <ul className={styles.list}>
              {failures.map(({ name, message }, i) => (
                <li key={i}>
                  <Text variant="bodySm" as="span">
                    {name}
                  </Text>
                  : {message}
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && <ErrorMessage message={error} />}
      </div>
    </Modal>
  );
}
