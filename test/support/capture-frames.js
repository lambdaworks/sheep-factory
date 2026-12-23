import Factory from "./controller.js";
import { appHome, checking, readTextFile, writeTextFile } from "herdr";
import { initModelSearch } from "./views/model-picker.js";
import { frames } from "./frames.js";

export default class Capture extends Factory {
  refresh() {}
  pollRunners() {}
  render(cx) {
    try {
      const root = super.render(cx);
      this.rendered = true;
      return root;
    } catch (error) {
      this.error = String(error);
      throw error;
    }
  }
  init(props, cx) {
    super.init(props, cx);
    if (checking()) return;
    let i = 0,
      step = 0,
      busy = false,
      shown = false;
    cx.timer.every(50, (cx) => {
      if (busy || i > frames.length) return;
      busy = true;
      cx.spawn(async (cx) => {
        try {
          if (this.error) throw Error(this.error);
          if (!this.panelWidth || !this.panelHeight) return;
          const next = frames[i];
          if (!next) {
            i++;
            await writeTextFile(
              appHome() + "/panel-size",
              this.panelWidth + "x" + this.panelHeight,
              null,
            );
            await writeTextFile(appHome() + "/done", "done", null);
            return;
          }
          const { id, show, steps } = next;
          const marker = appHome() + "/" + id;
          if (shown) {
            if ((await readTextFile(marker + ".saved")) !== id) return;
            shown = false;
            i++;
            step = 0;
            return;
          }
          if (step === 0) {
            this.reset(this.state.location);
            this.visited.clear();
            this.factoryDrafts.clear();
            this.source.set_value("");
            this.selectorSearch = null;
            initModelSearch(this);
          } else if (
            !this.rendered ||
            this.factoryEdit?.file?.suggestTimer ||
            this.factoryEdit?.file?.pendingCheck
          )
            return;
          if (step < steps.length) {
            this.rendered = false;
            show(this, cx, steps[step++], id);
            cx.notify();
            return;
          }
          if (id === "N07" && !this.factoryEdit?.file?.completion)
            throw Error("Missing autocomplete menu");
          if (i === 0)
            await writeTextFile(
              appHome() + "/viewport",
              String(window.viewport_size().width),
              null,
            );
          await writeTextFile(marker, id, null);
          shown = true;
        } catch (e) {
          i = frames.length + 1;
          await writeTextFile(appHome() + "/failure", String(e), null);
        } finally {
          busy = false;
        }
      });
    });
  }
}
