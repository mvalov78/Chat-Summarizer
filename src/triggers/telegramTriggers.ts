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

const processedUpdateIds = new Set<number>();
const MAX_PROCESSED_IDS = 1000;

function markAsProcessed(updateId: number): boolean {
  if (processedUpdateIds.has(updateId)) {
    return false;
  }
  
  if (processedUpdateIds.size >= MAX_PROCESSED_IDS) {
    const firstId = processedUpdateIds.values().next().value;
    if (firstId !== undefined) {
      processedUpdateIds.delete(firstId);
    }
  }
  
  processedUpdateIds.add(updateId);
  return true;
}

const HELP_TEXT = `📌 <b>Как использовать бота:</b>

<b>1. Добавьте бота в группу:</b>
Добавьте @ResumerMvalovBot в вашу группу как участника. Бот начнёт мониторить сообщения только после добавления в группу.

<b>2. Запросите резюме:</b>
Упомяните бота в группе с указанием периода:
• @ResumerMvalovBot 1d - резюме за последний день
• @ResumerMvalovBot 10h - резюме за последние 10 часов  
• @ResumerMvalovBot 30m - резюме за последние 30 минут
• @ResumerMvalovBot 3d - резюме за последние 3 дня

💡 Резюме будет отправлено вам в личные сообщения!

⚠️ <b>Важно:</b>
• Начните диалог с ботом (/start) чтобы получать резюме в ЛС
• Бот собирает сообщения только с момента добавления в группу

💡 <b>Совет:</b> Если дать боту права администратора с разрешением "Удаление сообщений", он будет автоматически удалять команды запроса резюме из группы.`;

async function sendDirectHelp(chatId: number, logger: any): Promise<boolean> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return false;
  
  try {
    const response = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: HELP_TEXT,
          parse_mode: "HTML",
        }),
      }
    );
    const result = await response.json();
    logger?.info("✅ [Telegram] Sent help message directly", { success: result.ok });
    return result.ok;
  } catch (error) {
    logger?.error("❌ [Telegram] Failed to send help message:", { error });
    return false;
  }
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
          const updateId = payload.update_id;

          if (!markAsProcessed(updateId)) {
            logger?.info("⏭️ [Telegram] Skipping duplicate update_id", { updateId });
            return c.text("OK", 200);
          }

          logger?.info("📝 [Telegram] Received webhook payload", { updateId });

          const message = payload.message || payload.channel_post;
          
          if (!message) {
            logger?.info("📝 [Telegram] No message in payload, skipping");
            return c.text("OK", 200);
          }

          const chat = message.chat;
          const from = message.from || {};
          const botUsername = process.env.TELEGRAM_BOT_USERNAME || "";
          
          const messageText = message.text || message.caption || "";
          
          const entities = message.entities || message.caption_entities || [];
          const isBotMentioned = botUsername ? 
            messageText.toLowerCase().includes(`@${botUsername.toLowerCase()}`) ||
            entities.some((e: any) => 
              e.type === "mention" && 
              messageText.substring(e.offset, e.offset + e.length).toLowerCase() === `@${botUsername.toLowerCase()}`
            ) : false;

          const isGroupChat = chat.type === "group" || chat.type === "supergroup" || chat.type === "channel";

          const isHelpCommand = messageText.trim() === "/help" || messageText.trim() === "/start";
          if (isHelpCommand && !isGroupChat) {
            logger?.info("⚡ [Telegram] Fast path: sending help directly");
            await sendDirectHelp(chat.id, logger);
            return c.text("OK", 200);
          }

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

          handler(mastra, triggerInfo).catch((error) => {
            logger?.error("❌ [Telegram] Workflow handler error:", { error });
          });

          return c.text("OK", 200);
        } catch (error) {
          logger?.error("Error handling Telegram webhook:", error);
          return c.text("OK", 200);
        }
      },
    }),
  ];
}
