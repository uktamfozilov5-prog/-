import { Router } from "express";
import { verifyHttpToken } from "../middleware/auth.js";
import { getWallet, spin } from "../gameEngine/walletStore.js";

const router = Router();
router.use(verifyHttpToken);

router.get("/", (req, res) => res.json(getWallet(req.user.id)));
router.post("/spin", (req, res) => res.json(spin(req.user.id)));

export default router;
