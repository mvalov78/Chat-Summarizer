import { Mastra } from "@mastra/core";
import { MastraError } from "@mastra/core/error";
import { PinoLogger } from "@mastra/loggers";
import { LogLevel, MastraLogger } from "@mastra/core/logger";
import pino from "pino";
import { MCPServer } from "@mastra/mcp";
import { NonRetriableError } from "inngest";
import { z } from "zod";

import { sharedPostgresStorage } from "./storage";
import { inngest, inngestServe } from "./inngest";

import { registerTelegramTrigger } from "../triggers/telegramTriggers";
import { telegramSummaryAgent } from "./agents/telegramSummaryAgent";
import { telegramSummaryWorkflow } from "./workflows/telegramSummaryWorkflow";

class ProductionPinoLogger extends MastraLogger {
  protected logger: pino.Logger;

  constructor(
    options: {
      name?: string;
      level?: LogLevel;
    } = {},
  ) {
    super(options);

    this.logger = pino({
      name: options.name || "app",
      level: options.level || LogLevel.INFO,
      base: {},
      formatters: {
        level: (label: string, _number: number) => ({
          level: label,
        }),
      },
      timestamp: () => `,"time":"${new Date(Date.now()).toISOString()}"`,
    });
  }

  debug(message: string, args: Record<string, any> = {}): void {
    this.logger.debug(args, message);
  }

  info(message: string, args: Record<string, any> = {}): void {
    this.logger.info(args, message);
  }

  warn(message: string, args: Record<string, any> = {}): void {
    this.logger.warn(args, message);
  }

  error(message: string, args: Record<string, any> = {}): void {
    this.logger.error(args, message);
  }
}

export const mastra = new Mastra({
  storage: sharedPostgresStorage,
  workflows: { telegramSummaryWorkflow },
  agents: { telegramSummaryAgent },
  mcpServers: {
    allTools: new MCPServer({
      name: "allTools",
      version: "1.0.0",
      tools: {},
    }),
  },
  bundler: {
    externals: [
      "@slack/web-api",
      "inngest",
      "inngest/hono",
      "hono",
      "hono/streaming",
    ],
    sourcemap: true,
  },
  server: {
    host: "0.0.0.0",
    port: 5000,
    middleware: [
      async (c, next) => {
        const mastra = c.get("mastra");
        const logger = mastra?.getLogger();
        logger?.debug("[Request]", { method: c.req.method, url: c.req.url });
        try {
          await next();
        } catch (error) {
          logger?.error("[Response]", {
            method: c.req.method,
            url: c.req.url,
            error,
          });
          if (error instanceof MastraError) {
            if (error.id === "AGENT_MEMORY_MISSING_RESOURCE_ID") {
              throw new NonRetriableError(error.message, { cause: error });
            }
          } else if (error instanceof z.ZodError) {
            throw new NonRetriableError(error.message, { cause: error });
          }

          throw error;
        }
      },
    ],
    apiRoutes: [
      {
        path: "/api/inngest",
        method: "ALL",
        createHandler: async ({ mastra }) => inngestServe({ mastra, inngest }),
      },

      ...registerTelegramTrigger({
        triggerType: "telegram/message",
        handler: async (mastra, triggerInfo) => {
          const logger = mastra.getLogger();
          logger?.info("🚀 [TelegramTrigger] Starting workflow for message", {
            chatId: triggerInfo.params.chatId,
            messageId: triggerInfo.params.messageId,
          });

          const run = await telegramSummaryWorkflow.createRunAsync();
          const result = await run.start({
            inputData: {
              chatId: triggerInfo.params.chatId,
              chatTitle: triggerInfo.params.chatTitle,
              userId: triggerInfo.params.userId,
              username: triggerInfo.params.userName,
              firstName: triggerInfo.params.firstName,
              messageText: triggerInfo.params.messageText,
              messageId: triggerInfo.params.messageId,
              isBotMentioned: triggerInfo.params.isBotMentioned,
              isGroupChat: triggerInfo.params.isGroupChat,
            },
          });

          logger?.info("✅ [TelegramTrigger] Workflow completed", { result });
        },
      }),
    ],
  },
  logger:
    process.env.NODE_ENV === "production"
      ? new ProductionPinoLogger({
          name: "Mastra",
          level: "info",
        })
      : new PinoLogger({
          name: "Mastra",
          level: "info",
        }),
});

if (Object.keys(mastra.getWorkflows()).length > 1) {
  throw new Error(
    "More than 1 workflows found. Currently, more than 1 workflows are not supported in the UI, since doing so will cause app state to be inconsistent.",
  );
}

if (Object.keys(mastra.getAgents()).length > 1) {
  throw new Error(
    "More than 1 agents found. Currently, more than 1 agents are not supported in the UI, since doing so will cause app state to be inconsistent.",
  );
}

async function setupTelegramWebhook() {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const replitDomains = process.env.REPLIT_DOMAINS;
  
  if (!botToken || !replitDomains) {
    console.log("⚠️ [Webhook Setup] Missing TELEGRAM_BOT_TOKEN or REPLIT_DOMAINS, skipping webhook setup");
    return;
  }
  
  const productionDomain = replitDomains.split(",")[0];
  const webhookUrl = `https://${productionDomain}/webhooks/telegram/action`;
  
  try {
    const response = await fetch(
      `https://api.telegram.org/bot${botToken}/setWebhook?url=${encodeURIComponent(webhookUrl)}`,
      { method: "GET" }
    );
    const result = await response.json();
    
    if (result.ok) {
      console.log(`✅ [Webhook Setup] Telegram webhook set to: ${webhookUrl}`);
    } else {
      console.error("❌ [Webhook Setup] Failed to set webhook:", result.description);
    }
  } catch (error) {
    console.error("❌ [Webhook Setup] Error setting webhook:", error);
  }
}

if (process.env.NODE_ENV === "production") {
  setupTelegramWebhook();
}
