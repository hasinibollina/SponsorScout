async function analyzeWithGemini(prompt) {
  const { GoogleGenAI } = await import("@google/genai");

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
  });

  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const startTime = Date.now();

    try {
      console.log(
        `Gemini: Starting analysis (attempt ${attempt}/${maxAttempts})...`
      );

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: prompt,
        config: {
          httpOptions: {
            timeout: 120000,
          },
        },
      });

      if (!response.text) {
        throw new Error("Gemini returned an empty response.");
      }

      console.log(
        `Gemini: Analysis completed in ${(
          (Date.now() - startTime) / 1000
        ).toFixed(2)} seconds.`
      );

      return response.text;
    }  catch (error) {
  console.error(
    `Gemini attempt ${attempt} failed:`,
    error.message
  );

  // Do not retry permanent client errors.
  if (
  error.status === 400 ||
  error.status === 404 ||
  error.status === 429
) {
  throw error;
}

  // Stop after the final attempt.
  if (attempt === maxAttempts) {
    throw error;
  }

  console.log("Gemini: Retrying in 3 seconds...");

  await new Promise((resolve) => setTimeout(resolve, 3000));
}
}
}
module.exports = { analyzeWithGemini };