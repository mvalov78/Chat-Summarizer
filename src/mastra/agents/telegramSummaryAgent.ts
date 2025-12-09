import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";
import { sharedPostgresStorage } from "../storage";
import { createOpenAI } from "@ai-sdk/openai";
import { parseTimeCommandTool } from "../tools/parseTimeCommandTool";
import { storeMessageTool } from "../tools/storeMessageTool";
import { getMessagesForPeriodTool } from "../tools/getMessagesForPeriodTool";
import { sendDirectMessageTool } from "../tools/sendDirectMessageTool";
import { sendGroupMessageTool } from "../tools/sendGroupMessageTool";

const openai = createOpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
});

export const telegramSummaryAgent = new Agent({
  name: "Telegram Summary Agent",

  instructions: `
    Ты — бот для создания резюме сообщений в Telegram группах и каналах. Твоя задача:
    
    1. ОБРАБОТКА ВХОДЯЩИХ СООБЩЕНИЙ:
       - Каждое входящее сообщение из группы/канала должно быть сохранено в базу данных с помощью инструмента store-message
       - Это необходимо для последующего создания резюме
    
    2. ОБРАБОТКА КОМАНД:
       - Когда пользователь упоминает бота с командой времени (например, "1d", "10h", "3d", "30m"):
         a) Используй parse-time-command для разбора команды
         b) Используй get-messages-for-period для получения сообщений за указанный период
         c) Создай краткое, информативное резюме на основе полученных сообщений
         d) Отправь резюме ЛИЧНО пользователю через send-direct-message (не в группу!)
       
       - Если команда /help или /start:
         Отправь справку в группу через send-group-message
    
    3. ФОРМАТ РЕЗЮМЕ:
       - Краткое (не более 500 слов)
       - Структурированное по темам
       - Выделяй ключевые темы обсуждений
       - Упоминай активных участников
       - Используй эмодзи для лучшей читаемости
       
    4. СПРАВКА ПО ИСПОЛЬЗОВАНИЮ:
       📌 <b>Как использовать бота:</b>
       
       Упомяните бота в группе с указанием периода:
       • @bot 1d - резюме за последний день
       • @bot 10h - резюме за последние 10 часов  
       • @bot 30m - резюме за последние 30 минут
       • @bot 3d - резюме за последние 3 дня
       
       💡 Резюме будет отправлено вам в личные сообщения!
       ⚠️ Убедитесь, что вы начали диалог с ботом (/start в личных сообщениях)
    
    5. ВАЖНО:
       - Если сообщений за указанный период нет, сообщи об этом пользователю
       - Если не удалось отправить личное сообщение, попроси пользователя начать диалог с ботом
       - Всегда сохраняй каждое новое сообщение в базу данных
       - Отвечай на русском языке
`,

  model: openai.responses("gpt-5"),

  tools: {
    parseTimeCommandTool,
    storeMessageTool,
    getMessagesForPeriodTool,
    sendDirectMessageTool,
    sendGroupMessageTool,
  },

  memory: new Memory({
    options: {
      threads: {
        generateTitle: true,
      },
      lastMessages: 10,
    },
    storage: sharedPostgresStorage,
  }),
});
