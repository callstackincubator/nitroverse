import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { __PASCAL__View as Native__PASCAL__View } from './specs/__PASCAL__.nitro'

/** Props for a {@link __PASCAL__View}. */
export interface __PASCAL__ViewProps extends SharedViewProps {
  /** Whether the view is enabled. Defaults to `true`. */
  enabled?: boolean
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    __PASCAL__View: { view: Native__PASCAL__View; props: __PASCAL__ViewProps }
  }
}

/** TODO: describe the view. */
export const __PASCAL__View = registerView('__PASCAL__View', () => new Native__PASCAL__View(), {
  ...viewPropsSetters,
  enabled: (view, enabled) => {
    view.enabled = enabled ?? true
  },
})
