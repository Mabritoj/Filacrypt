/** Whether an Authorization header holds a connection's key (made by connection-service) rather than a person's sign-in token. */
export const isConnectionKey = (authorization: string | undefined): authorization is string => authorization?.startsWith('Bearer filacrypt_') ?? false;
