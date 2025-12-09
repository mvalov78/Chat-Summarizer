import { createStep, createWorkflow } from "../inngest";
import { z } from "zod";
import { telegramSummaryAgent } from "../agents/telegramSummaryAgent";

const processWithAgent = createStep({
  id: "process-with-agent",
  description: "Processes the incoming Telegram message using the AI agent with summarization tools",

  inputSchema: z.object({
    chatId: z.number().describe("The Telegram chat ID"),
    chatTitle: z.string().optional().describe("The chat title"),
    userId: z.number().describe("The user ID who sent the message"),
    username: z.string().optional().describe("The username of the sender"),
    firstName: z.string().optional().describe("The first name of the sender"),
    messageText: z.string().describe("The message text"),
    messageId: z.number().describe("The Telegram message ID"),
    isBotMentioned: z.boolean().describe("Whether the bot was mentioned in the message"),
    isGroupChat: z.boolean().describe("Whether this is a group chat or private message"),
  }),

  outputSchema: z.object({
    agentResponse: z.string(),
    success: z.boolean(),
  }),

  execute: async ({ inputData, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🚀 [Step 1] Processing Telegram message with agent...", {
      chatId: inputData.chatId,
      messageId: inputData.messageId,
      isBotMentioned: inputData.isBotMentioned,
    });

    const contextInfo = `
КОНТЕКСТ ВХОДЯЩЕГО СООБЩЕНИЯ:
- Chat ID: ${inputData.chatId}
- Chat Title: ${inputData.chatTitle || "Не указано"}
- User ID: ${inputData.userId}
- Username: ${inputData.username || "Не указано"}
- First Name: ${inputData.firstName || "Не указано"}
- Message ID: ${inputData.messageId}
- Is Group Chat: ${inputData.isGroupChat}
- Bot Mentioned: ${inputData.isBotMentioned}

СООБЩЕНИЕ ПОЛЬЗОВАТЕЛЯ:
${inputData.messageText}

ИНСТРУКЦИЯ:
${inputData.isGroupChat ? (inputData.isBotMentioned ? "Бот был упомянут. Проверь, есть ли команда времени для резюме или запрос справки. Также сохрани это сообщение в базу." : "Просто сохрани это сообщение в базу данных для будущего резюме.") : "Это личное сообщение боту. Если это /start или /help, покажи справку. Иначе объясни как пользоваться ботом."}
`;

    try {
      const response = await telegramSummaryAgent.generateLegacy(
        [{ role: "user", content: contextInfo }],
        {
          maxSteps: 10,
        }
      );

      logger?.info("✅ [Step 1] Agent processing complete", {
        responseLength: response.text?.length || 0,
      });

      return {
        agentResponse: response.text || "Обработка завершена",
        success: true,
      };
    } catch (error) {
      logger?.error("❌ [Step 1] Agent processing failed:", { error });
      return {
        agentResponse: `Ошибка обработки: ${error instanceof Error ? error.message : String(error)}`,
        success: false,
      };
    }
  },
});

const sendResponse = createStep({
  id: "send-response",
  description: "Sends the agent's response back to Telegram if needed",

  inputSchema: z.object({
    agentResponse: z.string(),
    success: z.boolean(),
  }),

  outputSchema: z.object({
    completed: z.boolean(),
    message: z.string(),
  }),

  execute: async ({ inputData, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📤 [Step 2] Finalizing workflow...", {
      success: inputData.success,
    });

    logger?.info("✅ [Step 2] Workflow completed", {
      agentResponse: inputData.agentResponse.substring(0, 200),
    });

    return {
      completed: true,
      message: inputData.agentResponse,
    };
  },
});

export const telegramSummaryWorkflow = createWorkflow({
  id: "telegram-summary-workflow",

  inputSchema: z.object({
    chatId: z.number(),
    chatTitle: z.string().optional(),
    userId: z.number(),
    username: z.string().optional(),
    firstName: z.string().optional(),
    messageText: z.string(),
    messageId: z.number(),
    isBotMentioned: z.boolean(),
    isGroupChat: z.boolean(),
  }) as any,

  outputSchema: z.object({
    completed: z.boolean(),
    message: z.string(),
  }),
})
  .then(processWithAgent as any)
  .then(sendResponse as any)
  .commit();
