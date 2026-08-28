import { describe, expect, it } from "vitest";
import { decodeMimeHeader, parseGmailMessage, parseMailboxAddress } from "@/lib/integrations/google/mime";

function encodeBody(value: string): string {
  return Buffer.from(value).toString("base64url");
}

describe("Gmail MIME parsing", () => {
  it("recursively reads plain text and ignores attachments", () => {
    const parsed = parseGmailMessage({
      id: "message-1",
      threadId: "thread-1",
      historyId: "123",
      internalDate: "1700000000000",
      labelIds: ["INBOX"],
      payload: {
        mimeType: "multipart/mixed",
        headers: [
          { name: "From", value: "Maya Chen <MAYA@example.com>" },
          { name: "Subject", value: "Property enquiry" },
        ],
        parts: [
          {
            mimeType: "multipart/alternative",
            parts: [
              { mimeType: "text/plain", body: { data: encodeBody("Hello from Gmail") } },
              { mimeType: "text/html", body: { data: encodeBody("<p>Hello from Gmail</p>") } },
            ],
          },
          {
            mimeType: "application/pdf",
            filename: "details.pdf",
            body: { attachmentId: "attachment-1" },
          },
        ],
      },
    });

    expect(parsed.from).toEqual({ name: "Maya Chen", email: "maya@example.com" });
    expect(parsed.textBody).toBe("Hello from Gmail");
    expect(parsed.htmlBody).toBe("<p>Hello from Gmail</p>");
    expect(parsed.historyId).toBe("123");
  });

  it("decodes encoded headers and standalone addresses", () => {
    expect(decodeMimeHeader("=?UTF-8?B?0J/RgNC40LLQtdGC?=")).toBe("Привет");
    expect(decodeMimeHeader("=?UTF-8?B?0J/RgNC40LI=?= =?UTF-8?B?0LXRgg==?=")).toBe("Привет");
    expect(parseMailboxAddress("owner@example.com")).toEqual({ name: null, email: "owner@example.com" });
  });
});
