import { GoogleGenAI } from '@google/genai';

export async function generateContentWithSchema(prompt: string, schema: any, abortSignal?: AbortSignal): Promise<string | null> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY environment variable is missing.");
    }

    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
        contents: prompt,
        config: {
            abortSignal,
            responseMimeType: 'application/json',
            responseSchema: schema,
            temperature: 0,
        }
    });

    const text = response.text;
    return (typeof text === 'string' && text.trim().length > 0) ? text.trim() : null;
}
