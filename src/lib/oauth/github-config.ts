import { STORAGE_KEYS } from '../storage-keys';
export const GITHUB_LOGIN = 'https://github.com';
export const GITHUB_API = 'https://api.github.com';
export const GITHUB_VERIFY = `${GITHUB_LOGIN}/login/device`;
export const GITHUB_ORIGINS = [`${GITHUB_LOGIN}/*`, `${GITHUB_API}/*`];
export const GITHUB_ACCOUNT_ID = 'github:notifications';
export const GITHUB_SOURCE_ID = 'github-notifications';
export const GITHUB_CONNECTION_KEY = STORAGE_KEYS.githubConnection;
export const GITHUB_DATA = ['authenticationInfo'] as const;
