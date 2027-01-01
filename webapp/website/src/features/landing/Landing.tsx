import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { BrandMark } from '../../components/BrandMark';
import { Button } from '../../components/Button';
import { Picture, type PictureName } from '../../components/Picture';
import { ProgressBar } from '../../components/ProgressBar';
import { Text } from '../../components/Text';
import { useSession } from '../../hooks/useSession';
import { SAMPLE_FILAMENTS, type SampleFilament } from './sampleFilaments';
import { SpoolDemo } from './SpoolDemo';
import { SpoolShelf } from './SpoolShelf';
import styles from './Landing.module.css';

interface Step {
  n: string;
  picture: PictureName;
  title: string;
  body: string;
}

interface Feature {
  title: string;
  body: string;
  /** A small decorative sample of what the feature shows in the app. */
  sample: ReactNode;
}

const steps: Step[] = [
  {
    n: '1',
    picture: 'stepTap',
    title: 'Tap the tag',
    body: 'Hold any NFC-tagged spool to your reader. Filacrypt reads the OpenPrintTag instantly.',
  },
  {
    n: '2',
    picture: 'stepTrack',
    title: 'Track what’s left',
    body: 'Log a print and its grams come off the spool. Length and percentage follow.',
  },
  {
    n: '3',
    picture: 'stepLow',
    title: 'Know what’s low',
    body: 'Set your limit once. Any spool that drops below it is flagged in your inventory.',
  },
];

const SHELF_SWATCHES = ['#cf9161', '#2b2a30', '#3f7fc4', '#ece8e2', '#b8323a', '#5d8a56'];

const features: Feature[] = [
  {
    title: 'Live remaining',
    body: 'See grams, meters and percentage left on every spool at a glance.',
    sample: (
      <>
        <ProgressBar value={72} label="Filament remaining" className={styles.sampleBar} />
        720 g
      </>
    ),
  },
  {
    title: 'Low-stock alerts',
    body: 'Get flagged before a roll runs out mid-print.',
    sample: (
      <>
        <Badge variant="status" tone="warning" size="lg">
          Low stock
        </Badge>
        90 g
      </>
    ),
  },
  {
    title: 'Drying settings',
    body: 'Drying temperature and time for each spool, right beside its print settings.',
    sample: (
      <>
        <span className={styles.sampleValue}>45 °C</span>
        <span className={styles.sampleValue}>6 hours</span>
      </>
    ),
  },
  {
    title: 'Print settings on hand',
    body: 'Nozzle, bed, chamber and flow, read from the tag and ready when you slice.',
    sample: (
      <>
        <span className={styles.sampleValue}>Nozzle 215</span>
        <span className={styles.sampleValue}>Bed 60</span>
      </>
    ),
  },
  {
    title: 'Projects',
    body: 'Add a 3MF to see it in 3D, every color it needs, and which of your spools match.',
    sample: (
      <>
        <span className={styles.sampleValue}>sailboat.3mf</span>
        <span className={styles.sampleValue}>3 colors</span>
      </>
    ),
  },
  {
    title: 'Your whole shelf',
    body: 'Search and filter by brand, material and color across your inventory.',
    sample: SHELF_SWATCHES.map((colorHex) => (
      <span
        key={colorHex}
        className={styles.sampleSwatch}
        style={{ '--swatch': colorHex } as CSSProperties}
      />
    )),
  },
];

