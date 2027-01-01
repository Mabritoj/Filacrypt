import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, splitError } from '../../api/client';
import { useSetupProfile } from '../../api/user';
import { BrandMark } from '../../components/BrandMark';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { Text } from '../../components/Text';
import { TextInput } from '../../components/TextInput';
import { LIMITS } from '../../utils/limits';
import styles from './Setup.module.css';

const USERNAME_HINT = `${LIMITS.usernameMin} to ${LIMITS.username} letters, numbers, dots, dashes or underscores.`;

export function Setup() {
  const navigate = useNavigate();
  const setupProfile = useSetupProfile();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');

  const { error } = setupProfile;
  const isTaken = error instanceof ApiError && error.code === 'USERNAME_TAKEN';
  const { fields, message } = isTaken
    ? { fields: { name: undefined, username: error.message }, message: undefined }
    : splitError(error, ['name', 'username']);

  /** What was wrong may not be any more. */
  function forgetError() {
    if (error) setupProfile.reset();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    try {
      await setupProfile.mutateAsync({ name, username });
      navigate('/inventory');
    } catch {
      // Shown through setupProfile.error.
    }
  }

  return (
    // Dark, like the sign-in page it comes right after.
    <div className={styles.page} data-theme="dark">
      <Card as="form" padding="none" className={styles.card} onSubmit={handleSubmit}>
        <div>
          <BrandMark className={styles.mark} />
          <Text variant="h1">Welcome to Filacrypt</Text>
          <Text tone="muted" className={styles.subtitle}>
            Let&apos;s set up your profile.
          </Text>
        </div>

        <Field label="Name" error={fields.name}>
          <TextInput
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              forgetError();
            }}
            autoComplete="name"
            maxLength={LIMITS.name}
            required
          />
        </Field>

        <Field label="Username" hint={USERNAME_HINT} error={fields.username}>
          <TextInput
            value={username}
            onChange={(event) => {
              setUsername(event.target.value);
              forgetError();
            }}
            autoComplete="username"
            autoCapitalize="none"
            minLength={LIMITS.usernameMin}
            maxLength={LIMITS.username}
            pattern="[A-Za-z0-9_.\-]+"
            title={USERNAME_HINT}
            required
          />
        </Field>

        {message && <ErrorMessage message={message} />}

        <Button type="submit" loading={setupProfile.isPending}>
          {setupProfile.isPending ? 'Setting up…' : 'Continue'}
        </Button>
      </Card>
    </div>
  );
}
