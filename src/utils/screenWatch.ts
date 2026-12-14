import { registerPlugin } from '@capacitor/core';

export interface ScreenWatchPlugin {
  start(options: { serverUrl: string; perspectiveHint: 'auto' | 'white' | 'black' }): Promise<{ started: boolean }>;
  stop(): Promise<{ stopped: boolean }>;
}

export const ScreenWatch = registerPlugin<ScreenWatchPlugin>('ScreenWatch');
