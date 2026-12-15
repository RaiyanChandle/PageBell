import "dotenv/config";
import { getAppConfig, getGeminiConfig } from "@/server/config/env";
import { streamGeminiAnswer, GeminiProviderError } from "@/worker/gemini";

async function main(): Promise<void> {
  const appConfig = getAppConfig();
  const geminiConfig = getGeminiConfig();

  const startedAt = Date.now();
  let firstUnitAt: number | null = null;

  try {
    const result = await streamGeminiAnswer({
      config: geminiConfig,
      rates: {
        usdInputPerM: appConfig.USD_INPUT_PER_M,
        usdCachedPerM: appConfig.USD_CACHED_PER_M,
        usdOutputPerM: appConfig.USD_OUTPUT_PER_M,
      },
      question: "How much does a flat repair cost?",
      evidence: [
        {
          id: "ev_1",
          topic: "Service prices",
          text: "A flat repair costs $18 per wheel, including a standard inner tube and labor.",
        },
      ],
      onUnit: () => {
        if (firstUnitAt === null) {
          firstUnitAt = Date.now();
        }
      },
    });

    const endedAt = Date.now();
    console.log(
      JSON.stringify({
        event: "gemini.live_smoke.ok",
        model: result.model,
        completed: result.completed,
        unitCount: result.units.length,
        unitIds: result.units.map((u) => u.id),
        observedEventTypes: result.observedEventTypes,
        usage: result.usage,
        firstUnitMs: firstUnitAt ? firstUnitAt - startedAt : null,
        totalMs: endedAt - startedAt,
      })
    );
  } catch (err) {
    if (err instanceof GeminiProviderError) {
      console.error(
        JSON.stringify({
          event: "gemini.live_smoke.failed",
          category: err.category,
          statusCode: err.statusCode,
          message: err.message,
        })
      );
    } else {
      console.error(
        JSON.stringify({
          event: "gemini.live_smoke.failed",
          message: err instanceof Error ? err.message : "Unknown error",
        })
      );
    }
    process.exit(1);
  }
}

main();
