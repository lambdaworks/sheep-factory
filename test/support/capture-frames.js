import Factory from "./controller.js";
import { appHome, checking, readTextFile, writeTextFile } from "herdr";
import { frame, prefix, count } from "./frames.js";
export default class Capture extends Factory {
  refresh() {}
  render(cx) {
    try {
      return super.render(cx);
    } catch (error) {
      this.error = String(error);
      throw error;
    }
  }
  init(props, cx) {
    super.init(props, cx);
    if (checking()) return;
    let i = 1,
      busy = false,
      shown = false;
    cx.timer.every(150, (cx) => {
      if (busy || i > count + 1) return;
      busy = true;
      cx.spawn(async (cx) => {
        try {
          if (this.error) throw Error(this.error);
          const name =
            i === count + 1 ? "done" : prefix + String(i).padStart(2, "0");
          const marker = appHome() + "/" + name;
          if (!shown) {
            if (i === count + 1) {
              i++;
              await writeTextFile(
                appHome() + "/panel-size",
                this.panelWidth + "x" + this.panelHeight,
                null,
              );
            } else frame(this, cx, i);
            await writeTextFile(marker, name, null);
            shown = true;
          } else if ((await readTextFile(marker + ".saved")) === name) {
            if (this.run.action) this.dismissDecision(cx);
            this.updateRun(null);
            shown = false;
            i++;
          }
        } catch (e) {
          i = count + 2;
          await writeTextFile(appHome() + "/failure", String(e), null);
        } finally {
          busy = false;
        }
      });
    });
  }
}
