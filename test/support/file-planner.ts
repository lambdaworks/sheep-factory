import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Run the sandboxed planner without contacting a provider.
export function fixturePlanner(home: string) {
  const planner = join(home, "fixture-codex");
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
  const proposal = {
    files: ["reminders.mjs", "retry.test.mjs"],
    reason: "Update reminder storage and add a test for a repeated save.",
  };
  execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", planner], {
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
      char prompt[16384]={0};
      fread(prompt,1,sizeof(prompt)-1,stdin);
      if(!strstr(prompt,"reminders.mjs") || strstr(prompt,"rows.push"))return 2;
      FILE *out=fopen("answer.json","w");
      if(!out)return 3;
      fputs(${JSON.stringify(JSON.stringify(proposal))},out);
      return fclose(out);
    }
  `,
  });
  return { planner, proposal };
}
