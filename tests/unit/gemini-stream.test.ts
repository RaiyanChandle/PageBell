import { describe, expect, it } from "vitest";
import { computeUsageAndCost } from "@/core/answer-stream";
import { GeminiProviderError, streamGeminiAnswer } from "@/worker/gemini";

const TEST_CONFIG = {
  GEMINI_API_KEY: "test-key-not-real",
  GEMINI_BASE_URL: "https://generativelanguage.googleapis.com/v1beta",
  GEMINI_MODEL: "gemini-3.5-flash-lite",
} as const;

const TEST_RATES = {
  usdInputPerM: 0.3,
  usdCachedPerM: 0.03,
  usdOutputPerM: 2.5,
};

describe("Gemini Interactions streaming adapter (T14, V03)", () => {
  it("computes the exact $0.000496 reference estimate in nanodollars", () => {
    const usage = computeUsageAndCost(
      {
        inputTokens: 1000,
        cachedTokens: 200,
        outputTokens: 80,
        thoughtTokens: 20,
        totalTokens: 1100,
      },
      TEST_RATES
    );
    expect(usage.usageState).toBe("complete");
    expect(usage.estimatedUsdNanos).toBe(496_000);
  });

  it("streams split UTF-8 SSE frames, drops thought steps, and emits unit 0 before stream closes", async () => {
    const encoder = new TextEncoder();
    const emittedBeforeClose: Array<{ id: string; text: string; index: number }> = [];

    const part1 =
      'event: content.delta\ndata: {"event_type":"content.delta","delta":{"type":"thought","text":"thinking..."}}\n\n' +
      'event: content.delta\ndata: {"event_type":"content.delta","delta":{"type":"text","text":"{\\"units\\":[{\\"id\\":\\"u1\\",\\"text\\":\\"Flat repair ' +
      'costs $18.\\"}"}}\n\n';

    const part2 =
      'event: content.delta\ndata: {"event_type":"content.delta","delta":{"type":"text","text":",{\\"id\\":\\"u2\\",\\"text\\":\\"Includes tube.\\"}]}"}}\n\n' +
      'event: interaction.completed\ndata: {"event_type":"interaction.completed","interaction":{"status":"completed","usage":{"total_input_tokens":1000,"total_cached_tokens":200,"total_output_tokens":80,"total_thought_tokens":20,"total_tokens":1100}}}\n\n';

    let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
        // Split part1 mid-frame across two chunks
        const bytes1 = encoder.encode(part1);
        const mid = Math.floor(bytes1.length / 2);
        controller.enqueue(bytes1.slice(0, mid));
        controller.enqueue(bytes1.slice(mid));
      },
    });

    const promise = streamGeminiAnswer({
      config: TEST_CONFIG,
      rates: TEST_RATES,
      question: "How much is a flat repair?",
      evidence: [
        { id: "u1", topic: "Service prices", text: "Flat repair costs $18." },
        { id: "u2", topic: "Service prices", text: "Includes tube." },
      ],
      onUnit: (unit, index) => {
        emittedBeforeClose.push({ ...unit, index });
      },
      fetchImpl: async () => new Response(body, { status: 200 }),
    });

    // Wait a tick so part1 is processed while stream is still open
    await new Promise((r) => setTimeout(r, 20));
    expect(emittedBeforeClose).toEqual([
      { id: "u1", text: "Flat repair costs $18.", index: 0 },
    ]);

    controllerRef.enqueue(encoder.encode(part2));
    controllerRef.close();

    const result = await promise;
    expect(result.completed).toBe(true);
    expect(result.units).toEqual([
      { id: "u1", text: "Flat repair costs $18." },
      { id: "u2", text: "Includes tube." },
    ]);
    expect(result.usage.estimatedUsdNanos).toBe(496_000);
  });

  it("rejects truncated streams missing interaction.completed", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"event_type":"content.delta","delta":{"type":"text","text":"{\\"units\\":[]}"}}\n\n'
          )
        );
        controller.close();
      },
    });

    await expect(
      streamGeminiAnswer({
        config: TEST_CONFIG,
        rates: TEST_RATES,
        question: "Test?",
        evidence: [],
        fetchImpl: async () => new Response(body, { status: 200 }),
      })
    ).rejects.toThrow(GeminiProviderError);
  });
});
