import "dotenv/config";
import { app } from "./app.js";
import connectDB from "./db/mongodb.js";
import { initScheduler } from "./services/scheduler.services.js";

const PORT = process.env.PORT || 3000;

const startServer = async () => {
  try {
    await connectDB();

    await import("./workers/post.worker.js")

    initScheduler();

    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });

  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
};

startServer();