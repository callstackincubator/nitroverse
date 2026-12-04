package com.margelo.nitro.nitroverse.__FLAT__

import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.NitroViewGroup
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class Hybrid__PASCAL__View
private constructor(
  override val nativeState: ViewState,
) : Hybrid__PASCAL__ViewSpec(), NativeView, ViewOperations by nativeState {
  override var enabled: Boolean = true

  init {
    nativeState.bind(this)
  }

  companion object : Hybrid__PASCAL__ViewSpec.Companion {
    override fun constructor(): Hybrid__PASCAL__View {
      val view = NitroViewGroup(AndroidHost.context)
      return Hybrid__PASCAL__View(ViewState(view))
    }
  }
}
