/**
 * Unified Store Service — AI MANSION
 * Reads real build catalog metadata from godot/assets/build_catalog and surfaces,
 * validates that referenced 3D assets exist on disk, manages credits wallet and
 * item ownership independently from construction placement/installation.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type {
  StoreCatalogItem,
  StoreCategory,
  StoreSnapshot,
  StoreTransaction,
  StoreWallet,
} from '@shared/types';
import { AppError, generateUUID, NotFoundError, ValidationError } from '@shared/utils';
import type { MansionDatabase } from '../persistence/database';

interface RawCatalogJson {
  id?: string;
  name?: string;
  category?: string;
  description?: string;
  model_path?: string;
  dimensions?: { x?: number; y?: number; z?: number };
  support_type?: string;
  allowed_floors?: number[];
  snap_points?: Array<{ name?: string; role?: string }>;
  thumbnail_path?: string;
}

const SURFACE_META: Array<{
  id: string;
  name: string;
  description: string;
  dimensions: { x: number; y: number; z: number };
  price: number;
  starterQty: number;
}> = [
  {
    id: 'surface_wood',
    name: 'Piso Madeira Nobre (1×1m)',
    description: 'Revestimento modular de madeira nobre com autotiling automático.',
    dimensions: { x: 1, y: 0.04, z: 1 },
    price: 45,
    starterQty: 12,
  },
  {
    id: 'surface_marble',
    name: 'Piso Mármore Clássico (2×2m)',
    description: 'Ladrilho amplo em mármore claro para salões e entradas.',
    dimensions: { x: 2, y: 0.04, z: 2 },
    price: 85,
    starterQty: 8,
  },
  {
    id: 'surface_stone',
    name: 'Piso Pedra Externa (1×1m)',
    description: 'Pavimentação modular em pedra para pátios e caminhos.',
    dimensions: { x: 1, y: 0.04, z: 1 },
    price: 40,
    starterQty: 12,
  },
  {
    id: 'surface_grass',
    name: 'Gramado Modular (1×1m)',
    description: 'Placa viva de jardim estilizada com transição automática.',
    dimensions: { x: 1, y: 0.04, z: 1 },
    price: 30,
    starterQty: 16,
  },
  {
    id: 'surface_dirt',
    name: 'Solo Terra / Canteiro (1×1m)',
    description: 'Solo orgânico modular para canteiros e trilhas externas.',
    dimensions: { x: 1, y: 0.04, z: 1 },
    price: 25,
    starterQty: 10,
  },
];

const STARTER_ITEM_QUANTITIES: Record<string, number> = {
  door_frame_classic: 2,
  window_frame_classic: 2,
  stair_parametric: 1,
  sofa_emerald: 1,
  dining_chair: 2,
  dining_table: 1,
  bed_standard: 1,
  tech_desk: 1,
  computer_workstation: 1,
  lamp_floor: 2,
  bookshelf_classic: 1,
  plant_pot: 2,
};

function mapStoreCategory(rawCategory: string, itemId: string): StoreCategory {
  const id = itemId.toLowerCase();
  const cat = rawCategory.toLowerCase();
  if (id.includes('kitchen') || id.includes('coffee')) return 'Cozinha';
  if (id.includes('computer') || id.includes('tech_desk')) return 'Eletrônicos';
  if (cat === 'iluminacao') return 'Iluminação';
  if (cat === 'arquitetura' || cat === 'portas' || cat === 'janelas' || cat === 'escadas') {
    return 'Arquitetura';
  }
  if (cat === 'decoracao' || cat === 'quadros') return 'Decoração';
  if (cat === 'cerca_viva' || cat === 'plantas') return 'Natureza';
  if (
    cat === 'assentos' ||
    cat === 'camas' ||
    cat === 'mesas' ||
    cat === 'armarios' ||
    cat === 'mobiliario'
  ) {
    return 'Móveis';
  }
  if (cat === 'equipamentos') return 'Eletrônicos';
  if (cat === 'banheiro') return 'Banheiro';
  return 'Outros';
}

function derivePrice(
  storeCategory: StoreCategory,
  dimensions: { x: number; y: number; z: number }
): number {
  const baseByCat: Record<StoreCategory, number> = {
    Móveis: 180,
    Iluminação: 120,
    Arquitetura: 220,
    Decoração: 150,
    Eletrônicos: 340,
    Cozinha: 260,
    Banheiro: 210,
    Natureza: 95,
    Outros: 140,
  };
  const footprintFactor = Math.round(Math.max(1, dimensions.x * dimensions.z) * 25);
  return baseByCat[storeCategory] + footprintFactor;
}

function walkJsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkJsonFiles(full));
    } else if (entry.toLowerCase().endsWith('.json')) {
      results.push(full);
    }
  }
  return results;
}

export interface StoreServicePaths {
  godotResRoot: string;
  catalogDir: string;
  resManifestPath?: string;
}

function loadResManifest(path?: string): Set<string> | null {
  if (!path || !existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { files?: unknown };
    if (!Array.isArray(parsed.files)) return null;
    return new Set(parsed.files.filter((f): f is string => typeof f === 'string'));
  } catch {
    return null;
  }
}

export class StoreService {
  private readonly godotRoot: string;
  private readonly catalogDir: string;
  private readonly resManifest: Set<string> | null;

  /**
   * @param projectOrOptions repository root (dev/tests) or explicit Godot locations.
   *   In the packaged app the Godot project is exported into a .pck, so model
   *   existence is checked against the res:// manifest generated at build time.
   */
  constructor(
    private readonly database: MansionDatabase,
    projectOrOptions: string | StoreServicePaths = process.cwd()
  ) {
    if (typeof projectOrOptions === 'string') {
      this.godotRoot = join(projectOrOptions, 'godot');
      this.catalogDir = join(this.godotRoot, 'assets', 'build_catalog');
      this.resManifest = null;
    } else {
      this.godotRoot = projectOrOptions.godotResRoot;
      this.catalogDir = projectOrOptions.catalogDir;
      this.resManifest = loadResManifest(projectOrOptions.resManifestPath);
    }
    this.ensureStarterOwnership();
  }

  private resolveResPath(resPath: string): string {
    const clean = resPath.replace(/^res:\/\//, '');
    return join(this.godotRoot, clean);
  }

  private resExists(resPath: string): boolean {
    if (!resPath) return false;
    const normalized = resPath.startsWith('res://') ? resPath : `res://${resPath}`;
    if (this.resManifest && this.resManifest.has(normalized)) return true;
    return existsSync(this.resolveResPath(resPath));
  }

  private loadRawCatalogItems(): StoreCatalogItem[] {
    const inventory = this.database.central.listInventory();
    const files = walkJsonFiles(this.catalogDir);
    const items: StoreCatalogItem[] = [];

    for (const file of files) {
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8')) as RawCatalogJson;
        const assetId = (parsed.id ?? basename(file, '.json')).trim();
        const rawCategory = (parsed.category ?? 'outros').trim();
        const modelPath = (parsed.model_path ?? '').trim();
        const modelValid = Boolean(modelPath) && this.resExists(modelPath);
        const dims = {
          x: Number(parsed.dimensions?.x ?? 1),
          y: Number(parsed.dimensions?.y ?? 1),
          z: Number(parsed.dimensions?.z ?? 1),
        };
        const storeCategory = mapStoreCategory(rawCategory, assetId);
        const inv = inventory.get(assetId);
        const hints = (parsed.snap_points ?? []).map(s => s.role ?? s.name ?? '').filter(Boolean);

        items.push({
          id: assetId,
          assetId,
          name: parsed.name?.trim() ? parsed.name.trim() : assetId,
          description: parsed.description?.trim() ?? '',
          rawCategory,
          storeCategory,
          kind: 'object',
          price: derivePrice(storeCategory, dims),
          ownedQuantity: inv?.quantity ?? 0,
          installedCount: inv?.installedCount ?? 0,
          modelPath,
          modelValid,
          supportType: parsed.support_type ?? 'floor',
          dimensions: dims,
          allowedFloors: Array.isArray(parsed.allowed_floors) ? parsed.allowed_floors : [0],
          interactionHints: hints,
          thumbnailPath: parsed.thumbnail_path ?? '',
        });
      } catch {
        // Skip malformed file cleanly rather than exposing corrupt store entry
      }
    }

    for (const surface of SURFACE_META) {
      const famName = surface.id.replace('surface_', '');
      const matRes = `res://assets/environment/surfaces/${famName}_material.tres`;
      const modelValid = this.resExists(matRes);
      const inv = inventory.get(surface.id);
      items.push({
        id: surface.id,
        assetId: surface.id,
        name: surface.name,
        description: surface.description,
        rawCategory: 'superficies',
        storeCategory: famName === 'grass' || famName === 'dirt' ? 'Natureza' : 'Arquitetura',
        kind: 'surface',
        price: surface.price,
        ownedQuantity: inv?.quantity ?? 0,
        installedCount: inv?.installedCount ?? 0,
        modelPath: matRes,
        modelValid,
        supportType: 'surface',
        dimensions: surface.dimensions,
        allowedFloors: [0, 1],
        interactionHints: ['autotile'],
        thumbnailPath: '',
      });
    }

    return items.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  private ensureStarterOwnership(): void {
    this.database.central.ensureWallet(2500);
    const existingInv = this.database.central.listInventory();
    if (existingInv.size > 0) return;

    const now = Date.now();
    for (const [itemId, qty] of Object.entries(STARTER_ITEM_QUANTITIES)) {
      this.database.central.upsertInventoryItem(itemId, qty, 0, now);
    }
    for (const surface of SURFACE_META) {
      this.database.central.upsertInventoryItem(surface.id, surface.starterQty, 0, now);
    }
  }

  getSnapshot(includeInvalid = false): StoreSnapshot {
    const wallet = this.database.central.ensureWallet(2500);
    const allItems = this.loadRawCatalogItems();
    const items = includeInvalid ? allItems : allItems.filter(i => i.modelValid);
    const transactions = this.database.central.listStoreTransactions(100);
    return { wallet, items, transactions };
  }

  purchaseItem(
    itemId: string,
    quantity = 1
  ): { wallet: StoreWallet; item: StoreCatalogItem; transaction: StoreTransaction } {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      throw new ValidationError('Quantidade de compra deve estar entre 1 e 50.');
    }

    const catalog = this.loadRawCatalogItems();
    const target = catalog.find(i => i.id === itemId);
    if (!target) {
      throw new NotFoundError('StoreItem', itemId);
    }
    if (!target.modelValid) {
      throw new AppError(
        `O item "${target.name}" não possui asset válido disponível no catálogo.`,
        'INVALID_STORE_ASSET',
        false
      );
    }

    const wallet = this.database.central.ensureWallet(2500);
    const totalPrice = target.price * quantity;
    if (wallet.balanceCredits < totalPrice) {
      throw new AppError(
        `Créditos insuficientes (${wallet.balanceCredits} disponíveis, ${totalPrice} necessários).`,
        'INSUFFICIENT_CREDITS',
        true
      );
    }

    const now = Date.now();
    const updatedWallet: StoreWallet = {
      balanceCredits: wallet.balanceCredits - totalPrice,
      lifetimeEarned: wallet.lifetimeEarned,
      lifetimeSpent: wallet.lifetimeSpent + totalPrice,
      updatedAt: now,
    };
    this.database.central.updateWallet(updatedWallet);

    const newOwned = target.ownedQuantity + quantity;
    this.database.central.upsertInventoryItem(target.id, newOwned, target.installedCount, now);

    const tx: StoreTransaction = {
      id: generateUUID(),
      itemId: target.id,
      quantity,
      unitPrice: target.price,
      totalPrice,
      kind: 'purchase',
      createdAt: now,
    };
    this.database.central.recordStoreTransaction(tx);

    this.database.appendAuditLog({
      component: 'store-service',
      action: 'store_item_purchased',
      payload: { itemId: target.id, quantity, totalPrice, newOwned },
    });

    return {
      wallet: updatedWallet,
      item: { ...target, ownedQuantity: newOwned },
      transaction: tx,
    };
  }

  syncInstalledCounts(installedCounts: Record<string, number>): StoreSnapshot {
    const inv = this.database.central.listInventory();
    const now = Date.now();
    for (const [itemId, count] of Object.entries(installedCounts)) {
      const safeCount = Math.max(0, Math.floor(count));
      const existing = inv.get(itemId);
      const owned = Math.max(existing?.quantity ?? 0, safeCount);
      this.database.central.upsertInventoryItem(
        itemId,
        owned,
        safeCount,
        existing?.acquiredAt ?? now
      );
    }
    return this.getSnapshot();
  }
}
