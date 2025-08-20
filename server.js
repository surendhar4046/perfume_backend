// server.js
import express from "express";
import bodyParser from "body-parser";
import cors from "cors";
import crypto from "crypto";

const app = express();
app.use(cors());
app.use(bodyParser.json());

// Optionally set these in Render environment variables:
// RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET
const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "rzp_test_R78AogO0lbbG91";
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "cLZaZdz98rW1l9rAy5U0GG25";

// In-memory orders store (for testing). Replace with DB for production.
const orders = {};

/* Root - useful to confirm service is running */
app.get("/", (req, res) => {
  res.send("Perfume backend is running");
});

/* Create order
   Body: { amount: <number in rupees>, upi: "<upi-id>" }
   Response: { orderId: "<id>", upi: "<upi-id>" }
   Note: we intentionally do NOT generate a base64 QR here to avoid extra deps.
         Frontend will generate QR via qrserver if order.qr is not provided.
*/
app.post("/order", (req, res) => {
  try {
    const { amount, upi } = req.body;
    if (!amount) return res.status(400).json({ error: "amount (in rupees) is required" });

    // create a stable unique id
    const orderId = (crypto.randomUUID && crypto.randomUUID()) || crypto.randomBytes(16).toString("hex");
    const upiId = upi || "6383174046@ibl";

    // store the order
    orders[orderId] = {
      amount,
      upi: upiId,
      status: "pending",
      createdAt: Date.now()
    };

    // Return orderId + upi (frontend can build a QR from this)
    return res.json({ orderId, upi: upiId });
  } catch (err) {
    console.error("POST /order error:", err);
    return res.status(500).json({ error: "failed to create order" });
  }
});

/* Order status: GET /order-status?orderId=...
   Response: { status: "pending" | "paid" | "not_found" }
*/
app.get("/order-status", (req, res) => {
  const { orderId } = req.query;
  if (!orderId) return res.status(400).json({ error: "orderId query required" });

  const o = orders[orderId];
  if (!o) return res.status(404).json({ status: "not_found" });

  return res.json({ status: o.status });
});

/* Mark paid (TEST ONLY)
   POST /mark-paid
   Body: { orderId: "<id>" }
   Use this to simulate a payment gateway webhook while testing.
*/
app.post("/mark-paid", (req, res) => {
  const { orderId } = req.body;
  if (!orderId) return res.status(400).json({ error: "orderId required" });
  if (!orders[orderId]) return res.status(404).json({ error: "order not found" });

  orders[orderId].status = "paid";
  return res.json({ ok: true, orderId });
});

/* Razorpay verify (if you use Razorpay Checkout)
   Expects body fields from Razorpay handler: razorpay_order_id, razorpay_payment_id, razorpay_signature
   Verifies signature using your RAZORPAY_KEY_SECRET. If valid, marks any matching internal order as paid.
   (To map Razorpay order <-> internal order you'd need to store the mapping when creating the Razorpay order)
*/
app.post("/verify", (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: "missing razorpay fields" });
    }

    const expected = crypto
      .createHmac("sha256", RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (expected === razorpay_signature) {
      // OPTIONAL: find internal order that maps to razorpay_order_id and mark paid
      const internalOrderId = Object.keys(orders).find(k => orders[k].razorpayOrderId === razorpay_order_id);
      if (internalOrderId) orders[internalOrderId].status = "paid";
      return res.json({ success: true });
    } else {
      return res.status(400).json({ success: false, error: "signature_mismatch" });
    }
  } catch (err) {
    console.error("POST /verify error:", err);
    return res.status(500).json({ error: "verification error" });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
