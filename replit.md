# Replit Agent & Mastra Automation Project

## Overview

This project is a TypeScript-based automation framework built on **Mastra** - an AI agent and workflow orchestration library. It enables building AI-powered automations that can be triggered by time-based schedules (cron) or external webhooks (Telegram, Slack, Linear, etc.). The system uses **Inngest** for durable workflow execution, ensuring workflows can recover from failures and resume from where they left off.

The core pattern is: **Trigger → Workflow → Agent → Tools → Response**

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Core Framework: Mastra
- **Agents**: AI entities with instructions, tools, and memory that use LLMs to solve tasks
- **Workflows**: Graph-based orchestration of multi-step processes with explicit control flow
- **Tools**: Functions that agents can call to interact with APIs, databases, or run custom logic
- **Memory**: Conversation history, semantic recall, and working memory for context persistence

### Durable Execution: Inngest
The project wraps Mastra with Inngest for durable workflow execution:
- Workflows survive failures and can resume from saved snapshots
- Step-by-step orchestration with memoization (completed steps are skipped on retry)
- Real-time monitoring via Inngest dashboard
- Located in `src/mastra/inngest/` - **this integration must be preserved**

### Trigger System
Two trigger types are supported:

1. **Time-Based (Cron)**: Uses `registerCronTrigger()` in `src/triggers/cronTriggers.ts`
   - Called before Mastra initialization, not in apiRoutes array
   - Workflows receive empty inputData

2. **Webhook-Based**: Uses `registerApiRoute()` pattern
   - Examples: `src/triggers/telegramTriggers.ts`, `src/triggers/slackTriggers.ts`
   - Spread into apiRoutes array in `src/mastra/index.ts`
   - Receives webhook payloads from external services

### Storage
- **PostgreSQL** via `@mastra/pg` for production storage
- **LibSQL** via `@mastra/libsql` for local development
- Shared storage instance in `src/mastra/storage.ts`

### Key Files
| Path | Purpose |
|------|---------|
| `src/mastra/index.ts` | Main Mastra initialization, registers agents, workflows, triggers |
| `src/mastra/agents/` | Agent definitions with instructions and tools |
| `src/mastra/workflows/` | Workflow definitions using `createWorkflow` and `createStep` |
| `src/mastra/tools/` | Tool definitions using `createTool` |
| `src/triggers/` | Trigger registration (cron, webhooks) |
| `src/mastra/inngest/` | Inngest client and durable execution setup |

### Development Commands
- `npm run dev` - Start Mastra dev server
- `npm run build` - Build for production
- `npx tsx tests/testWebhookAutomation.ts` - Test webhook triggers
- `npx tsx tests/testCronAutomation.ts` - Test cron triggers

### Important Patterns
1. **Agent calls in workflows must use `.generateLegacy()`** for Replit Playground UI compatibility
2. Workflows use Zod schemas for input/output validation
3. Inngest integration in `src/mastra/index.ts` must be preserved for durability
4. Memory requires both `thread` and `resource` IDs to store/recall information

## External Dependencies

### AI Model Providers
- **OpenAI** (`@ai-sdk/openai`): Primary LLM provider
- **OpenRouter** (`@openrouter/ai-sdk-provider`): Multi-model routing

### Messaging Integrations
- **Telegram**: Webhook-based bot integration via custom triggers
- **Slack** (`@slack/web-api`): Bot and event handling

### Infrastructure
- **Inngest** (`inngest`, `@mastra/inngest`): Durable workflow execution and event routing
- **PostgreSQL** (`pg`, `@mastra/pg`): Production database storage
- **LibSQL** (`@mastra/libsql`): Development database storage

### Required Environment Variables
```
OPENAI_API_KEY=<required for AI agents>
TELEGRAM_BOT_TOKEN=<for Telegram integration>
DATABASE_URL=<PostgreSQL connection string for production>
```