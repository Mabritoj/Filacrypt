import type { AnyCaller, ConnectionCaller } from '../types.js';

export const isConnection = (caller: AnyCaller): caller is ConnectionCaller => 'connectionId' in caller;

/** Who did it, as stored with a load or a print. */
export const actorId = (caller: AnyCaller): string => (isConnection(caller) ? `connection:${caller.connectionId}` : caller.userId);

/** Stands for a connection's printer on its prints for as long as nobody matched it. Never a real printer's ID. */
export const unmatchedPrinterId = (connectionId: string, id: string) => `${connectionId}:${id}`;
