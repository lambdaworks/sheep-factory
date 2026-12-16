import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Run the sandboxed planner without contacting a provider.
export function fixturePlanner(home: string) {
  const planner = join(home, "fixture-codex");
  const proposal = {
    files: ["reminders.mjs", "retry.test.mjs"],
    reason: "Update reminder storage and add a test for a repeated save.",
  };
  execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", planner], {
    input: `
    #include <stdio.h>
    #include <string.h>
    int main(int argc,char **argv){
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
