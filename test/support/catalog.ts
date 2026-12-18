import { execFileSync } from "node:child_process";
import { join } from "node:path";

export function fixtureCatalog(home: string) {
  const binary = join(home, "fixture-codex");
  const catalog = {
    models: ["gpt-6.2-sol", "gpt-5", "gpt-5.5"].map((slug, i) => ({
      slug,
      visibility: "list",
      supported_in_api: true,
      supported_reasoning_levels: (i === 1
        ? ["low", "medium"]
        : ["low", "medium", "high", "xhigh"]
      ).map((effort) => ({ effort })),
      base_instructions: "private catalog text",
    })),
  };
  execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", binary], {
    input: `
    #include <stdio.h>
    #include <stdlib.h>
    #include <string.h>
    int main(int argc,char **argv){
      if(argc==4 && !strcmp(argv[1],"debug") && !strcmp(argv[2],"models") && !strcmp(argv[3],"--bundled")){
        if(getenv("CODEX_API_KEY") || getenv("HERDR_FACTORY_HOME") || !getenv("CODEX_HOME") || strcmp(getenv("CODEX_HOME"),getenv("HOME")))return 4;
        puts(${JSON.stringify(JSON.stringify(catalog))});return 0;
      }
      if(argc==2 && !strcmp(argv[1],"--version")){puts("codex-cli fixture");return 0;}
      if(argc>1 && !strcmp(argv[1],"login")){puts("Logged in using ChatGPT");return 0;}
      return 2;
    }
  `,
  });
  return binary;
}
