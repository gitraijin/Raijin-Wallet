package expo.modules.raijinpull

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RaijinPullModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RaijinPull")

    View(RaijinPullView::class) {
      Events("onPull", "onRelease")
      Prop("active") { view: RaijinPullView, active: Boolean -> view.active = active }
      Prop("inverted") { view: RaijinPullView, inverted: Boolean -> view.inverted = inverted }
    }
  }
}
