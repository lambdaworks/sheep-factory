import { svg } from "gpui-kit";
import { panes } from "herdr";

export function factoryTab(id) {
  return panes().some(
    (pane) => pane.tab === id && pane.mod === "sheep-factory",
  );
}

export function addFactoryIcon(element) {
  return element.child(
    svg("mods/sheep-factory/icons/crown-wave-16.svg").size(16),
  );
}
