import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { Avatar } from '../components/Avatar';
import { Badge } from '../components/Badge';
import { BrandMark } from '../components/BrandMark';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Checkbox } from '../components/Checkbox';
import { Disclosure } from '../components/Disclosure';
import { ColorInput } from '../components/ColorInput';
import { Breadcrumb } from '../components/Breadcrumb';
import { ColorSwatch } from '../components/ColorSwatch';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Field } from '../components/Field';
import { EmptyState } from '../components/EmptyState';
import { ErrorMessage } from '../components/ErrorMessage';
import { LoadError } from '../components/LoadError';
import { LoadingSpool } from '../components/LoadingSpool';
import { FileButton } from '../components/FileButton';
import { IconButton } from '../components/IconButton';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  CloseIcon,
  FilterIcon,
  GearIcon,
  GripIcon,
  MinusIcon,
  MoreIcon,
  NfcIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SpoolIcon,
  SwapIcon,
} from '../components/icons';
import { Menu, MenuGroup, MenuItem } from '../components/Menu';
import { Modal } from '../components/Modal';
import { NumberInput } from '../components/NumberInput';
import { Picture, PICTURE_NAMES } from '../components/Picture';
import { Popover } from '../components/Popover';
import { ProgressBar } from '../components/ProgressBar';
import { Radio } from '../components/Radio';
import { SearchInput } from '../components/SearchInput';
import { SegmentedControl } from '../components/SegmentedControl';
import { Select } from '../components/Select';
import { SpoolGraphic } from '../components/SpoolGraphic';
import { SidePanel } from '../components/SidePanel';
import { Slider } from '../components/Slider';
import { Stat } from '../components/Stat';
import { Stepper } from '../components/Stepper';
import { Switch } from '../components/Switch';
import { TabPanel, Tabs } from '../components/Tabs';
import { Text } from '../components/Text';
import { TextInput } from '../components/TextInput';
import styles from './DesignCatalog.module.css';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <Text variant="eyebrow" as="h2" className={styles.sectionTitle}>
        {title}
      </Text>
      {children}
    </section>
  );
}

function FormControls({ idPrefix }: { idPrefix: string }) {
  const [grams, setGrams] = useState(890);
  const [disclosed, setDisclosed] = useState(false);
  const [quantity, setQuantity] = useState(2);
  const [unit, setUnit] = useState<'g' | 'kg'>('g');
  const [color, setColor] = useState('#cf9161');
  const [fate, setFate] = useState('keep');
  const [lowOnly, setLowOnly] = useState(false);
  const [emails, setEmails] = useState(true);
  const [tab, setTab] = useState('general');
  const [search, setSearch] = useState('petg');

  return (
    <>
      <div className={styles.grid}>
        <Field label="Name" hint="Shown to your workspace">
          <TextInput placeholder="Morgan Reyes" />
        </Field>
        <Field label="Username" error="That username is taken">
          <TextInput defaultValue="morgan" />
        </Field>
        <SearchInput label="Search spools" value={search} onValueChange={setSearch} />
        <Field label="Low-stock alert below">
          <NumberInput unit="grams" defaultValue={150} />
        </Field>
        <Field label="Status">
          <Select defaultValue="in_use">
            <option value="in_use">In use</option>
            <option value="stored">Stored</option>
          </Select>
        </Field>
        <Field label="Color">
          <ColorInput value={color} onChange={setColor} />
        </Field>
        <Field label="Bed temp (small)">
          <NumberInput size="sm" defaultValue={60} />
        </Field>
      </div>
      <div className={styles.row}>
        <Stepper label="Quantity" value={quantity} onChange={setQuantity} max={99} />
        <SegmentedControl
          label="Weight unit"
          value={unit}
          onChange={setUnit}
          options={[
            { value: 'g', label: 'Grams' },
            { value: 'kg', label: 'Kilograms' },
          ]}
        />
      </div>
      <div className={styles.row}>
        <Checkbox checked={lowOnly} onChange={(event) => setLowOnly(event.target.checked)}>
          Only show low stock
        </Checkbox>
        <Switch checked={emails} onChange={(event) => setEmails(event.target.checked)}>
          Low-stock emails
        </Switch>
      </div>
      <div className={styles.row}>
        <Radio name={`${idPrefix}-fate`} checked={fate === 'keep'} onChange={() => setFate('keep')}>
          Hand the workspace to someone
        </Radio>
        <Radio
          name={`${idPrefix}-fate`}
          checked={fate === 'delete'}
          onChange={() => setFate('delete')}
        >
          Delete it for everyone
        </Radio>
      </div>
      <div className={styles.row}>
        <ColorSwatch color={color} />
        <ColorSwatch color={color} aria-label="Change color" onClick={() => {}} />
        {['#cf9161', '#3f7fc4', '#2b2a30'].map((hex) => (
          <ColorSwatch
            key={hex}
            color={hex}
            pressed={color === hex}
            aria-label={hex}
            onClick={() => setColor(hex)}
          />
        ))}
        <Avatar name="Morgan Reyes" />
        <Avatar name="Morgan Reyes" size="lg" />
      </div>
      <Field label="Weight left">
        <Slider
          value={grams}
          max={1000}
          onChange={setGrams}
          valueText={`${grams} g`}
          minLabel="Empty"
          maxLabel="1000 g"
        />
      </Field>
      <Disclosure title="Storage" summary="Dry box 2" open={disclosed} onOpenChange={setDisclosed}>
        <Text variant="bodySm">Fields that are only needed now and then.</Text>
      </Disclosure>
      <Tabs
        id={`${idPrefix}-tabs`}
        tabs={[
          { id: 'general', label: 'General' },
          { id: 'members', label: 'Members' },
        ]}
        activeId={tab}
        onChange={setTab}
        actions={
          <Button size="sm" variant="secondary">
            Invite
          </Button>
        }
      />
      <TabPanel tabsId={`${idPrefix}-tabs`} tabId={tab}>
        <Text variant="bodySm">Panel for {tab}. Arrow keys switch tabs.</Text>
      </TabPanel>
    </>
  );
}

