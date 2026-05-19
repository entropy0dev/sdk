/**
 * Usage example: Entropy0 trust gate with Vercel AI SDK + OpenAI
 *
 * npm install ai @ai-sdk/openai
 */

import { generateText, wrapLanguageModel, tool } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { entropy0TrustGate } from "./middleware";

const model = wrapLanguageModel({
  model: openai("gpt-4o"),
  middleware: entropy0TrustGate({
    apiKey: process.env.ENTROPY0_API_KEY!,
    policy: "balanced",
    onBlock: (url, action, reasonCodes) => {
      console.warn(`[entropy0] Blocked ${url} — action: ${action}, reasons: ${reasonCodes.join(", ")}`);
    },
  }),
});

const result = await generateText({
  model,
  prompt: "What content is at https://github.com? And what about https://githvb.com?",
  tools: {
    fetch_url: tool({
      description: "Fetch the content of a URL.",
      parameters: z.object({ url: z.string() }),
      execute: async ({ url }) => {
        const res = await fetch(url);
        return (await res.text()).slice(0, 2000);
      },
    }),
  },
  maxSteps: 5,
});

console.log(result.text);
