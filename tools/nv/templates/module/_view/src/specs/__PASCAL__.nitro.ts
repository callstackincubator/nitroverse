import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/__PASCAL__View'

@iOS({ language: 'swift', implementation: { className: 'Hybrid__PASCAL__View' } })
@Android({ language: 'kotlin', implementation: { className: 'Hybrid__PASCAL__View' } })
export declare class __PASCAL__View extends View {
  public constructor()
  /** Whether the view is enabled. */
  enabled: boolean
}
