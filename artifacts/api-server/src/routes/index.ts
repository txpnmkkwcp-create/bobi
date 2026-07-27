import { Router, type IRouter } from "express";
import healthRouter from "./health";
import panelsRouter from "./panels";
import keysRouter from "./keys";
import executionsRouter from "./executions";
import usersRouter from "./users";
import logsRouter from "./logs";
import loaderRouter from "./loader";
import freeRouter from "./free";
import authRouter from "./auth";
import buyerRouter from "./buyer";
import adminRouter from "./admin";
import dashboardAuthRouter from "./dashboardAuth";
import dashboardAdminRouter from "./dashboardAdmin";
import dashboardBuyerRouter from "./dashboardBuyer";
import dashboardPanelsRouter from "./dashboardPanels";
import ffaScriptsRouter from "./ffaScripts";

const router: IRouter = Router();

router.use(healthRouter);
router.use(adminRouter);
router.use(panelsRouter);
router.use(keysRouter);
router.use(executionsRouter);
router.use(usersRouter);
router.use(logsRouter);
router.use(loaderRouter);
router.use(freeRouter);
router.use(authRouter);
router.use(buyerRouter);
router.use(dashboardAuthRouter);
router.use(dashboardAdminRouter);
router.use(dashboardBuyerRouter);
router.use(dashboardPanelsRouter);
router.use(ffaScriptsRouter);

export default router;
