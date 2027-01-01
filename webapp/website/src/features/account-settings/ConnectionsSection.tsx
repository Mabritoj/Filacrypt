import { useId, useState } from 'react';
import { useConnections, useDeleteConnection, useMatchPrinter } from '../../api/connections';
import { usePrinters } from '../../api/printers';
import type { Connection, ConnectionPrinter, Printer } from '../../api/types';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorMessage } from '../../components/ErrorMessage';
import { LoadingSpool } from '../../components/LoadingSpool';
import { Select } from '../../components/Select';
import { Text } from '../../components/Text';
import { formatRelativeTime } from '../../utils/format';
import { retryFailed } from '../../utils/retryFailed';
import { AddConnectionDialog } from './AddConnectionDialog';
import styles from './ConnectionsSection.module.css';

const LEFT_OUT = 'left_out';

export interface ConnectionsSectionProps {
  workspaceId: string;
}

/** Other programs that load spools and report prints, and which printers theirs are. */
export function ConnectionsSection({ workspaceId }: ConnectionsSectionProps) {
  const headingId = useId();
  const connectionsQuery = useConnections(workspaceId);
  const printersQuery = usePrinters(workspaceId);
  const { data: connections } = connectionsQuery;
  const { data: printers } = printersQuery;
  const failed = connectionsQuery.isLoadingError || printersQuery.isLoadingError;
  const deleteConnection = useDeleteConnection(workspaceId);
  const [adding, setAdding] = useState(false);
  const [disconnecting, setDisconnecting] = useState<Connection | null>(null);

  return (
    <Card as="section" padding="lg" aria-labelledby={headingId}>
      <div className={styles.header}>
        <div className={styles.intro}>
          <Text variant="title" as="h2" id={headingId}>
            Connections
          </Text>
          <Text variant="meta" as="p">
            Let another program, such as a Prusa Connect plugin, load spools and report prints for
            you. It can&apos;t see your inventory, members or settings.
          </Text>
        </div>
        <Button onClick={() => setAdding(true)}>Add connection</Button>
      </div>

      {failed && (
        <ErrorMessage
          message="Your connections didn't load."
          onRetry={() => retryFailed([connectionsQuery, printersQuery])}
        />
      )}
      {!failed && !(connections && printers) && (
        <LoadingSpool message="Loading connections…" size="sm" className={styles.loading} />
      )}
      {connections && printers && connections.length > 0 && (
        <ul className={styles.list}>
          {connections.map((connection) => (
            <Card as="li" key={connection.id} padding="md">
              <div className={styles.connection}>
                <div className={styles.intro}>
                  <Text as="h3" className={styles.name}>
                    {connection.name}
                  </Text>
                  <Text variant="meta" as="p">
                    {connection.lastUsedAt
                      ? `Last used ${formatRelativeTime(connection.lastUsedAt).toLowerCase()}`
                      : 'Not used yet'}
                  </Text>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Disconnect ${connection.name}`}
                  onClick={() => {
                    deleteConnection.reset();
                    setDisconnecting(connection);
                  }}
                >
                  Disconnect
                </Button>
              </div>
              <ConnectionPrinters
                workspaceId={workspaceId}
                connection={connection}
                printers={printers}
              />
            </Card>
          ))}
        </ul>
      )}

      {adding && <AddConnectionDialog workspaceId={workspaceId} onClose={() => setAdding(false)} />}
      {disconnecting && (
        <ConfirmDialog
          title={`Disconnect ${disconnecting.name}?`}
          confirmLabel="Disconnect"
          pendingLabel="Disconnecting…"
          pending={deleteConnection.isPending}
          error={deleteConnection.error?.message}
          onConfirm={() =>
            deleteConnection.mutate(disconnecting.id, { onSuccess: () => setDisconnecting(null) })
          }
          onCancel={() => setDisconnecting(null)}
        >
          <p>
            Its code stops working right away. To connect it again you need a new one. Prints it
            already reported stay.
          </p>
        </ConfirmDialog>
      )}
    </Card>
  );
}

interface ConnectionPrintersProps {
  workspaceId: string;
  connection: Connection;
  printers: Printer[];
}

/** Which of our printers each of a connection's printers is. A choice is saved at once. */
function ConnectionPrinters({ workspaceId, connection, printers }: ConnectionPrintersProps) {
  const matchPrinter = useMatchPrinter(workspaceId);
  const waiting = connection.printers.some(({ status }) => status === 'waiting');
  const isTaken = (printer: Printer, by: ConnectionPrinter) =>
    connection.printers.some(({ id, printerId }) => id !== by.id && printerId === printer.id);

  if (connection.printers.length === 0) {
    return (
      <Text variant="bodySm" tone="muted" className={styles.hint}>
        Its printers show up here once it has reported them.
      </Text>
    );
  }
  return (
    <>
      <Text variant="bodySm" tone={waiting ? 'warning' : 'muted'} className={styles.hint}>
        {waiting
          ? 'Say which printer each one is. Until then, its prints need a spool.'
          : 'Which printer each one is. Prints from one you leave out are ignored.'}
      </Text>
      <ul className={styles.printers}>
        {connection.printers.map((theirs) => {
          // Shows the new choice while it's being saved.
          const choice = matchPrinter.isPending ? matchPrinter.variables : undefined;
          const saved = theirs.status === 'left_out' ? LEFT_OUT : (theirs.printerId ?? '');
          const value = choice?.id === theirs.id ? (choice.printerId ?? LEFT_OUT) : saved;
          return (
            <li key={theirs.id} className={styles.printer}>
              <Text as="span" className={styles.printerName}>
                {theirs.name}
              </Text>
              <Select
                aria-label={`Printer for ${theirs.name}`}
                className={styles.select}
                value={value}
                disabled={matchPrinter.isPending}
                onChange={({ target }) =>
                  matchPrinter.mutate({
                    connectionId: connection.id,
                    id: theirs.id,
                    printerId: target.value === LEFT_OUT ? null : target.value,
                  })
                }
              >
                {theirs.status === 'waiting' && (
                  <option value="" disabled>
                    Choose a printer
                  </option>
                )}
                {printers.map((printer) => (
                  <option key={printer.id} value={printer.id} disabled={isTaken(printer, theirs)}>
                    {printer.name}
                  </option>
                ))}
                <option value={LEFT_OUT}>Leave out</option>
              </Select>
            </li>
          );
        })}
      </ul>
      {matchPrinter.isError && <ErrorMessage message={matchPrinter.error.message} />}
    </>
  );
}
