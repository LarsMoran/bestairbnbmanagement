import MailComposer from "nodemailer/lib/mail-composer";
import { google, type gmail_v1 } from "googleapis";
import { getAuthorizedGoogleClient } from "./connection";
import { createGoogleOAuthClient } from "./oauth";

export type DraftInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

function toBase64Url(value: Buffer): string {
  return value.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function buildRawMessage(input: DraftInput): Promise<string> {
  const message = await new MailComposer({
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
  }).compile().build();

  return toBase64Url(message);
}

export class GmailGateway {
  private readonly client: gmail_v1.Gmail;

  private constructor(auth: ReturnType<typeof createGoogleOAuthClient>) {
    this.client = google.gmail({ version: "v1", auth });
  }

  static async create() {
    const { client } = await getAuthorizedGoogleClient();
    return new GmailGateway(client);
  }

  async getProfile() {
    const response = await this.client.users.getProfile({ userId: "me" });
    return response.data;
  }

  async listInboxMessages(maxResults = 25) {
    const response = await this.client.users.messages.list({
      userId: "me",
      labelIds: ["INBOX"],
      maxResults,
    });

    return response.data.messages ?? [];
  }

  async listInboxHistory(startHistoryId: string) {
    const messageIds = new Set<string>();
    let pageToken: string | undefined;
    let latestHistoryId = startHistoryId;

    do {
      const response = await this.client.users.history.list({
        userId: "me",
        startHistoryId,
        historyTypes: ["messageAdded"],
        labelId: "INBOX",
        pageToken,
      });

      for (const history of response.data.history ?? []) {
        for (const added of history.messagesAdded ?? []) {
          if (added.message?.id) messageIds.add(added.message.id);
        }
      }

      latestHistoryId = response.data.historyId ?? latestHistoryId;
      pageToken = response.data.nextPageToken ?? undefined;
    } while (pageToken);

    return { messageIds: [...messageIds], latestHistoryId };
  }

  async getMessage(messageId: string) {
    const response = await this.client.users.messages.get({
      userId: "me",
      id: messageId,
      format: "full",
    });

    return response.data;
  }

  async createDraft(input: DraftInput) {
    const response = await this.client.users.drafts.create({
      userId: "me",
      requestBody: { message: { raw: await buildRawMessage(input) } },
    });

    return response.data;
  }

  async updateDraft(draftId: string, input: DraftInput) {
    const response = await this.client.users.drafts.update({
      userId: "me",
      id: draftId,
      requestBody: { message: { raw: await buildRawMessage(input) } },
    });

    return response.data;
  }
}
