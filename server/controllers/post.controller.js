import uploadOnCloudinary from "../db/cloudinary.js";
import { Generation } from "../models/generation.model.js";
import { postQueue } from "../queues/post.queue.js";
import { Post } from "../models/post.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const generatePost = asyncHandler(async (req, res) => {
  const { prompt, tone, generateImage } = req.body;

  if (!process.env.GEMINI_API_KEY) {
    throw new ApiError(
      400,
      "Gemini API Key is missing. Please add it to your server/.env file."
    );
  }
  if (!prompt) {
    throw new ApiError(400, "Prompt is required.");
  }
  if (generateImage && !process.env.REPLICATE_API_TOKEN) {
    throw new ApiError(
      400,
      "Replicate API Token is missing. Please add it to your server/.env file."
    );
  }

  const job = await postQueue.add("generate-post", {
    userId: req.user._id.toString(),
    prompt,
    tone,
    generateImage: Boolean(generateImage),
  });

  return res
    .status(202)
    .json(
      new ApiResponse(
        202,
        { jobId: job.id, status: "queued" },
        "Post generation queued"
      )
    );
});


export const getGenerations = asyncHandler(async (req, res) => {
  const generations = await Generation.find({ user: req.user._id }).sort({
    createdAt: -1,
  });

  return res
    .status(200)
    .json(
      new ApiResponse(200, generations, "Generations fetched successfully")
    );
});

export const getPosts = asyncHandler(async (req, res) => {
  const posts = await Post.find({ user: req.user._id }).sort({ createdAt: -1 });

  return res
    .status(200)
    .json(new ApiResponse(200, posts, "Posts fetched successfully"));
});

// Schedule post
// POST /api/posts
export const schedulePost = asyncHandler(async (req, res) => {
  let rawPlatforms = req.body.platforms || req.body.platform;

  let parsedPlatforms = rawPlatforms;
  if (typeof rawPlatforms === "string") {
    try {
      parsedPlatforms = JSON.parse(rawPlatforms).map((p) =>
        typeof p === "string" ? p : p.name
      );
    } catch (e) {
      parsedPlatforms = rawPlatforms.split(",");
    }
  }
  if (!Array.isArray(parsedPlatforms) && parsedPlatforms) {
    parsedPlatforms = [parsedPlatforms];
  }

  const { content, scheduledFor, status } = req.body;

  let mediaUrl = req.body.mediaUrl;
  let mediaType = req.body.mediaType;

  if (req.file) {
    const uploadResult = await uploadOnCloudinary(req.file.path);

    if (!uploadResult) {
      throw new ApiError(500, "Failed to upload media file to Cloudinary");
    }

    mediaUrl = uploadResult.secure_url;
    mediaType = uploadResult.resource_type === "video" ? "video" : "image";
  }

  const post = await Post.create({
    user: req.user._id,
    content,
    platforms: parsedPlatforms,
    mediaUrl,
    mediaType,
    scheduledFor,
    status: status || "scheduled",
  });
  const delay = scheduledFor
    ? Math.max(0, new Date(scheduledFor).getTime() - Date.now())
    : 0;
  if (status === "scheduled" || scheduledFor) {
    await postQueue.add(
      "publish-post",
      { postId: post._id.toString() },
      { delay, jobId: `publish-${post._id}` }
    );
  }

  return res
    .status(201)
    .json(new ApiResponse(201, post, "Post scheduled successfully"));
});


export const getJobStatus = asyncHandler(async (req, res) => {
  const { jobId } = req.params;

  const job = await postQueue.getJob(jobId);

  if (!job) {
    throw new ApiError(404, "Job not found");
  }

  if (job.data.userId !== req.user._id.toString()) {
    throw new ApiError(403, "You are not authorized to access this job");
  }

  const state = await job.getState();

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        jobId: job.id,
        state,
        result: state === "completed" ? job.returnvalue : null,
        failedReason: state === "failed" ? job.failedReason : null,
      },
      "Job status fetched successfully"
    )
  );
});