import { createStep, createWorkflow } from "../inngest";
import { z } from "zod";
import { telegramSummaryAgent } from "../agents/telegramSummaryAgent";

const processWithAgent = createStep({
  id: "process-with-agent",
  description: "Processes the incoming Telegram message using the AI agent to generate a response",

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
    userId: z.number(),
    chatId: z.number(),
    messageId: z.number(),
    isBotMentioned: z.boolean(),
    isGroupChat: z.boolean(),
    shouldSendToUser: z.boolean(),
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
${inputData.isGroupChat 
  ? (inputData.isBotMentioned 
      ? "Бот был упомянут. Сначала сохрани сообщение в базу. Затем проверь, есть ли команда времени для резюме или запрос справки. Верни текст ответа (резюме или справку)." 
      : "Просто сохрани это сообщение в базу данных для будущего резюме. Верни короткое подтверждение 'MESSAGE_STORED'.") 
  : "Это личное сообщение боту. Если это /start или /help, верни текст справки. Иначе объясни как пользоваться ботом."}
`;

    try {
      const response = await telegramSummaryAgent.generateLegacy(
        [{ role: "user", content: contextInfo }],
        {
          maxSteps: 10,
        }
      );

      const agentResponse = response.text || "Обработка завершена";
      
      const shouldSendToUser = inputData.isBotMentioned || !inputData.isGroupChat;
      const isJustStoringMessage = agentResponse === "MESSAGE_STORED" || agentResponse.includes("MESSAGE_STORED");

      logger?.info("✅ [Step 1] Agent processing complete", {
        responseLength: agentResponse.length,
        shouldSendToUser,
        isJustStoringMessage,
      });

      return {
        agentResponse,
        userId: inputData.userId,
        chatId: inputData.chatId,
        messageId: inputData.messageId,
        isBotMentioned: inputData.isBotMentioned,
        isGroupChat: inputData.isGroupChat,
        shouldSendToUser: shouldSendToUser && !isJustStoringMessage,
        success: true,
      };
    } catch (error) {
      logger?.error("❌ [Step 1] Agent processing failed:", { error });
      return {
        agentResponse: `Ошибка обработки: ${error instanceof Error ? error.message : String(error)}`,
        userId: inputData.userId,
        chatId: inputData.chatId,
        messageId: inputData.messageId,
        isBotMentioned: inputData.isBotMentioned,
        isGroupChat: inputData.isGroupChat,
        shouldSendToUser: inputData.isBotMentioned,
        success: false,
      };
    }
  },
});

const sendToTelegram = createStep({
  id: "send-to-telegram",
  description: "Sends the agent's response to Telegram (direct message to user or group message)",

  inputSchema: z.object({
    agentResponse: z.string(),
    userId: z.number(),
    chatId: z.number(),
    messageId: z.number(),
    isBotMentioned: z.boolean(),
    isGroupChat: z.boolean(),
    shouldSendToUser: z.boolean(),
    success: z.boolean(),
  }),

  outputSchema: z.object({
    completed: z.boolean(),
    messageSent: z.boolean(),
    sendMethod: z.string(),
    error: z.string().optional(),
  }),

  execute: async ({ inputData, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📤 [Step 2] Sending response to Telegram...", {
      shouldSendToUser: inputData.shouldSendToUser,
      userId: inputData.userId,
      chatId: inputData.chatId,
    });

    if (!inputData.shouldSendToUser) {
      logger?.info("✅ [Step 2] No message to send (just storing)");
      return {
        completed: true,
        messageSent: false,
        sendMethod: "none",
      };
    }

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      logger?.error("❌ [Step 2] TELEGRAM_BOT_TOKEN not configured");
      return {
        completed: false,
        messageSent: false,
        sendMethod: "none",
        error: "TELEGRAM_BOT_TOKEN not configured",
      };
    }

    const sendMessage = async (chatId: number, text: string, replyToMessageId?: number): Promise<{ success: boolean; error?: string }> => {
      try {
        const body: any = {
          chat_id: chatId,
          text: text,
          parse_mode: "HTML",
        };

        if (replyToMessageId) {
          body.reply_to_message_id = replyToMessageId;
        }

        const response = await fetch(
          `https://api.telegram.org/bot${botToken}/sendMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        );

        const result = await response.json();

        if (!result.ok) {
          return { success: false, error: result.description || "Unknown error" };
        }

        return { success: true };
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : String(error) };
      }
    };

    const directResult = await sendMessage(inputData.userId, inputData.agentResponse);

    if (directResult.success) {
      logger?.info("✅ [Step 2] Message sent to user's DM successfully");
      return {
        completed: true,
        messageSent: true,
        sendMethod: "direct_message",
      };
    }

    logger?.warn("⚠️ [Step 2] Failed to send DM, trying group message", { error: directResult.error });

    if (inputData.isGroupChat) {
      let fallbackMessage = inputData.agentResponse;
      
      if (directResult.error?.includes("bot was blocked") || directResult.error?.includes("chat not found")) {
        fallbackMessage = `⚠️ Не удалось отправить вам личное сообщение. Пожалуйста, начните диалог с ботом (/start в личных сообщениях), чтобы получать резюме приватно.\n\n${inputData.agentResponse}`;
      }

      const groupResult = await sendMessage(inputData.chatId, fallbackMessage, inputData.messageId);

      if (groupResult.success) {
        logger?.info("✅ [Step 2] Message sent to group as fallback");
        return {
          completed: true,
          messageSent: true,
          sendMethod: "group_fallback",
        };
      }

      logger?.error("❌ [Step 2] Failed to send to both DM and group", { groupError: groupResult.error });
      return {
        completed: false,
        messageSent: false,
        sendMethod: "failed",
        error: `DM: ${directResult.error}, Group: ${groupResult.error}`,
      };
    }

    logger?.error("❌ [Step 2] Failed to send message", { error: directResult.error });
    return {
      completed: false,
      messageSent: false,
      sendMethod: "failed",
      error: directResult.error,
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
    messageSent: z.boolean(),
    sendMethod: z.string(),
    error: z.string().optional(),
  }),
})
  .then(processWithAgent as any)
  .then(sendToTelegram as any)
  .commit();