function Overlays() {
  const [confirming, setConfirming] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [dark, setDark] = useState(true);

  return (
    <div className={styles.row}>
      <Button variant="destructive" onClick={() => setConfirming(true)}>
        Open confirm
      </Button>
      {confirming && (
        <ConfirmDialog
          title="Delete this spool?"
          confirmLabel="Delete"
          onConfirm={() => setConfirming(false)}
          onCancel={() => setConfirming(false)}
        >
          <p>This can&apos;t be undone. Escape cancels; a backdrop click doesn&apos;t.</p>
        </ConfirmDialog>
      )}
      <Button variant="secondary" onClick={() => setInfoOpen(true)}>
        Open modal
      </Button>
      {infoOpen && (
        <Modal title="About tags" closeOnBackdropClick onCancel={() => setInfoOpen(false)}>
          <p>Escape or a backdrop click closes this one.</p>
        </Modal>
      )}
      <Button variant="secondary" onClick={() => setPanelOpen(true)}>
        Open side panel
      </Button>
      {panelOpen && (
        <SidePanel
          title="Edit spool"
          onClose={() => setPanelOpen(false)}
          footer={<Button onClick={() => setPanelOpen(false)}>Save changes</Button>}
        >
          <p>The body scrolls; the title and the buttons stay put. Full screen on phones.</p>
        </SidePanel>
      )}
      <Menu
        label="Spool options"
        align="start"
        trigger={(triggerProps) => (
          <IconButton
            {...triggerProps}
            label="Spool options"
            variant="outline"
            icon={<MoreIcon size={18} />}
          />
        )}
      >
        <MenuGroup>
          <MenuItem>Edit spool</MenuItem>
          <MenuItem to="/inventory">Inventory</MenuItem>
          <MenuItem checked={dark} onClick={() => setDark((value) => !value)}>
            Dark mode
          </MenuItem>
        </MenuGroup>
        <MenuGroup>
          <MenuItem tone="destructive">Delete spool</MenuItem>
        </MenuGroup>
      </Menu>
      <Popover
        open={popoverOpen}
        onOpenChange={setPopoverOpen}
        label="Filters"
        align="start"
        trigger={(triggerProps) => (
          <Button {...triggerProps} variant="secondary">
            Filters
          </Button>
        )}
      >
        <div className={styles.popoverBody}>
          <Text variant="title" as="p">
            Filters
          </Text>
          <Checkbox defaultChecked>Only show low stock</Checkbox>
          <Button onClick={() => setPopoverOpen(false)}>Apply filters</Button>
        </div>
      </Popover>
    </div>
  );
}

