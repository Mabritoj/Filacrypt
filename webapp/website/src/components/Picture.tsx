import error from '../assets/pictures/error.webp';
import inventory from '../assets/pictures/inventory.webp';
import notFound from '../assets/pictures/not-found.webp';
import printers from '../assets/pictures/printers.webp';
import projects from '../assets/pictures/projects.webp';
import stepLow from '../assets/pictures/step-low.webp';
import stepTap from '../assets/pictures/step-tap.webp';
import stepTrack from '../assets/pictures/step-track.webp';
import { cx } from '../utils/cx';
import styles from './Picture.module.css';

/** The size each is shown at, on the widest screen. The files are twice as large. */
const PICTURES = {
  inventory: { src: inventory, width: 380, height: 222 },
  printers: { src: printers, width: 215, height: 250 },
  projects: { src: projects, width: 400, height: 163 },
  notFound: { src: notFound, width: 360, height: 227 },
  error: { src: error, width: 219, height: 270 },
  stepTap: { src: stepTap, width: 272, height: 210 },
  stepTrack: { src: stepTrack, width: 340, height: 169 },
  stepLow: { src: stepLow, width: 340, height: 174 },
};

export type PictureName = keyof typeof PICTURES;

export const PICTURE_NAMES = Object.keys(PICTURES) as PictureName[];

export interface PictureProps {
  name: PictureName;
  /** Wait until it's about to be seen: for one further down a long page. */
  lazy?: boolean;
  className?: string;
}

/**
 * One of the brand's drawings. Its cream edge makes it work on any ground, in
 * both themes. Decorative: the words beside it say what it shows. How they're
 * drawn, and where one belongs, is in `docs/brand.md`.
 */
export function Picture({ name, lazy, className }: PictureProps) {
  return (
    <img
      {...PICTURES[name]}
      alt=""
      loading={lazy ? 'lazy' : undefined}
      className={cx(styles.picture, className)}
    />
  );
}
