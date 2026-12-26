import { Worker } from "bullmq";
import { GoogleGenAI } from "@google/genai";
import Replicate from "replicate";
import { v2 as cloudinary } from "cloudinary";
import { Generation } from "../models/generation.model.js";
import { redisConnection } from "../config/redis.js";

const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });

cloudinary.config({
  cloud_name: String(process.env.CLOUDINARY_CLOUD_NAME).trim(),
  api_key: String(process.env.CLOUDINARY_API_KEY).trim(),
  api_secret: String(process.env.CLOUDINARY_API_SECRET).trim(),
  secure: true,
});

export const postWorker = new Worker(
  "post-jobs",
  async (job) => {
    if (job.name !== "generate-post") return;

    const { userId, prompt, tone, generateImage } = job.data;
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: `Generate a social media post based on this prompt: "${prompt}".
Tone: ${tone}.
Include relevant hashtags.
Format the response as JSON with "content" and "imagePrompt" fields.
The "imagePrompt" should be a highly descriptive prompt for an image generator that complements the post.`,
    });

    let content = response.text || "";
    let imagePrompt = prompt;

    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      const data = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
      if (data) {
        content = data.content ?? content;
        imagePrompt = data.imagePrompt ?? prompt;
      }
    } catch {}

    let mediaUrl = "";
    if (generateImage) {
      const output = await replicate.run("black-forest-labs/flux-schnell", {
        input: { prompt: imagePrompt || prompt, go_fast: true },
      });

      const rawOutput = Array.isArray(output) ? output[0] : output;
      const urlObj =
        typeof rawOutput?.url === "function"
          ? rawOutput.url()
          : String(rawOutput);
      const tempUrl = urlObj?.href ? urlObj.href : urlObj.toString();

      const uploadResult = await cloudinary.uploader.upload(tempUrl, {
        folder: "ai-generations",
      });
      mediaUrl = uploadResult.secure_url;
    }

    return Generation.create({
      user: userId,
      prompt,
      content,
      mediaUrl,
      mediaType: mediaUrl ? "image" : undefined,
      tone,
    });
  },
  { connection: redisConnection, concurrency: 3 }
);
postWorker.on("ready", () => {
  console.log("BullMQ Worker is ready!");
});

postWorker.on("error", (err) => {
  console.error("Worker error:", err);
});