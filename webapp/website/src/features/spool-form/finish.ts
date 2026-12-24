import type { MaterialTag } from '../../api/types';

/**
 * The tags that describe how a filament looks, most visually defining first.
 * A spool carries a whole list of properties, but only the first one shows as
 * its finish, so it should be the one a person would call it by.
 */
const LOOKS: MaterialTag[] = [
  'glitter',
  'silk',
  'matte',
  'iridescent',
  'pearlescent',
  'translucent',
  'transparent',
  'glow_in_the_dark',
  'neon',
  'gradual_color_change',
  'temperature_color_change',
  'illuminescent_color_change',
  'coextruded',
  'without_pigments',
];

/** The tags with the best one to call the finish first. The rest keep their order. */
export function finishFirst(tags: MaterialTag[]): MaterialTag[] {
  const finish = LOOKS.find((look) => tags.includes(look));
  return finish ? [finish, ...tags.filter((tag) => tag !== finish)] : tags;
}

/**
 * The tags after picking a finish, or none (`''`). It takes the place of the
 * old one, unless that was never about looks: a matte spool can still contain
 * carbon fiber.
 */
export function withFinish(tags: MaterialTag[], finish: MaterialTag | ''): MaterialTag[] {
  const [previous, ...others] = tags;
  if (finish === '') return others;
  const kept = LOOKS.includes(previous) ? others : tags;
  return [finish, ...kept.filter((tag) => tag !== finish)];
}
