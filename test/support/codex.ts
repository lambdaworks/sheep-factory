import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { demoEdits, demoTask } from "../../src/delivery/demo.ts";

export function fixtureCodex(home: string) {
  const binary = join(home, "stand-in-codex");
  const text = (value: unknown) =>
    JSON.stringify(JSON.stringify(value)).replaceAll("?", "\\?");
  const close = { to: "end", reason: "Close the run." };
  const answers = {
    route: { matches: [false, false], reason: "Follow the owner's answer." },
    analysis: { summary: "Saving twice after a lost response duplicates it." },
    build: { summary: "Deduplicate by request ID.", edits: demoEdits(1) },
    scope: {
      behavior: demoTask.acceptance,
      reproduction: demoTask.task,
      files: demoEdits(1).map((edit) => edit.path),
      routes: {
        rework: { to: "implement", reason: "Apply the feedback." },
        accept: close,
        discard: close,
      },
    },
    review: { summary: "The retry case is covered.", findings: [] },
  };
  execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", binary], {
    input: `
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static char text[1048576];
int main(int argc,char **argv){
  const char *last=argv[argc-1];
  if(!strcmp(last,"--version")){puts("codex-cli fixture");return 0;}
  if(!strcmp(last,"--help")){puts("SESSION_ID --json --output-schema");return 0;}
  if(argc<4||strcmp(argv[1],"exec"))return 2;
  if(!getenv("CODEX_API_KEY")||strcmp(getenv("CODEX_API_KEY"),"fixture"))return 3;
  fread(text,1,sizeof(text)-1,stdin);
  const char *answer=
    strstr(text,"Evaluate every condition in")?${text(answers.route)}:
    strstr(text,"Report observations in a summary")?${text(answers.analysis)}:
    strstr(text,"Edit only the paths in")?${text(answers.build)}:
    strstr(text,"Choose 1 to 24 exact")?${text(answers.scope)}:
    ${text(answers.review)};
  FILE *out=fopen("answer.json","w");
  if(!out)return 4;
  fputs(answer,out);
  if(fclose(out))return 5;
  const char *home=getenv("CODEX_HOME"),*key=home?strstr(home,"session-"):NULL;
  const char *id=!strcmp(argv[argc-3],"resume")?argv[argc-2]:key?key+8:NULL;
  if(id)printf("{\\"type\\":\\"thread.started\\",\\"thread_id\\":\\"%s\\"}\\n",id);
  return 0;
}`,
  });
  return binary;
}
