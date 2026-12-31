import { Link } from 'react-router-dom';
import styles from './Breadcrumb.module.css';

export interface BreadcrumbItem {
  label: string;
  /** Leave out for the page itself. */
  to?: string;
}

export interface BreadcrumbProps {
  /** From the main page down to this one. */
  items: BreadcrumbItem[];
}

/** Where a page is, with a link to each page above it. `AppHeader` places it. */
export function Breadcrumb({ items }: BreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
      <ol className={styles.items}>
        {items.map(({ label, to }) => (
          <li key={label} className={to ? styles.item : styles.current}>
            {to ? (
              <Link to={to} className={styles.link}>
                {label}
              </Link>
            ) : (
              <span aria-current="page">{label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
