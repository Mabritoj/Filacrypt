/** What a part of a model looks like, as far as that's known. */
export type Picture =
  | { state: 'drawn'; url: string }
  | { state: 'drawing' }
  /** It's in a model that isn't the one that is shown in 3D now. */
  | { state: 'closed' };

/** By the key of a filament, or `bedKey`. What isn't in it can't be shown. */
export type Pictures = ReadonlyMap<string, Picture>;

export const bedKey = (fileId: string, bed: number) => `${fileId} bed ${bed}`;
