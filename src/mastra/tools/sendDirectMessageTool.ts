import { createTool } from "@mastra/core/tools";
import { z } from "zod";

export const sendDirectMessageTool = createTool({
  id: "send-direct-message",
  description:
    "Sends a direct message to a Telegram user. Used to send the summary privately to the user who requested it.",
  inputSchema: z.object({
    userId: z.number().describe("The Telegram user ID to send the message to"),
    message: z.string().describe("The message text to send"),
    parseMode: z.enum(["HTML", "Markdown", "MarkdownV2"]).optional().describe("The parse mode for formatting"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    messageId: z.number().optional(),
    error: z.string().optional(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🔧 [sendDirectMessageTool] Sending direct message:", {
      userId: context.userId,
      messageLength: context.message.length,
    });

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      logger?.error("❌ [sendDirectMessageTool] TELEGRAM_BOT_TOKEN not configured");
      return {
        success: false,
        error: "TELEGRAM_BOT_TOKEN not configured",
      };
    }

    try {
      const response = await fetch(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            chat_id: context.userId,
            text: context.message,
            parse_mode: context.parseMode || "HTML",
          }),
        }
      );

      const result = await response.json();

      if (!result.ok) {
        logger?.error("❌ [sendDirectMessageTool] Telegram API error:", { result });
        
        if (result.description?.includes("bot was blocked") || result.description?.includes("chat not found")) {
          return {
            success: false,
            error: "Пользователь должен сначала начать диалог с ботом, чтобы получать личные сообщения. Отправьте /start боту в личных сообщениях.",
          };
        }
        
        return {
          success: false,
          error: result.description || "Unknown Telegram API error",
        };
      }

      logger?.info("✅ [sendDirectMessageTool] Message sent successfully:", {
        messageId: result.result.message_id,
      });

      return {
        success: true,
        messageId: result.result.message_id,
      };
    } catch (error) {
      logger?.error("❌ [sendDirectMessageTool] Failed to send message:", { error });
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});
