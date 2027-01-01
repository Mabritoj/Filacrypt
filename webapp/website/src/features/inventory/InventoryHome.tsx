import { useMemo, useState } from 'react';
import type { MaterialType } from '../../api/types';
import { usePrinters } from '../../api/printers';
import { useSpools } from '../../api/spools';
import { usePreferences, useUpdateUserPreferences } from '../../api/user';
import { useWorkspace } from '../../api/workspace';
import { AppHeader } from '../../components/AppHeader';
import { EmptyState } from '../../components/EmptyState';
import { ErrorMessage } from '../../components/ErrorMessage';
import { LoadError } from '../../components/LoadError';
import { LoadingSpool } from '../../components/LoadingSpool';
import { PageShell } from '../../components/PageShell';
import { Popover } from '../../components/Popover';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { canFilament } from '../../utils/permissions';
import { formatWeight } from '../../utils/units';
import { retryFailed } from '../../utils/retryFailed';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { FilterIcon } from '../../components/icons';
import { Pagination } from '../../components/Pagination';
import { SearchInput } from '../../components/SearchInput';
import { Text } from '../../components/Text';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { useIsPhone } from '../../hooks/useMediaQuery';
import { FilterPanel } from './FilterPanel';
import { sectionsOnPage, sectionSpools, toMaterialOrder } from './materialSections';
import { SpoolSections } from './SpoolSections';
import { useSpoolFilters } from './useSpoolFilters';
import styles from './InventoryHome.module.css';

const PAGE_SIZE = 24;

