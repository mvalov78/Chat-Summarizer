import { createTool } from "@mastra/core/tools";
import { z } from "zod";

export const sendGroupMessageTool = createTool({
  id: "send-group-message",
  description:
    "Sends a message to a Telegram group or channel. Used to send help information or error messages to the group.",
  inputSchema: z.object({
    chatId: z.number().describe("The Telegram chat ID to send the message to"),
    message: z.string().describe("The message text to send"),
    replyToMessageId: z.number().optional().describe("The message ID to reply to"),
    parseMode: z.enum(["HTML", "Markdown", "MarkdownV2"]).optional().describe("The parse mode for formatting"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    messageId: z.number().optional(),
    error: z.string().optional(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🔧 [sendGroupMessageTool] Sending group message:", {
      chatId: context.chatId,
      messageLength: context.message.length,
    });

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      logger?.error("❌ [sendGroupMessageTool] TELEGRAM_BOT_TOKEN not configured");
      return {
        success: false,
        error: "TELEGRAM_BOT_TOKEN not configured",
      };
    }

    try {
      const body: any = {
        chat_id: context.chatId,
        text: context.message,
        parse_mode: context.parseMode || "HTML",
      };

      if (context.replyToMessageId) {
        body.reply_to_message_id = context.replyToMessageId;
      }

      const response = await fetch(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        }
      );

      const result = await response.json();

      if (!result.ok) {
        logger?.error("❌ [sendGroupMessageTool] Telegram API error:", { result });
        return {
          success: false,
          error: result.description || "Unknown Telegram API error",
        };
      }

      logger?.info("✅ [sendGroupMessageTool] Message sent successfully:", {
        messageId: result.result.message_id,
      });

      return {
        success: true,
        messageId: result.result.message_id,
      };
    } catch (error) {
      logger?.error("❌ [sendGroupMessageTool] Failed to send message:", { error });
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});
