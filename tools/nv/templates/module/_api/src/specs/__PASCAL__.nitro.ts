import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/__PASCAL__'

@iOS({ language: 'swift', implementation: { className: 'Hybrid__PASCAL__' } })
@Android({ language: 'kotlin', implementation: { className: 'Hybrid__PASCAL__' } })
export declare class __PASCAL__ extends HybridObject {
  public constructor()
  add(a: number, b: number): number
}
