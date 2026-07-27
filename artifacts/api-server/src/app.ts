import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { loaderFilesRouter } from "./routes/loader";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// In production, CORS_ORIGIN must be set to the exact dashboard origin(s).
// In development, reflect the requesting origin to make local testing easier.
const isProduction = process.env.NODE_ENV === "production";
const configuredOrigin = process.env.CORS_ORIGIN;
const corsOrigin = isProduction && configuredOrigin ? configuredOrigin : true;
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(helmet());
app.use(cookieParser());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

app.use("/api", router);
// Loader file URLs must be at the root domain (e.g. https://luarguard.xyz/files/v4/loaders/:hash.lua)
app.use(loaderFilesRouter);

export default app;
