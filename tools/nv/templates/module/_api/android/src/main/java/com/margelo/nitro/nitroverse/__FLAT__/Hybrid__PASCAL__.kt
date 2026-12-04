package com.margelo.nitro.nitroverse.__FLAT__

class Hybrid__PASCAL__ : Hybrid__PASCAL__Spec() {
  override fun add(a: Double, b: Double): Double = a + b

  companion object : Hybrid__PASCAL__Spec.Companion {
    override fun constructor() = Hybrid__PASCAL__()
  }
}
