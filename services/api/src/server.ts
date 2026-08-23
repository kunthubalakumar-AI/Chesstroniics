import "dotenv/config";
import { createApp } from "./app";
import { config } from "./config";
import { log } from "./lib/observability";

const app = createApp();

app.listen(config.port, () => {
  log("info", "server_started", { port: config.port, env: config.env, authProvider: config.authProvider });
});
