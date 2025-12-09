import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import pg from "pg";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export const getMessagesForPeriodTool = createTool({
  id: "get-messages-for-period",
  description:
    "Retrieves messages from a specific chat for a given time period. Used to get message history for summarization.",
  inputSchema: z.object({
    chatId: z.number().describe("The Telegram chat ID"),
    periodMs: z.number().describe("The time period in milliseconds to look back"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    messages: z.array(
      z.object({
        username: z.string().nullable(),
        firstName: z.string().nullable(),
        messageText: z.string(),
        createdAt: z.string(),
      })
    ),
    totalCount: z.number(),
    error: z.string().optional(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🔧 [getMessagesForPeriodTool] Fetching messages:", {
      chatId: context.chatId,
      periodMs: context.periodMs,
    });

    try {
      const cutoffTime = new Date(Date.now() - context.periodMs);

      const result = await pool.query(
        `SELECT username, first_name, message_text, created_at 
         FROM telegram_messages 
         WHERE chat_id = $1 AND created_at >= $2
         ORDER BY created_at ASC`,
        [context.chatId, cutoffTime]
      );

      const messages = result.rows.map((row) => ({
        username: row.username,
        firstName: row.first_name,
        messageText: row.message_text,
        createdAt: row.created_at.toISOString(),
      }));

      logger?.info("✅ [getMessagesForPeriodTool] Retrieved messages:", {
        count: messages.length,
      });

      return {
        success: true,
        messages,
        totalCount: messages.length,
      };
    } catch (error) {
      logger?.error("❌ [getMessagesForPeriodTool] Failed to fetch messages:", { error });
      return {
        success: false,
        messages: [],
        totalCount: 0,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});
