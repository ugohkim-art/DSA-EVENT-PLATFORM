// Adds customers to a FIFO waitlist and reports their current queue/offer status.

const express = require("express");
const db = require("../src/database");
const ticketing = require("../src/ticketing");

const router = express.Router();

router.post("/", (req, res) => {
  const eventId = Number(req.body.eventId);
  const ticketTypeId = Number(req.body.ticketTypeId);
  const quantity = Number(req.body.quantity);
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim();

  if (
    !Number.isInteger(eventId) ||
    !Number.isInteger(ticketTypeId) ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 10 ||
    name.length < 2 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return res.status(400).json({ error: "Enter valid attendee details and ticket quantity." });
  }

  ticketing.processExpiredReservations();

  const ticket = db.prepare(`
    SELECT id, event_id FROM ticket_types WHERE id=? AND event_id=?
  `).get(ticketTypeId, eventId);

  if (!ticket) return res.status(404).json({ error: "Ticket type not found." });

  // Do not allow duplicate active queue entries for the same email and ticket type.
  const existing = db.prepare(`
    SELECT id, status FROM waitlist
    WHERE ticket_type_id=? AND lower(attendee_email)=lower(?)
      AND status IN ('WAITING','OFFERED')
    ORDER BY id ASC LIMIT 1
  `).get(ticketTypeId, email);

  if (existing) {
    return res.status(409).json({
      error: "This email already has an active waitlist entry.",
      waitlistId: existing.id,
      status: existing.status
    });
  }

  const inserted = db.prepare(`
    INSERT INTO waitlist
      (event_id,ticket_type_id,attendee_name,attendee_email,quantity,status)
    VALUES (?,?,?,?,?,'WAITING')
  `).run(eventId, ticketTypeId, name, email, quantity);

  // If stock has become available, the FIFO promotion process can offer it now.
  ticketing.processExpiredReservations();

  const position = db.prepare(`
    SELECT COUNT(*) AS position
    FROM waitlist
    WHERE ticket_type_id=? AND status='WAITING' AND id<=?
  `).get(ticketTypeId, inserted.lastInsertRowid).position;

  res.status(201).json({
    waitlistId: inserted.lastInsertRowid,
    status: "WAITING",
    queuePosition: position,
    message: "You have joined the waitlist. The next eligible customer will receive a 24-hour reservation offer."
  });
});

router.get("/:id", (req, res) => {
  ticketing.processExpiredReservations();

  const id = Number(req.params.id);
  const item = db.prepare(`
    SELECT w.id, w.status, w.quantity, w.created_at, w.offered_at,
           w.reservation_id, w.ticket_type_id,
           r.reference AS reservation_reference,
           r.expires_at
    FROM waitlist w
    LEFT JOIN ticket_reservations r ON r.id=w.reservation_id
    WHERE w.id=?
  `).get(id);

  if (!item) return res.status(404).json({ error: "Waitlist entry not found." });

  let queuePosition = null;
  if (item.status === "WAITING") {
    queuePosition = db.prepare(`
      SELECT COUNT(*) AS position FROM waitlist
      WHERE ticket_type_id=? AND status='WAITING' AND id<=?
    `).get(item.ticket_type_id, id).position;
  }

  res.json({ ...item, queuePosition });
});

module.exports = router;
