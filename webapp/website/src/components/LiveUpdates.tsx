import { useLiveUpdates } from '../hooks/useLiveUpdates';

/** Listens for live updates while it's on the page. Shows nothing itself. */
export function LiveUpdates() {
  useLiveUpdates();
  return null;
}
