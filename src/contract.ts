export class CommandError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function id(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(value))
    throw new CommandError(
      "invalid",
      "Expected an opaque ID of 1 to 64 letters, digits, dashes or underscores",
    );
  return value;
}