function Catalog({ idPrefix }: { idPrefix: string }) {
  return (
    <>
      <Section title="Text">
        <div className={styles.stack}>
          <Text variant="display">Display</Text>
          <Text variant="h1" as="p">
            Heading 1
          </Text>
          <Text variant="h2" as="p">
            Heading 2
          </Text>
          <Text variant="title" as="p">
            Title
          </Text>
          <Text>Body — Tap a filament roll to your reader and Filacrypt reads the tag.</Text>
          <Text variant="bodySm">Body small</Text>
          <Text variant="meta">Meta</Text>
          <Text variant="label">Label</Text>
          <Text variant="eyebrow" tone="brand">
            Eyebrow
          </Text>
          <div className={styles.row}>
            {(['muted', 'subtle', 'brand', 'warning', 'destructive', 'success'] as const).map(
              (tone) => (
                <Text key={tone} variant="bodySm" tone={tone}>
                  {tone}
                </Text>
              ),
            )}
          </div>
        </div>
      </Section>

      <Section title="Button">
        <div className={styles.row}>
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="dashed" icon={<PlusIcon size={12} />}>
            Empty slot
          </Button>
          <Button variant="destructive">Destructive</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className={styles.row}>
          <Button size="sm">Small</Button>
          <Button size="sm" variant="secondary" icon={<NfcIcon size={14} />}>
            With icon
          </Button>
          <Button size="lg">Large</Button>
          <Button size="xl">Marketing</Button>
          <Button loading>Saving…</Button>
          <Button to="/inventory" variant="secondary">
            Router link
          </Button>
          <Button href="#top" variant="ghost">
            Anchor
          </Button>
          <FileButton variant="secondary" onFiles={() => {}}>
            Choose files
          </FileButton>
        </div>
      </Section>

      <Section title="IconButton & icons">
        <div className={styles.row}>
          <IconButton label="Options" variant="outline" icon={<MoreIcon size={18} />} />
          <IconButton label="More" size="lg" variant="outline" icon={<PlusIcon size={18} />} />
          <IconButton label="Close" icon={<CloseIcon />} />
          <IconButton label="Settings" size="sm" icon={<GearIcon size={14} />} />
          <IconButton label="Switch" size="sm" icon={<SwapIcon size={14} />} />
          <IconButton label="Back" size="sm" to="/inventory" icon={<ChevronLeftIcon />} />
          <SearchIcon />
          <FilterIcon />
          <PencilIcon />
          <PlusIcon />
          <MinusIcon />
          <ChevronDownIcon />
          <GripIcon />
          <span className={styles.brandTone}>
            <NfcIcon size={22} />
          </span>
          <span className={styles.brandTone}>
            <SpoolIcon size={28} />
          </span>
          <BrandMark />
          <BrandMark size="sm" />
        </div>
      </Section>

      <Section title="Breadcrumb">
        <Breadcrumb
          items={[{ label: 'Inventory', to: '/inventory' }, { label: 'Prusament Galaxy Black' }]}
        />
      </Section>

      <Section title="Form controls">
        <FormControls idPrefix={idPrefix} />
      </Section>

      <Section title="Overlays">
        <Overlays />
      </Section>

      <Section title="Badge">
        <div className={styles.row}>
          <Badge>PLA</Badge>
          <Badge size="sm">PETG</Badge>
          <Badge tone="warning" size="sm">
            Low
          </Badge>
          <Badge tone="brand">Glitter</Badge>
          <Badge variant="status" tone="success">
            Healthy
          </Badge>
          <Badge variant="status" tone="warning">
            Needs attention
          </Badge>
          <Badge variant="status" tone="success" size="sm">
            Verified
          </Badge>
          <Badge variant="status" tone="warning" size="lg">
            Low stock
          </Badge>
        </div>
      </Section>

      <Section title="SpoolGraphic">
        <div className={styles.row}>
          <SpoolGraphic
            colorHex="#cf9161"
            remainingWeightG={720}
            netWeightG={1000}
            className={styles.spool}
          />
          <SpoolGraphic
            colorHex="#26272f"
            remainingWeightG={90}
            netWeightG={750}
            className={styles.spool}
          />
          <SpoolGraphic
            colorHex="#cf9161"
            remainingWeightG={720}
            netWeightG={1000}
            inked
            className={styles.spool}
          />
        </div>
      </Section>

      <Section title="Card & Stat">
        <div className={styles.grid}>
          <Card padding="sm">
            <Stat size="lg" label="Filament remaining" value="1910" unit="g" />
          </Card>
          <Card padding="sm">
            <Stat size="lg" label="Low stock" value={2} tone="warning" />
          </Card>
          <Card padding="sm" tone="sunken">
            <Stat label="Net weight" value="1000 g" />
          </Card>
          <Card padding="sm" tone="sunken">
            <Stat size="sm" label="Last scanned" value="108 days ago" />
          </Card>
          <Card as="button" type="button" interactive tone="empty" padding="sm">
            <Text variant="bodySm">Empty, waiting for something</Text>
          </Card>
        </div>
        <div className={styles.grid}>
          <Card as={Link} to="/inventory" interactive padding="sm">
            <Text variant="title" as="span">
              Interactive card (link)
            </Text>
            <Text variant="meta" as="p">
              Hover me
            </Text>
          </Card>
          <Card tone="accent">
            <Text variant="title" as="span">
              Accent
            </Text>
          </Card>
          <Card tone="warning">
            <Text variant="bodySm">Something is missing, and can be added here</Text>
          </Card>
          <Card tone="destructive" padding="lg">
            <Text variant="title" as="span">
              Destructive, large
            </Text>
          </Card>
        </div>
      </Section>

      <Section title="ProgressBar">
        <div className={styles.stack}>
          <ProgressBar label="Remaining" value={72} />
          <ProgressBar label="Low" value={12} tone="warning" />
          <ProgressBar label="Memory used" value={168} max={316} size="sm" />
        </div>
      </Section>

      <Section title="LoadingSpool">
        <div className={styles.row}>
          <LoadingSpool message="Loading projects…" />
          <LoadingSpool message="Loading spools…" size="sm" />
          <Button loading>Saving…</Button>
        </div>
      </Section>

      <Section title="Alert">
        <div className={styles.stack}>
          <Alert tone="error">That code&apos;s wrong or expired. Try again.</Alert>
          <Alert tone="warning">This spool is running low.</Alert>
          <Alert tone="success">Added to inventory.</Alert>
          <Alert>Tags written by other apps may be missing fields.</Alert>
          <ErrorMessage message="The history didn't load." onRetry={() => {}} />
        </div>
      </Section>

      <Section title="Picture">
        <div className={styles.row}>
          {PICTURE_NAMES.map((name) => (
            <Picture key={name} name={name} lazy />
          ))}
        </div>
      </Section>

      <Section title="EmptyState & LoadError">
        <div className={styles.row}>
          <EmptyState
            picture="inventory"
            title="No spools yet"
            action={<Button to="/scan">Add your first spool</Button>}
          >
            Add one to keep track of what&apos;s left on it.
          </EmptyState>
          <LoadError message="Your inventory didn't load." onRetry={() => {}} />
        </div>
      </Section>
    </>
  );
}

/**
 * Dev-only catalog of the design-system primitives, in both themes side by
 * side. Mounted at /__design only when `import.meta.env.DEV` (see App.tsx),
 * so it never ships. Check it at phone and tablet widths too.
 */
export function DesignCatalog() {
  return (
    <div id="top" className={styles.page}>
      {(['dark', 'light'] as const).map((theme) => (
        <div key={theme} data-theme={theme} className={styles.theme}>
          <Text variant="h1" className={styles.themeTitle}>
            {theme} theme
          </Text>
          <Catalog idPrefix={theme} />
        </div>
      ))}
    </div>
  );
}
