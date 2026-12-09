const express = require("express");

function createAccountRouter({ requireActiveUser, verifyIdToken, updateSubscription, deleteAccount, logger = console }) {
  const router = express.Router();
  // Academic demo only: no payment credentials or admin role changes.
  router.patch("/me/subscription/demo", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const auth = await requireActiveUser(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    const { tier, simulated } = req.body || {};
    if (simulated !== true || !["BASIC", "STANDARD", "PRO"].includes(tier)) {
      return res.status(400).json({ error: "Select a valid simulated plan." });
    }
    try {
      const storedTier = await updateSubscription(auth.user.id, tier);
      return res.json({ accessTier: storedTier });
    } catch (error) {
      logger.error("Subscription update failed:", error.code || error.name);
      return res.status(error.status || 500).json({ error: error.status ? error.message : "Unable to update your plan." });
    }
  });

  router.delete("/me/account", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) return res.status(401).json({ error: "Not authenticated" });
    let identity;
    try {
      identity = await verifyIdToken(header.slice(7));
      if (typeof identity.sub !== "string" || !identity.sub) throw new Error("Missing subject");
    } catch {
      return res.status(401).json({ error: "Not authenticated" });
    }
    if (req.body?.confirm !== "DELETE") return res.status(400).json({ error: "Confirm account deletion first." });
    try {
      await deleteAccount(identity.sub);
      return res.json({ success: true });
    } catch (error) {
      logger.error("Account deletion failed:", error.code || error.name);
      return res.status(error.status || 500).json({ error: error.status ? error.message : "Unable to delete account. Please retry." });
    }
  });
  return router;
}
module.exports = { createAccountRouter };
