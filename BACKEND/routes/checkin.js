// Validates a confirmed booking's QR token and prevents repeat check-in.

const express = require("express");
const db = require("../src/database");
const router = express.Router();

router.post("/", (req, res) => {
  const token = String(req.body.token || "").trim();
  if (!token) return res.status(400).json({ error: "QR token is required." });

  const booking = db.prepare(`
    SELECT b.reference,b.attendee_name,b.status,b.checked_in,e.title AS event_title
    FROM bookings b
    JOIN events e ON e.id=b.event_id
    WHERE b.qr_token=?
  `).get(token);

  if (!booking) {
    return res.status(404).json({ valid: false, error: "Ticket not recognised." });
  }
  if (booking.status !== "CONFIRMED") {
    return res.status(400).json({ valid: false, error: "This booking is not active." });
  }
  if (booking.checked_in) {
    return res.status(409).json({ valid: false, error: "This ticket has already been checked in." });
  }

  db.prepare("UPDATE bookings SET checked_in=1 WHERE reference=?")
    .run(booking.reference);

  res.json({
    valid: true,
    checkedIn: true,
    reference: booking.reference,
    attendee: booking.attendee_name,
    event: booking.event_title
  });
});

module.exports = router;
