import React, { useMemo, useState } from 'react';
import type { StoreCategory } from '@shared/types';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, Button, EmptyState, PanelCard } from '../ui';

interface StorePageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const STORE_CATEGORIES: StoreCategory[] = [
  'Móveis',
  'Iluminação',
  'Arquitetura',
  'Decoração',
  'Eletrônicos',
  'Cozinha',
  'Banheiro',
  'Natureza',
  'Outros',
];

type StoreSortMode = 'name' | 'price_asc' | 'price_desc';

export const StorePage: React.FC<StorePageProps> = ({ onNotification }) => {
  const { t } = useTranslation();
  const storeSnapshot = useMansionStore(s => s.storeSnapshot);
  const refreshStore = useMansionStore(s => s.refreshStore);
  const purchaseStoreItem = useMansionStore(s => s.purchaseStoreItem);
  const closeCentral = useMansionStore(s => s.closeCentral);

  const [category, setCategory] = useState<'all' | StoreCategory>('all');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<StoreSortMode>('name');
  const [onlyOwned, setOnlyOwned] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    storeSnapshot?.items[0]?.id ?? null
  );
  const [purchasingId, setPurchasingId] = useState<string | null>(null);

  const items = useMemo(() => storeSnapshot?.items ?? [], [storeSnapshot]);

  const categoryCounts = useMemo(() => {
    const map = new Map<StoreCategory, number>();
    for (const cat of STORE_CATEGORIES) map.set(cat, 0);
    for (const item of items) {
      map.set(item.storeCategory, (map.get(item.storeCategory) ?? 0) + 1);
    }
    return map;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter(item => {
      if (category !== 'all' && item.storeCategory !== category) return false;
      if (onlyOwned && item.ownedQuantity <= 0) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.storeCategory.toLowerCase().includes(q) ||
        item.assetId.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortMode === 'price_asc') return a.price - b.price;
      if (sortMode === 'price_desc') return b.price - a.price;
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [items, category, onlyOwned, search, sortMode]);

  const selectedItem = useMemo(
    () => items.find(i => i.id === selectedItemId) ?? filteredItems[0] ?? null,
    [items, selectedItemId, filteredItems]
  );

  const walletBalance = storeSnapshot?.wallet.balanceCredits ?? 0;

  const handlePurchase = async (itemId: string) => {
    setPurchasingId(itemId);
    try {
      await purchaseStoreItem(itemId, 1);
      onNotification(t.central.store.purchaseSuccess, 'success');
    } catch (err) {
      onNotification(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setPurchasingId(null);
    }
  };

  const handleInstallInBuilder = (itemId: string) => {
    window.dispatchEvent(new CustomEvent('builder:selectItem', { detail: { itemId } }));
    onNotification(t.central.store.installSent, 'success');
    void closeCentral();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, height: '100%' }}>
      {/* Store Header */}
      <PanelCard
        title={t.central.store.title}
        subtitle={t.central.store.subtitle}
        right={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Badge tone="gold" style={{ fontSize: 13, padding: '5px 12px' }}>
              {t.central.store.walletBalance}: {walletBalance} {t.common.credits}
            </Badge>
            <Button size="sm" onClick={() => void refreshStore()}>
              {t.common.refresh}
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <input
            className="mansion-input"
            style={{ flex: '1 1 240px' }}
            placeholder={t.central.store.searchPlaceholder}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <select
            className="mansion-select"
            style={{ width: 210 }}
            value={sortMode}
            onChange={e => setSortMode(e.target.value as StoreSortMode)}
          >
            <option value="name">{t.central.store.sortName}</option>
            <option value="price_asc">{t.central.store.sortPriceAsc}</option>
            <option value="price_desc">{t.central.store.sortPriceDesc}</option>
          </select>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={onlyOwned}
              onChange={e => setOnlyOwned(e.target.checked)}
            />
            {t.central.store.ownedBadge}
          </label>
        </div>
      </PanelCard>

      {/* Main Layout: Categories Sidebar + Items Grid + Inspector */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(190px, 220px) 1fr minmax(260px, 320px)',
          gap: 14,
          flex: 1,
          minHeight: 0,
        }}
      >
        {/* Categories */}
        <PanelCard title="Categorias" style={{ overflowY: 'auto' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              type="button"
              onClick={() => setCategory('all')}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '7px 10px',
                borderRadius: 8,
                cursor: 'pointer',
                border: `1px solid ${category === 'all' ? 'var(--border-gold)' : 'var(--border-subtle)'}`,
                background: category === 'all' ? 'var(--accent-gold-soft)' : 'transparent',
                color: 'var(--text-primary)',
                fontSize: 12.5,
              }}
            >
              <span>{t.central.store.allCategories}</span>
              <span>{items.length}</span>
            </button>
            {STORE_CATEGORIES.map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '7px 10px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  border: `1px solid ${category === cat ? 'var(--border-gold)' : 'var(--border-subtle)'}`,
                  background: category === cat ? 'var(--accent-gold-soft)' : 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: 12.5,
                }}
              >
                <span>{cat}</span>
                <span>{categoryCounts.get(cat) ?? 0}</span>
              </button>
            ))}
          </div>
        </PanelCard>

        {/* Catalog Grid */}
        <div style={{ overflowY: 'auto', minHeight: 0 }}>
          {filteredItems.length === 0 ? (
            <EmptyState title={t.common.noResults} />
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                gap: 12,
              }}
            >
              {filteredItems.map(item => {
                const available = Math.max(0, item.ownedQuantity - item.installedCount);
                const selected = selectedItem?.id === item.id;
                return (
                  <PanelCard
                    key={item.id}
                    interactive
                    onClick={() => setSelectedItemId(item.id)}
                    style={{
                      borderColor: selected ? 'var(--border-gold)' : undefined,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <Badge tone="gold">{item.storeCategory}</Badge>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: 'var(--accent-gold-bright)',
                          }}
                        >
                          {item.price} {t.common.credits}
                        </span>
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 8 }}>
                        {item.name}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                        {item.description}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      <Badge tone={item.ownedQuantity > 0 ? 'success' : 'neutral'}>
                        {t.central.store.ownedBadge}: {item.ownedQuantity}
                      </Badge>
                      <Badge tone={available > 0 ? 'info' : 'neutral'}>
                        {t.central.store.availableToPlace}: {available}
                      </Badge>
                      {!item.modelValid && <Badge tone="danger">Sem asset</Badge>}
                    </div>
                  </PanelCard>
                );
              })}
            </div>
          )}
        </div>

        {/* Item Inspector */}
        <PanelCard title={t.common.details} style={{ overflowY: 'auto' }}>
          {!selectedItem ? (
            <EmptyState title={t.common.noResults} />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <Badge tone="gold">{selectedItem.storeCategory}</Badge>
                <h4 style={{ fontSize: 16, marginTop: 6 }}>{selectedItem.name}</h4>
                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                  {selectedItem.description}
                </p>
              </div>

              {!selectedItem.modelValid && (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--status-danger-bg)',
                    border: '1px solid rgba(215, 109, 112, 0.45)',
                    color: 'var(--status-danger)',
                    fontSize: 12,
                  }}
                >
                  {t.central.store.invalidAssetWarning}
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: 10,
                  borderRadius: 8,
                  background: 'var(--surface-input-background)',
                  fontSize: 12,
                }}
              >
                <div>
                  <strong>{t.central.store.dimensions}:</strong> {selectedItem.dimensions.x} ×{' '}
                  {selectedItem.dimensions.y} × {selectedItem.dimensions.z}m
                </div>
                <div>
                  <strong>{t.central.store.supportType}:</strong> {selectedItem.supportType}
                </div>
                <div>
                  <strong>{t.central.store.allowedFloors}:</strong>{' '}
                  {selectedItem.allowedFloors.join(', ')}
                </div>
                <div>
                  <strong>{t.central.store.ownedBadge}:</strong> {selectedItem.ownedQuantity} •{' '}
                  <strong>{t.central.store.installedBadge}:</strong> {selectedItem.installedCount}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                  Asset: {selectedItem.modelPath}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <Button
                  variant="primary"
                  disabled={
                    !selectedItem.modelValid ||
                    purchasingId === selectedItem.id ||
                    walletBalance < selectedItem.price
                  }
                  onClick={() => void handlePurchase(selectedItem.id)}
                >
                  {t.central.store.buyAction} ({selectedItem.price} {t.common.credits})
                </Button>
                <Button
                  variant="secondary"
                  disabled={
                    !selectedItem.modelValid ||
                    selectedItem.ownedQuantity <= selectedItem.installedCount
                  }
                  onClick={() => handleInstallInBuilder(selectedItem.id)}
                >
                  {t.central.store.installInBuilder}
                </Button>
              </div>
            </div>
          )}
        </PanelCard>
      </div>
    </div>
  );
};