export function InventoryHome() {
  const workspaceId = useWorkspaceId();
  const preferences = usePreferences();
  const spoolsQuery = useSpools(workspaceId ?? '');
  const workspaceQuery = useWorkspace(workspaceId ?? '');
  // Only a label on the cards, so the page doesn't wait for it.
  const { data: printers } = usePrinters(workspaceId ?? '');
  const isPhone = useIsPhone();
  const [search, setSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [page, setPage] = useState(1);
  // A new order shows at once; the saved one takes over when the request is done.
  const [pendingOrder, setPendingOrder] = useState<MaterialType[] | null>(null);
  const updatePreferences = useUpdateUserPreferences();

  const spoolsData = spoolsQuery.data;
  const spools = useMemo(() => spoolsData ?? [], [spoolsData]);
  const printerNames = useMemo(
    () => new Map((printers ?? []).map(({ id, name }) => [id, name])),
    [printers],
  );
  const lowStockThresholdG = workspaceQuery.data?.lowStockThresholdG ?? 0;

  const {
    filters,
    filteredSpools,
    availableMaterialTypes,
    availableTags,
    availableColors,
    availableBrands,
    activeFilterCount,
    toggleMaterialType,
    toggleTag,
    toggleColor,
    setBrand,
    toggleLowStockOnly,
    resetFilters,
  } = useSpoolFilters(spools, lowStockThresholdG, search);

  const totalRemainingG = useMemo(
    () => spools.reduce((sum, spool) => sum + spool.remainingWeightG, 0),
    [spools],
  );
  const lowStockCount = useMemo(
    () => spools.filter((spool) => spool.remainingWeightG < lowStockThresholdG).length,
    [spools, lowStockThresholdG],
  );

  const materialOrder = pendingOrder ?? preferences.materialOrder;
  const sections = useMemo(
    () => sectionSpools({ spools, visible: filteredSpools, materialOrder, lowStockThresholdG }),
    [spools, filteredSpools, materialOrder, lowStockThresholdG],
  );

  const totalPages = Math.max(1, Math.ceil(filteredSpools.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageSections = sectionsOnPage(sections, pageStart, PAGE_SIZE);

  const showLowStock = lowStockCount > 0 || filters.lowStockOnly;
  // Search and filters hide sections, so ordering them only makes sense without.
  const canReorder = activeFilterCount === 0 && !search.trim();

  function saveOrder(order: MaterialType[]) {
    setPendingOrder(order);
    updatePreferences.mutate({ materialOrder: order }, { onSettled: () => setPendingOrder(null) });
  }

  function updateSearch(value: string) {
    setSearch(value);
    setPage(1);
  }

  if (spoolsQuery.isPending || workspaceQuery.isPending) {
    return (
      <PageShell centered header={<AppHeader />}>
        <LoadingSpool message="Loading inventory…" />
      </PageShell>
    );
  }

  if (spoolsQuery.isLoadingError || workspaceQuery.isLoadingError) {
    return (
      <PageShell centered header={<AppHeader />}>
        <LoadError
          message="Your inventory didn't load."
          onRetry={() => retryFailed([spoolsQuery, workspaceQuery])}
        />
      </PageShell>
    );
  }

  // Nothing to search, filter or page through yet.
  if (spools.length === 0) {
    const canAdd = canFilament(workspaceQuery.data, 'create');
    return (
      <PageShell>
        <AppHeader showAddSpool={false} />
        <div className={styles.titleRow}>
          <Text variant="h1">Inventory</Text>
        </div>
        <EmptyState
          picture="inventory"
          title="No spools yet"
          action={canAdd && <Button to="/scan">Add your first spool</Button>}
        >
          {canAdd
            ? "Add one to keep track of what's left on it."
            : 'Spools added to this workspace will show up here.'}
        </EmptyState>
      </PageShell>
    );
  }

  const searchInput = (
    <SearchInput label="Search spools" value={search} onValueChange={updateSearch} />
  );
  const filterControl = (
    <Popover
      open={filterOpen}
      onOpenChange={setFilterOpen}
      label="Filters"
      width={344}
      className={styles.filterPopover}
      trigger={(triggerProps) => (
        <Button {...triggerProps} variant="secondary" icon={<FilterIcon />}>
          {isPhone ? <VisuallyHidden>Filters</VisuallyHidden> : 'Filters'}
          {activeFilterCount > 0 && <span className={styles.filterCount}>{activeFilterCount}</span>}
        </Button>
      )}
    >
      <FilterPanel
        availableMaterialTypes={availableMaterialTypes}
        availableTags={availableTags}
        availableColors={availableColors}
        availableBrands={availableBrands}
        materialTypes={filters.materialTypes}
        tags={filters.tags}
        colors={filters.colors}
        brand={filters.brand}
        lowStockOnly={filters.lowStockOnly}
        onToggleMaterialType={toggleMaterialType}
        onToggleTag={toggleTag}
        onToggleColor={toggleColor}
        onSetBrand={setBrand}
        onToggleLowStockOnly={toggleLowStockOnly}
        onReset={resetFilters}
        onClose={() => setFilterOpen(false)}
      />
    </Popover>
  );

  return (
    <PageShell>
      {/* Phones have no room for search in the bar, so it gets a row of its own there. */}
      <AppHeader search={isPhone ? undefined : searchInput} />

      <div className={styles.titleRow}>
        <div>
          <Text variant="h1">Inventory</Text>
          <Text variant="bodySm" tone="muted" className={styles.summary}>
            {spools.length} {spools.length === 1 ? 'spool' : 'spools'},{' '}
            {formatWeight(totalRemainingG, preferences.weightUnit)} left
          </Text>
        </div>
        <div className={styles.controls}>
          {showLowStock && (
            <Chip
              size="lg"
              tone="warning"
              pressed={filters.lowStockOnly}
              onClick={() => {
                toggleLowStockOnly();
                setPage(1);
              }}
            >
              {lowStockCount} low
            </Chip>
          )}
          {!isPhone && filterControl}
        </div>
      </div>

      {isPhone && (
        <div className={styles.phoneSearch}>
          {searchInput}
          {filterControl}
        </div>
      )}

      {updatePreferences.isError && (
        <ErrorMessage message="Couldn't save the new order. Try again." />
      )}

      {filteredSpools.length === 0 ? (
        <Text tone="muted" className={styles.empty}>
          No spools match your search or filters.
        </Text>
      ) : (
        <SpoolSections
          sections={pageSections}
          printerNames={printerNames}
          lowStockThresholdG={lowStockThresholdG}
          weightUnit={preferences.weightUnit}
          temperatureUnit={preferences.temperatureUnit}
          canReorder={canReorder}
          onReorder={(moved) => saveOrder(toMaterialOrder(sections, moved, materialOrder))}
          onUseAutomaticOrder={materialOrder.length > 0 ? () => saveOrder([]) : undefined}
        />
      )}

      <div className={styles.pagination}>
        <Text variant="meta" as="span">
          Showing {filteredSpools.length === 0 ? 0 : pageStart + 1}–
          {Math.min(pageStart + PAGE_SIZE, filteredSpools.length)} of {filteredSpools.length}
        </Text>
        <Pagination
          page={currentPage}
          pageCount={totalPages}
          onPageChange={setPage}
          label="Inventory pages"
        />
      </div>
    </PageShell>
  );
}
