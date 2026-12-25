import type { TestContext } from "node:test";
import { registerHooks } from "node:module";

// Use once per test process. The view modules keep their imported GPUI bindings.
export function panelElements(t: TestContext) {
  const labels: string[] = [];
  const actions = new Map<string, () => void>();
  const element = (id: string) => {
    const node: object = new Proxy(
      {},
      {
        get: (_, key) => (arg: unknown) => {
          if (key === "child" && typeof arg === "string") labels.push(arg);
          if (key === "on_click")
            actions.set(id, () =>
              (arg as (e: object, cx: object) => void)({}, { notify() {} }),
            );
          return node;
        },
      },
    );
    return node;
  };
  Object.assign(globalThis, { workElement: element });
  const modules: Record<string, string> = {
    "./config.js": 'export const node="node",cli="src/cli.ts"',
    "../config.js": 'export const cli="src/cli.ts"',
    "gpui-kit": "export const div=globalThis.workElement,svg=div,image=div;",
    "gpui-base":
      "export const h_flex=globalThis.workElement,v_flex=h_flex,Button={new:h_flex},Input=Button,Textarea=Button,Popover=Button,Editor=Button,InputState=Button,TextareaState=Button,EditorState=Button,TextView={html:h_flex,markdown:(id,text)=>h_flex(id).child(text)},ScrollHandle=Button,Scrollbar={vertical:h_flex};",
    herdr:
      'export const exec=null,writeTextFile=null,run=()=>{},settings=()=>({dark:true}),terminals=()=>[],theme=()=>new Proxy({},{get:()=>"#beddee"});',
  };
  const hooks = registerHooks({
    resolve(spec, ctx, next) {
      if (Object.hasOwn(modules, spec))
        return {
          shortCircuit: true,
          url: "data:text/javascript," + encodeURIComponent(modules[spec]!),
        };
      return next(spec, ctx);
    },
  });
  t.after(() => {
    hooks.deregister();
    Reflect.deleteProperty(globalThis, "workElement");
  });
  return { labels, actions, element };
}
