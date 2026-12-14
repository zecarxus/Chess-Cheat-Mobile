import { Capacitor } from '@capacitor/core';

const API_BASE_STORAGE_KEY = 'rooksight_api_base_url_v1';
const BUILT_IN_API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function getApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(API_BASE_STORAGE_KEY)?.trim();
    if (saved) return saved.replace(/\/+$/, '');
  } catch {
    // Storage may be unavailable in private browsing contexts.
  }
  if (BUILT_IN_API_BASE_URL) return BUILT_IN_API_BASE_URL;
  return Capacitor.isNativePlatform() ? '' : window.location.origin;
}

export function saveApiBaseUrl(value: string): string {
  const cleaned = value.trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(cleaned)) {
    throw new Error('Enter a valid HTTPS server URL.');
  }
  const parsed = new URL(cleaned);
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error('Enter only the server origin, without a page path.');
  }
  localStorage.setItem(API_BASE_STORAGE_KEY, parsed.origin);
  return parsed.origin;
}

export function apiEndpoint(path: string): string {
  const base = getApiBaseUrl();
  if (!base) {
    throw new Error('Set your hosted RookSight server URL in Live Overlay settings before scanning.');
  }
  return base + (path.startsWith('/') ? path : '/' + path);
}
