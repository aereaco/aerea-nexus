import { reactive } from '../../engine/reactivity.ts';

export type PresentationStrategy = 'web' | 'native' | 'auto' | 'fallback';

export interface NativeUiPresentOptions {
  capability: string;
  strategy?: PresentationStrategy;
  params?: Record<string, unknown>;
  fallbackAllowed?: boolean;
}

export interface NativeUiPresentResult {
  capability: string;
  requested_strategy: PresentationStrategy;
  resolution: 'native_adapter' | 'html_fallback' | 'unavailable';
  cancelled: boolean;
  value: unknown;
  fallback_hint?: string;
  adapter_id: string;
  platform: string;
}

interface NexusNativeHostBridge {
  platform?: string | (() => string);
  present?: (req: NativeUiPresentOptions) => Promise<NativeUiPresentResult>;
  capabilities?: () => Promise<Record<string, unknown>>;
  [key: string]: unknown;
}

/**
 * Universal Native Platform & UI Delegation Bridge for Nexus-UX.
 *
 * - Keeps HTML/browser-native controls as default when running in standard browsers.
 * - Delegates selectively via `window.nexusNative` (inside Desktop/Android/iOS native WebView hosts)
 *   or `/_nexus/hardware/call` (`ui.present` / `platform.capabilities`) when backed by Nexus-IO.
 */
export const nativeScope = reactive({
  isPresent: false,
  platform: 'web',
  bridge: null as NexusNativeHostBridge | null,
  cachedCapabilities: null as Record<string, unknown> | null,

  async capabilities(): Promise<Record<string, unknown>> {
    if (this.bridge && typeof this.bridge.capabilities === 'function') {
      const caps = await this.bridge.capabilities();
      this.cachedCapabilities = caps;
      return caps;
    }
    try {
      const resp = await fetch('/_nexus/hardware/call', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'platform.capabilities', payload: {} }),
      });
      if (resp.ok) {
        const json = await resp.json();
        const data = (json?.data ?? json) as Record<string, unknown>;
        this.cachedCapabilities = data;
        return data;
      }
    } catch {
      // Standard web browser without local Nexus-IO gateway
    }
    return {
      adapter_id: 'browser-web-fallback',
      platform: 'web',
      headless: false,
      native_ui: [],
      native_os_ops: [],
    };
  },

  async present(options: NativeUiPresentOptions): Promise<NativeUiPresentResult> {
    const strategy: PresentationStrategy = options.strategy ?? 'auto';
    if (strategy === 'web') {
      return {
        capability: options.capability,
        requested_strategy: 'web',
        resolution: 'html_fallback',
        cancelled: false,
        value: null,
        adapter_id: this.isPresent ? this.platform : 'browser-web',
        platform: this.platform,
      };
    }

    if (this.bridge && typeof this.bridge.present === 'function') {
      return await this.bridge.present(options);
    }

    try {
      const resp = await fetch('/_nexus/hardware/call', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          op: 'ui.present',
          payload: {
            capability: options.capability,
            strategy,
            params: options.params ?? {},
            fallback_allowed: options.fallbackAllowed ?? true,
          },
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        if (json?.data) {
          return json.data as NativeUiPresentResult;
        }
      }
    } catch {
      // Fall through to HTML fallback when allowed
    }

    const fallbackAllowed = options.fallbackAllowed ?? true;
    return {
      capability: options.capability,
      requested_strategy: strategy,
      resolution: strategy === 'native' || !fallbackAllowed ? 'unavailable' : 'html_fallback',
      cancelled: false,
      value: null,
      adapter_id: 'browser-web-fallback',
      platform: 'web',
    };
  },
});

if (typeof window !== 'undefined') {
  const win = window as unknown as Window & { nexusNative?: NexusNativeHostBridge };
  if (win.nexusNative) {
    const native = win.nexusNative;
    nativeScope.isPresent = true;
    nativeScope.platform =
      typeof native.platform === 'function'
        ? native.platform()
        : native.platform || 'unknown';
    nativeScope.bridge = native;
  }
}

export const scopeRule = (q: string, body: () => unknown) => {
  if (q === 'isPresent') return nativeScope.isPresent ? body() : undefined;
  return nativeScope.platform === q ? body() : undefined;
};

import type { ScopeModule } from '../../engine/modules.ts';

export const nativeScopeModule: ScopeModule = {
  name: 'native',
  rule: 'native',
  scopeRule,
};

export default nativeScopeModule;
