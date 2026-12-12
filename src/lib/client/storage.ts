import type { Change, Command } from '$lib/domain/commands';
import type { WorkspaceView } from '$lib/domain/model';
import type { CachedRecipePhoto } from './recipe-photo-cache.ts';

export type RecipeDraft = Extract<Change, { type: 'recipe-save' }>;
export type GroceryBatchDraft = { id: string; inputs: string[] };
export type OfflineRecord = { view: WorkspaceView; pending: Command[]; syncedAt: number; needsSignIn?: boolean; sessionStamp?: string; photos?: CachedRecipePhoto[]; recipeDrafts?: RecipeDraft[]; groceryBatchDrafts?: GroceryBatchDraft[] };

function openStorage(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('fork-it-private', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadOffline(): Promise<OfflineRecord | null> {
  const db = await openStorage();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('workspace').objectStore('workspace').get('active');
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function storeOffline(record: OfflineRecord | null): Promise<void> {
  await updateOffline(() => record);
}

export async function updateOffline(update: (current: OfflineRecord | null) => OfflineRecord | null): Promise<OfflineRecord | null> {
  const db = await openStorage();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('workspace', 'readwrite');
      const store = transaction.objectStore('workspace');
      let result: OfflineRecord | null = null;
      const request = store.get('active');
      request.onsuccess = () => {
        try {
          result = update(request.result ?? null);
          if (result) store.put(result, 'active');
          else store.delete('active');
        } catch (cause) {
          transaction.abort();
          reject(cause);
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error ?? new Error('Offline storage could not be updated.'));
      transaction.onerror = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
