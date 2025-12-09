import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import pg from "pg";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export const storeMessageTool = createTool({
  id: "store-message",
  description:
    "Stores a message from a Telegram group/channel into the database for later summarization. Should be called for every incoming message.",
  inputSchema: z.object({
    chatId: z.number().describe("The Telegram chat ID"),
    chatTitle: z.string().optional().describe("The chat title/name"),
    userId: z.number().describe("The user ID who sent the message"),
    username: z.string().optional().describe("The username of the sender"),
    firstName: z.string().optional().describe("The first name of the sender"),
    messageText: z.string().describe("The message text content"),
    messageId: z.number().describe("The Telegram message ID"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    messageId: z.number().optional(),
    error: z.string().optional(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🔧 [storeMessageTool] Storing message:", {
      chatId: context.chatId,
      messageId: context.messageId,
    });

    try {
      const result = await pool.query(
        `INSERT INTO telegram_messages 
         (chat_id, chat_title, user_id, username, first_name, message_text, message_id) 
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (chat_id, message_id) DO NOTHING
         RETURNING id`,
        [
          context.chatId,
          context.chatTitle || null,
          context.userId,
          context.username || null,
          context.firstName || null,
          context.messageText,
          context.messageId,
        ]
      );

      logger?.info("✅ [storeMessageTool] Message stored successfully");

      return {
        success: true,
        messageId: result.rows[0]?.id,
      };
    } catch (error) {
      logger?.error("❌ [storeMessageTool] Failed to store message:", { error });
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});
