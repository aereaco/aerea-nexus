import type { Ref } from '../../engine/reactivity.ts';
import type { ScopeModule } from '../../engine/modules.ts';
import { getMediaSignal, dispose as disposeMedia } from './media.ts';

/**
 * Container Scope (`@container('(min-width: 300px)')`):
 * Delegates to the shared reactive media-query signal registry.
 */
export const getContainerSignal = (query: string, _element?: HTMLElement): Ref<boolean> =>
  getMediaSignal(query);

export const dispose = disposeMedia;

export const scopeRule = (q: string, body: () => any) => getContainerSignal(q).value ? body() : undefined;

export const containerScopeModule: ScopeModule = {
  name: 'container',
  rule: 'container',
  scopeRule,
};

export default containerScopeModule;
