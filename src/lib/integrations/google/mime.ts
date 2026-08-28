import type { gmail_v1 } from "googleapis";

const MAX_BODY_LENGTH = 200_000;

type HeaderMap = Record<string, string>;

export type ParsedMailboxAddress = {
  name: string | null;
  email: string | null;
};

export type ParsedGmailMessage = {
  gmailMessageId: string;
  gmailThreadId: string;
  historyId: string | null;
  from: ParsedMailboxAddress;
  replyTo: ParsedMailboxAddress;
  toAddress: string | null;
  subject: string | null;
  receivedAt: Date | null;
  textBody: string;
  htmlBody: string;
  snippet: string | null;
  labelIds: string[];
  sizeEstimate: number | null;
  headers: HeaderMap;
};

function decodeBase64Url(value: string): Buffer {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${padding}`, "base64");
}

function decodeQuotedPrintableWord(value: string): Buffer {
  const bytes: number[] = [];
  const normalized = value.replace(/_/g, " ");

  for (let index = 0; index < normalized.length; index += 1) {
    if (normalized[index] === "=" && /^[0-9a-f]{2}$/i.test(normalized.slice(index + 1, index + 3))) {
      bytes.push(Number.parseInt(normalized.slice(index + 1, index + 3), 16));
      index += 2;
    } else {
      bytes.push(normalized.charCodeAt(index));
    }
  }

  return Buffer.from(bytes);
}

function decodeBytes(bytes: Buffer, charset = "utf-8"): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
}

export function decodeMimeHeader(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_match, charset: string, encoding: string, body: string) => {
      const bytes = encoding.toLowerCase() === "b" ? Buffer.from(body, "base64") : decodeQuotedPrintableWord(body);
      return decodeBytes(bytes, charset);
    });
}

function getHeaders(payload?: gmail_v1.Schema$MessagePart): HeaderMap {
  const headers: HeaderMap = {};

  for (const header of payload?.headers ?? []) {
    if (!header.name || header.value === undefined || header.value === null) continue;
    headers[header.name.toLowerCase()] = decodeMimeHeader(header.value);
  }

  return headers;
}

function charsetFromMimeType(part: gmail_v1.Schema$MessagePart): string {
  const contentType = part.headers?.find((header) => header.name?.toLowerCase() === "content-type")?.value;
  return contentType?.match(/charset=["']?([^;"']+)/i)?.[1]?.trim() ?? "utf-8";
}

function collectBodies(part: gmail_v1.Schema$MessagePart | undefined, target: { text: string[]; html: string[] }) {
  if (!part) return;

  const mimeType = part.mimeType?.toLowerCase();
  const isAttachment = Boolean(part.filename) || Boolean(part.body?.attachmentId && !part.body.data);

  if (!isAttachment && part.body?.data && (mimeType === "text/plain" || mimeType === "text/html")) {
    const decoded = decodeBytes(decodeBase64Url(part.body.data), charsetFromMimeType(part));
    target[mimeType === "text/html" ? "html" : "text"].push(decoded);
  }

  for (const child of part.parts ?? []) collectBodies(child, target);
}

function truncate(value: string): string {
  return value.trim().slice(0, MAX_BODY_LENGTH);
}

export function parseMailboxAddress(value: string | null | undefined): ParsedMailboxAddress {
  if (!value) return { name: null, email: null };

  const angleMatch = value.match(/^(.*)<\s*([^>]+)\s*>/);
  const email = (angleMatch?.[2] ?? value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0])
    ?.trim()
    .toLowerCase();
  const rawName = angleMatch?.[1]?.trim().replace(/^['"]|['"]$/g, "");

  return {
    name: rawName || null,
    email: email || null,
  };
}

function parseReceivedAt(message: gmail_v1.Schema$Message, dateHeader?: string): Date | null {
  const source = message.internalDate ?? dateHeader;
  if (!source) return null;

  const date = message.internalDate ? new Date(Number(source)) : new Date(source);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseGmailMessage(message: gmail_v1.Schema$Message): ParsedGmailMessage {
  if (!message.id || !message.threadId) {
    throw new Error("Gmail message does not contain id and threadId");
  }

  const headers = getHeaders(message.payload);
  const bodies = { text: [] as string[], html: [] as string[] };
  collectBodies(message.payload, bodies);

  return {
    gmailMessageId: message.id,
    gmailThreadId: message.threadId,
    historyId: message.historyId ?? null,
    from: parseMailboxAddress(headers.from),
    replyTo: parseMailboxAddress(headers["reply-to"]),
    toAddress: headers.to ?? null,
    subject: headers.subject ?? null,
    receivedAt: parseReceivedAt(message, headers.date),
    textBody: truncate(bodies.text.join("\n\n")),
    htmlBody: truncate(bodies.html.join("\n\n")),
    snippet: message.snippet ?? null,
    labelIds: message.labelIds ?? [],
    sizeEstimate: message.sizeEstimate ?? null,
    headers,
  };
}
