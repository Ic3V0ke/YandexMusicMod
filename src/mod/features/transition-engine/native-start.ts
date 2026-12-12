/** An already-assigned native source is authoritative when its start position is valid. */
export function keepPendingNativeStart(validPosition: boolean, original: string, assigned: string,
  mediaError: boolean, ended: boolean): boolean {
  return validPosition && !!assigned && assigned !== original && !mediaError && !ended;
}
