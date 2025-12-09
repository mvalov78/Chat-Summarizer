/**
 * Telegram Trigger - Webhook-based Workflow Triggering
 *
 * This module provides Telegram bot event handling for Mastra workflows.
 * When Telegram messages are received, this trigger starts your workflow.
 */

import type { ContentfulStatusCode } from "hono/utils/http-status";

import { registerApiRoute } from "../mastra/inngest";
import { Mastra } from "@mastra/core";

if (!process.env.TELEGRAM_BOT_TOKEN) {
  console.warn(
    "Trying to initialize Telegram triggers without TELEGRAM_BOT_TOKEN. Can you confirm that the Telegram integration is configured correctly?",
  );
}

export type TriggerInfoTelegramOnNewMessage = {
  type: "telegram/message";
  params: {
    chatId: number;
    chatTitle?: string;
    userId: number;
    userName?: string;
    firstName?: string;
    messageText: string;
    messageId: number;
    isBotMentioned: boolean;
    isGroupChat: boolean;
  };
  payload: any;
};

export function registerTelegramTrigger({
  triggerType,
  handler,
}: {
  triggerType: string;
  handler: (
    mastra: Mastra,
    triggerInfo: TriggerInfoTelegramOnNewMessage,
  ) => Promise<void>;
}) {
  return [
    registerApiRoute("/webhooks/telegram/action", {
      method: "POST",
      handler: async (c) => {
        const mastra = c.get("mastra");
        const logger = mastra.getLogger();
        try {
          const payload = await c.req.json();

          logger?.info("📝 [Telegram] Received webhook payload", { payload });

          const message = payload.message || payload.channel_post;
          
          if (!message) {
            logger?.info("📝 [Telegram] No message in payload, skipping");
            return c.text("OK", 200);
          }

          const chat = message.chat;
          const from = message.from || {};
          const botUsername = process.env.TELEGRAM_BOT_USERNAME || "";
          
          // Handle both text messages and media captions
          const messageText = message.text || message.caption || "";
          
          // Check for bot mention in text entities or caption entities
          const entities = message.entities || message.caption_entities || [];
          const isBotMentioned = botUsername ? 
            messageText.toLowerCase().includes(`@${botUsername.toLowerCase()}`) ||
            entities.some((e: any) => 
              e.type === "mention" && 
              messageText.substring(e.offset, e.offset + e.length).toLowerCase() === `@${botUsername.toLowerCase()}`
            ) : false;

          const isGroupChat = chat.type === "group" || chat.type === "supergroup" || chat.type === "channel";

          const triggerInfo: TriggerInfoTelegramOnNewMessage = {
            type: triggerType as "telegram/message",
            params: {
              chatId: chat.id,
              chatTitle: chat.title || chat.first_name,
              userId: from.id || chat.id,
              userName: from.username,
              firstName: from.first_name,
              messageText: messageText,
              messageId: message.message_id,
              isBotMentioned,
              isGroupChat,
            },
            payload,
          };

          logger?.info("📝 [Telegram] Processed message info", { 
            chatId: triggerInfo.params.chatId,
            isBotMentioned: triggerInfo.params.isBotMentioned,
            isGroupChat: triggerInfo.params.isGroupChat,
          });

          await handler(mastra, triggerInfo);

          return c.text("OK", 200);
        } catch (error) {
          logger?.error("Error handling Telegram webhook:", error);
          return c.text("Internal Server Error", 500);
        }
      },
    }),
  ];
}
