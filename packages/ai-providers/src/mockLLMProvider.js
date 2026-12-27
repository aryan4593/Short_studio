const mockPhrase = (topic) =>
  `Mock-only narration about ${topic}: this is demonstration content, not factual research or a finished script.`;

function makeNarration(wordCount, topic) {
  const words = mockPhrase(topic).split(/\s+/);
  return Array.from({ length: wordCount }, (_, index) => words[index % words.length]).join(" ");
}

function createMockScript(context) {
  if (context.task === "video-ideas") {
    return {
      ideas: ["A hidden doorway", "The last train", "A floating garden"].map((topic) => ({
        topic,
        prompt:
          `Test idea about ${topic.toLowerCase()}. Reveal an unexpected detail in the final scene. ${context.preferences.slice(0, 120)}`.trim(),
      })),
    };
  }
  const { topic, config } = context;
  const wordsPerMinute = context.wordsPerMinute ?? 145;
  const baseSeconds = Math.floor(config.targetDuration / config.sceneCount);
  const extraSeconds = config.targetDuration % config.sceneCount;
  const scenes = Array.from({ length: config.sceneCount }, (_, index) => {
    const duration = baseSeconds + (index < extraSeconds ? 1 : 0);
    const wordCount = Math.max(1, Math.round((duration * wordsPerMinute) / 60));
    return {
      sceneNumber: index + 1,
      duration,
      narration: makeNarration(wordCount, topic),
      visualDescription: `Test-only placeholder visual illustrating ${topic}.`,
      mood: "neutral",
      transition: "cut",
    };
  });
  const narration = scenes.map((scene) => scene.narration).join(" ");
  return {
    title: `TEST OUTPUT: ${topic.slice(0, 80)}`,
    hook: `Mock-only hook for ${topic}.`,
    totalDuration: config.targetDuration,
    language: config.language,
    narration,
    scenes,
    callToAction: config.includeCallToAction ? "Mock-only call to action." : "",
    description: `Test output only. No factual research was performed for ${topic}.`,
    hashtags: ["#MockOutput", "#TestData"],
  };
}

/** @implements {import('./contract.js').LLMProvider} */
/** Deterministic test provider. Its generated content is prominently labeled test-only. */
export class MockLLMProvider {
  constructor({ responseFactory = createMockScript } = {}) {
    this.responseFactory = responseFactory;
    this.name = "mock";
  }

  async generateText({ userPrompt }) {
    return `MOCK TEST OUTPUT: ${userPrompt}`;
  }

  async generateStructuredOutput({ context }) {
    return this.responseFactory(context);
  }

  async healthCheck() {
    return { ok: true, provider: this.name, model: "deterministic-test-provider" };
  }
}
