import app from "./app";
import { logger } from "./lib/logger";
import { startDiscordBot } from "./discord/bot";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Start the Discord bot after the API is up whenever the credentials are
  // configured so it can be tested in development as well as production.
  if (process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_CLIENT_ID) {
    startDiscordBot().catch((err) => {
      logger.error({ err }, "Discord bot crashed");
    });
  } else {
    logger.info("Discord bot not started: missing DISCORD_BOT_TOKEN or DISCORD_CLIENT_ID");
  }
});
