import { ListenerModule } from '../../engine/modules.ts';
import { RuntimeContext } from '../../engine/composition.ts';
import { reportError, errMsg } from '../../engine/debug.ts';

const executeScriptModule: ListenerModule = {
  name: 'executeScript',
  event: 'execute-script',
  listen: (el: HTMLElement, runtime: RuntimeContext) => {
    const handler = (event: Event) => {
      if (event instanceof CustomEvent && event.detail && typeof event.detail.script === 'string') {
        try {
          // Execute script through the CSP-safe NEG AST evaluator with explicit scope extras
          runtime.evaluate(el, event.detail.script, { element: el, runtime });
        } catch (e) {
          reportError(new Error(`Execute script error: ${errMsg(e)}`), el);
        }
      }
    };

    el.addEventListener('execute-script', handler);
    return () => el.removeEventListener('execute-script', handler);
  }
};

export default executeScriptModule;
