import { createTool } from "@mastra/core/tools";
import { z } from "zod";

export const parseTimeCommandTool = createTool({
  id: "parse-time-command",
  description:
    "Parses a time command from a message (e.g., '1d' for 1 day, '10h' for 10 hours, '30m' for 30 minutes). Returns the time period in milliseconds and a human-readable description.",
  inputSchema: z.object({
    message: z.string().describe("The message text that may contain a time command"),
  }),
  outputSchema: z.object({
    isValidCommand: z.boolean(),
    isHelpCommand: z.boolean(),
    periodMs: z.number().optional(),
    periodDescription: z.string().optional(),
    errorMessage: z.string().optional(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🔧 [parseTimeCommandTool] Parsing message:", { message: context.message });

    const message = context.message.trim().toLowerCase();

    if (message.includes("/help") || message.includes("/start")) {
      logger?.info("✅ [parseTimeCommandTool] Help command detected");
      return {
        isValidCommand: false,
        isHelpCommand: true,
      };
    }

    const timePattern = /(\d+)\s*(d|h|m|д|ч|м)/i;
    const match = message.match(timePattern);

    if (!match) {
      logger?.info("⚠️ [parseTimeCommandTool] No valid time command found");
      return {
        isValidCommand: false,
        isHelpCommand: false,
        errorMessage: "Не найдена команда времени. Используйте формат: 1d (дни), 10h (часы), 30m (минуты)",
      };
    }

    const value = parseInt(match[1], 10);
    const unit = match[2].toLowerCase();

    let periodMs: number;
    let periodDescription: string;

    switch (unit) {
      case "d":
      case "д":
        periodMs = value * 24 * 60 * 60 * 1000;
        periodDescription = `${value} ${value === 1 ? "день" : value < 5 ? "дня" : "дней"}`;
        break;
      case "h":
      case "ч":
        periodMs = value * 60 * 60 * 1000;
        periodDescription = `${value} ${value === 1 ? "час" : value < 5 ? "часа" : "часов"}`;
        break;
      case "m":
      case "м":
        periodMs = value * 60 * 1000;
        periodDescription = `${value} ${value === 1 ? "минута" : value < 5 ? "минуты" : "минут"}`;
        break;
      default:
        return {
          isValidCommand: false,
          isHelpCommand: false,
          errorMessage: "Неизвестная единица времени",
        };
    }

    logger?.info("✅ [parseTimeCommandTool] Parsed successfully:", { periodMs, periodDescription });

    return {
      isValidCommand: true,
      isHelpCommand: false,
      periodMs,
      periodDescription,
    };
  },
});
