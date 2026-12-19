import { browser } from 'wxt/browser';
import type { DataType } from '../core/data-permissions';

type Permissions = Parameters<typeof browser.permissions.request>[0] & { data_collection?: DataType[] };

async function grantedData(): Promise<DataType[] | undefined> {
  if (!import.meta.env.FIREFOX) return undefined;
  const permissions: Permissions = await browser.permissions.getAll();
  return permissions.data_collection;
}

export function detectDataPermissions(): Promise<boolean> {
  return grantedData().then((data) => data !== undefined);
}

export function requestDataPermissions(permissions: Permissions, data: readonly DataType[], supported: boolean): Promise<boolean> {
  if (supported && data.length) permissions = { ...permissions, data_collection: [...new Set(data)] };
  if (!permissions.origins?.length && !permissions.permissions?.length && !permissions.data_collection?.length) {
    return Promise.resolve(true);
  }
  return browser.permissions.request(permissions);
}

export async function requireDataPermissions(types: readonly DataType[]): Promise<void> {
  if (!types.length) return;
  const data = await grantedData();
  if (data && types.some((type) => !data.includes(type))) {
    throw new Error('Review data permissions for Downlink in Settings.');
  }
}

export async function requireSiteAccess(origins: string[]): Promise<void> {
  if (origins.length && !await browser.permissions.contains({ origins })) {
    throw new Error('Allow access to this service in Downlink Settings.');
  }
}
