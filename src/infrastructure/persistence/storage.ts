import type { Metadata } from '../../domain/models';
import type { OptionsLabDatabase } from './database';

export type StoragePersistence =
  'persistent' | 'best-effort' | 'denied' | 'unavailable' | 'unknown';

export interface StorageStatus {
  persistence: StoragePersistence;
  estimatedBytes: number | null;
  estimatedQuotaBytes: number | null;
  portfolios: number;
  transactions: number;
  lastBackupGeneratedAt: string | null;
  dataChangedAt: string | null;
  changedSinceBackup: boolean;
}

function metadataValue(metadata: Metadata[], key: string): string | null {
  return metadata.find((entry) => entry.key === key)?.value ?? null;
}

function browserStorageManager(): StorageManager | undefined {
  const candidate: unknown = Reflect.get(navigator, 'storage');
  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    typeof Reflect.get(candidate, 'persist') !== 'function' ||
    typeof Reflect.get(candidate, 'persisted') !== 'function' ||
    typeof Reflect.get(candidate, 'estimate') !== 'function'
  ) {
    return undefined;
  }
  return candidate as StorageManager;
}

export async function requestPersistentStorage(): Promise<StoragePersistence> {
  const storage = browserStorageManager();
  if (!storage) {
    return 'unavailable';
  }

  try {
    const persistedBefore = await storage.persisted();
    if (persistedBefore) {
      return 'persistent';
    }
    const granted = await storage.persist();
    return granted ? 'persistent' : 'denied';
  } catch {
    return 'unavailable';
  }
}

export async function readStorageStatus(
  database: OptionsLabDatabase,
  persistence: StoragePersistence,
): Promise<StorageStatus> {
  const storage = browserStorageManager();
  const [portfolios, transactions, metadata, estimate] = await Promise.all([
    database.portfolios.toArray(),
    database.transactions.toArray(),
    database.metadata.toArray(),
    storage ? storage.estimate() : Promise.resolve(undefined),
  ]);
  const lastBackupGeneratedAt = metadataValue(metadata, 'lastBackupGeneratedAt');
  const dataChangedAt = metadataValue(metadata, 'dataChangedAt');

  return {
    persistence,
    estimatedBytes: estimate?.usage ?? null,
    estimatedQuotaBytes: estimate?.quota ?? null,
    portfolios: portfolios.length,
    transactions: transactions.length,
    lastBackupGeneratedAt,
    dataChangedAt,
    changedSinceBackup:
      dataChangedAt !== null &&
      (lastBackupGeneratedAt === null ||
        Date.parse(dataChangedAt) > Date.parse(lastBackupGeneratedAt)),
  };
}
