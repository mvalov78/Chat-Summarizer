import { createStep, createWorkflow } from "../inngest";
import { z } from "zod";
import { telegramSummaryAgent } from "../agents/telegramSummaryAgent";

const prepareSummaryRequest = createStep({
  id: "prepare-summary-request",
  description: "Deletes the command from group and sends 'preparing' message to user DM",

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
    chatId: z.number(),
    chatTitle: z.string(),
    userId: z.number(),
    username: z.string().optional(),
    firstName: z.string().optional(),
    messageText: z.string(),
    messageId: z.number(),
    isBotMentioned: z.boolean(),
    isGroupChat: z.boolean(),
    preparingMessageId: z.number().optional(),
    isSummaryRequest: z.boolean(),
  }),

  execute: async ({ inputData, mastra }) => {
    const logger = mastra?.getLogger();
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatTitle = inputData.chatTitle || "группа";
    
    const isSummaryRequest = inputData.isBotMentioned && inputData.isGroupChat && 
      /\d+[dhm]/i.test(inputData.messageText);

    logger?.info("🔍 [Step 1] Checking if summary request...", {
      isSummaryRequest,
      messageText: inputData.messageText,
    });

    if (!isSummaryRequest) {
      return {
        ...inputData,
        chatTitle,
        isSummaryRequest: false,
        preparingMessageId: undefined,
      };
    }

    logger?.info("📝 [Step 1] Summary request detected, preparing UX flow...");

    try {
      await fetch(
        `https://api.telegram.org/bot${botToken}/deleteMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: inputData.chatId,
            message_id: inputData.messageId,
          }),
        }
      );
      logger?.info("✅ [Step 1] Deleted command message from group");
    } catch (error) {
      logger?.warn("⚠️ [Step 1] Could not delete command message:", { error });
    }

    let preparingMessageId: number | undefined;
    try {
      const response = await fetch(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: inputData.userId,
            text: `⏳ Готовится резюме по <b>${chatTitle}</b>...`,
            parse_mode: "HTML",
          }),
        }
      );
      const result = await response.json();
      if (result.ok && result.result?.message_id) {
        preparingMessageId = result.result.message_id;
        logger?.info("✅ [Step 1] Sent 'preparing' message to user DM", { preparingMessageId });
      }
    } catch (error) {
      logger?.warn("⚠️ [Step 1] Could not send preparing message:", { error });
    }

    return {
      ...inputData,
      chatTitle,
      isSummaryRequest: true,
      preparingMessageId,
    };
  },
});

const processWithAgent = createStep({
  id: "process-with-agent",
  description: "Processes the incoming Telegram message using the AI agent to generate a response",

  inputSchema: z.object({
    chatId: z.number(),
    chatTitle: z.string(),
    userId: z.number(),
    username: z.string().optional(),
    firstName: z.string().optional(),
    messageText: z.string(),
    messageId: z.number(),
    isBotMentioned: z.boolean(),
    isGroupChat: z.boolean(),
    preparingMessageId: z.number().optional(),
    isSummaryRequest: z.boolean(),
  }),

  outputSchema: z.object({
    agentResponse: z.string(),
    userId: z.number(),
    chatId: z.number(),
    chatTitle: z.string(),
    messageId: z.number(),
    isBotMentioned: z.boolean(),
    isGroupChat: z.boolean(),
    shouldSendToUser: z.boolean(),
    preparingMessageId: z.number().optional(),
    isSummaryRequest: z.boolean(),
    success: z.boolean(),
  }),

  execute: async ({ inputData, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🚀 [Step 2] Processing Telegram message with agent...", {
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
      ? `Бот был упомянут. Сначала сохрани сообщение в базу. Затем проверь, есть ли команда времени для резюме или запрос справки. Верни текст ответа (резюме или справку). ВАЖНО: В начале резюме укажи название группы "${inputData.chatTitle}".` 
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

      logger?.info("✅ [Step 2] Agent processing complete", {
        responseLength: agentResponse.length,
        shouldSendToUser,
        isJustStoringMessage,
      });

      return {
        agentResponse,
        userId: inputData.userId,
        chatId: inputData.chatId,
        chatTitle: inputData.chatTitle,
        messageId: inputData.messageId,
        isBotMentioned: inputData.isBotMentioned,
        isGroupChat: inputData.isGroupChat,
        shouldSendToUser: shouldSendToUser && !isJustStoringMessage,
        preparingMessageId: inputData.preparingMessageId,
        isSummaryRequest: inputData.isSummaryRequest,
        success: true,
      };
    } catch (error) {
      logger?.error("❌ [Step 2] Agent processing failed:", { error });
      return {
        agentResponse: `❌ Ошибка при создании резюме по <b>${inputData.chatTitle}</b>:\n${error instanceof Error ? error.message : String(error)}`,
        userId: inputData.userId,
        chatId: inputData.chatId,
        chatTitle: inputData.chatTitle,
        messageId: inputData.messageId,
        isBotMentioned: inputData.isBotMentioned,
        isGroupChat: inputData.isGroupChat,
        shouldSendToUser: inputData.isBotMentioned,
        preparingMessageId: inputData.preparingMessageId,
        isSummaryRequest: inputData.isSummaryRequest,
        success: false,
      };
    }
  },
});

const sendToTelegram = createStep({
  id: "send-to-telegram",
  description: "Deletes preparing message and sends final response to user",

  inputSchema: z.object({
    agentResponse: z.string(),
    userId: z.number(),
    chatId: z.number(),
    chatTitle: z.string(),
    messageId: z.number(),
    isBotMentioned: z.boolean(),
    isGroupChat: z.boolean(),
    shouldSendToUser: z.boolean(),
    preparingMessageId: z.number().optional(),
    isSummaryRequest: z.boolean(),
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
    logger?.info("📤 [Step 3] Sending response to Telegram...", {
      shouldSendToUser: inputData.shouldSendToUser,
      userId: inputData.userId,
      chatId: inputData.chatId,
      preparingMessageId: inputData.preparingMessageId,
    });

    if (!inputData.shouldSendToUser) {
      logger?.info("✅ [Step 3] No message to send (just storing)");
      return {
        completed: true,
        messageSent: false,
        sendMethod: "none",
      };
    }

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      logger?.error("❌ [Step 3] TELEGRAM_BOT_TOKEN not configured");
      return {
        completed: false,
        messageSent: false,
        sendMethod: "none",
        error: "TELEGRAM_BOT_TOKEN not configured",
      };
    }

    if (inputData.isSummaryRequest && inputData.preparingMessageId) {
      try {
        await fetch(
          `https://api.telegram.org/bot${botToken}/deleteMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: inputData.userId,
              message_id: inputData.preparingMessageId,
            }),
          }
        );
        logger?.info("✅ [Step 3] Deleted 'preparing' message");
      } catch (error) {
        logger?.warn("⚠️ [Step 3] Could not delete preparing message:", { error });
      }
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
      logger?.info("✅ [Step 3] Message sent to user's DM successfully");
      return {
        completed: true,
        messageSent: true,
        sendMethod: "direct_message",
      };
    }

    logger?.warn("⚠️ [Step 3] Failed to send DM, trying group message", { error: directResult.error });

    if (inputData.isGroupChat) {
      let fallbackMessage = inputData.agentResponse;
      
      if (directResult.error?.includes("bot was blocked") || directResult.error?.includes("chat not found")) {
        fallbackMessage = `⚠️ Не удалось отправить вам личное сообщение. Пожалуйста, начните диалог с ботом (/start в личных сообщениях), чтобы получать резюме приватно.\n\n${inputData.agentResponse}`;
      }

      const groupResult = await sendMessage(inputData.chatId, fallbackMessage, inputData.messageId);

      if (groupResult.success) {
        logger?.info("✅ [Step 3] Message sent to group as fallback");
        return {
          completed: true,
          messageSent: true,
          sendMethod: "group_fallback",
        };
      }

      logger?.error("❌ [Step 3] Failed to send to both DM and group", { groupError: groupResult.error });
      return {
        completed: false,
        messageSent: false,
        sendMethod: "failed",
        error: `DM: ${directResult.error}, Group: ${groupResult.error}`,
      };
    }

    logger?.error("❌ [Step 3] Failed to send message", { error: directResult.error });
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
  .then(prepareSummaryRequest as any)
  .then(processWithAgent as any)
  .then(sendToTelegram as any)
  .commit();
