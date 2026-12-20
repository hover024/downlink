export interface GmailHeader { name: string; value: string }

export function gmailHeader(headers: readonly GmailHeader[] | undefined, name: string): string | undefined {
  return headers?.find((entry) => entry.name.toLowerCase() === name)?.value.trim();
}