export function Landing() {
  const session = useSession();
  const [filament, setFilament] = useState<SampleFilament>(SAMPLE_FILAMENTS[0]);

  if (session === 'signedIn') return <Navigate to="/inventory" replace />;

  return (
    // The marketing page is always dark, whatever the app theme.
    <div id="top" className={styles.page} data-theme="dark">
      <div className={`app-container ${styles.container}`}>
        <header className={styles.nav}>
          <div className={styles.navBrand}>
            <BrandMark />
            <span className={styles.navName}>Filacrypt</span>
          </div>
          <nav className={styles.navLinks}>
            <a className={styles.navLink} href="#how">
              How it works
            </a>
            <a className={styles.navLink} href="#features">
              Features
            </a>
            <a className={styles.navLink} href="#standard">
              OpenPrintTag
            </a>
            <Link className={styles.navLink} to="/inventory">
              Sign in
            </Link>
            <Button to="/inventory" size="lg">
              Get started
            </Button>
          </nav>
        </header>

        <section className={styles.hero}>
          <div>
            <h1 className={styles.heroTitle}>Every spool, tracked to the gram.</h1>
            <p className={styles.heroSubtitle}>
              Tap a filament roll to your reader and Filacrypt reads the tag, logs what’s left, and
              remembers every setting. No spreadsheets, no guessing.
            </p>
            <div className={styles.heroActions}>
              <Button to="/inventory" size="xl">
                Start your inventory
              </Button>
              <Button href="#how" variant="secondary" size="xl">
                See how it works
              </Button>
            </div>
            <p className={styles.heroNote}>Works with any NFC-tagged spool</p>
          </div>

          <SpoolDemo filament={filament} onFilamentChange={setFilament} />
        </section>

        <section id="how" className={styles.section}>
          <Text variant="eyebrow" tone="brand" as="p" className={styles.eyebrow}>
            How it works
          </Text>
          <h2 className={styles.sectionTitle}>From roll to record in three steps.</h2>
          <ol className={styles.stepsGrid}>
            {steps.map((step) => (
              <li key={step.n} className={styles.stepCard}>
                <div className={styles.stepPicture}>
                  <Picture name={step.picture} lazy />
                </div>
                <div>
                  <div className={styles.stepNumber} aria-hidden="true">
                    {step.n}
                  </div>
                  <h3 className={styles.stepTitle}>{step.title}</h3>
                  <p className={styles.stepBody}>{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className={styles.section}>
          <Text variant="eyebrow" tone="brand" as="p" className={styles.eyebrow}>
            Features
          </Text>
          <h2 className={styles.sectionTitle}>Built for the way you actually print.</h2>
          <div className={styles.featuresGrid}>
            {features.map((feature) => (
              <div key={feature.title} className={styles.feature}>
                <div className={styles.sample} aria-hidden="true">
                  {feature.sample}
                </div>
                <h3 className={styles.featureTitle}>{feature.title}</h3>
                <p className={styles.featureBody}>{feature.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="standard" className={styles.standardBand}>
          <div>
            <Text variant="eyebrow" as="p" className={styles.eyebrow}>
              Open standard
            </Text>
            <h2 className={styles.standardTitle}>Powered by OpenPrintTag.</h2>
            <p className={styles.standardBody}>
              Filacrypt reads the open OpenPrintTag standard, so brand, material, color,
              temperatures, weight and drying data all come straight off the tag. No vendor lock-in,
              no manual entry.
            </p>
          </div>
          <dl className={styles.tagData}>
            {tagFields(filament).map((field) => (
              <div key={field.label} className={styles.tagRow}>
                <dt>{field.label}</dt>
                <dd>{field.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={styles.finalCta}>
          <SpoolShelf />
          <h2 className={styles.finalCtaTitle}>Know exactly what’s on your shelf.</h2>
          <p className={styles.finalCtaBody}>Start tracking your filament in minutes.</p>
          <Button to="/inventory" size="xl">
            Get started
          </Button>
        </section>

        <footer className={styles.footer}>
          <div className={styles.footerBrand}>
            <BrandMark size="sm" />
            <span>Filacrypt · filacrypt.com</span>
          </div>
          <a className={styles.navLink} href="#top">
            Back to top
          </a>
        </footer>
      </div>
    </div>
  );
}

/** What the sample spool's tag would hold; the color follows the hero's pick. */
function tagFields(filament: SampleFilament) {
  return [
    { label: 'Brand & material', value: 'Prusament PLA' },
    { label: 'Color & finish', value: filament.name },
    { label: 'Net / spool weight', value: '1000 g / 193 g' },
    { label: 'Nozzle / bed temps', value: '215 °C / 60 °C' },
    { label: 'Drying profile', value: '45 °C for 6 hours' },
  ];
}
