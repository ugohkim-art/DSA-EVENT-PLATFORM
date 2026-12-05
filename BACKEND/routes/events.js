// Event list and event detail endpoints. Availability includes active 24-hour holds.

const express = require("express");
const db = require("../src/database");
const ticketing = require("../src/ticketing");

const router = express.Router();

router.get("/", (req, res) => {
  ticketing.processExpiredReservations();

  const search = String(req.query.search || "").trim();
  const category = String(req.query.category || "").trim();

  const rows = db.prepare(`
    SELECT e.*,
      (SELECT MIN(price) FROM ticket_types t WHERE t.event_id=e.id) AS starting_price,
      (
        SELECT COALESCE(SUM(t.capacity - t.sold - COALESCE((
          SELECT SUM(r.quantity)
          FROM ticket_reservations r
          WHERE r.ticket_type_id=t.id
            AND r.status='PENDING'
            AND r.expires_at > ?
        ),0)),0)
        FROM ticket_types t WHERE t.event_id=e.id
      ) AS tickets_left
    FROM events e
    WHERE (? = '' OR e.title LIKE '%' || ? || '%' OR e.city LIKE '%' || ? || '%' OR e.description LIKE '%' || ? || '%')
      AND (? = '' OR e.category = ?)
    ORDER BY e.featured DESC, e.event_date ASC
  `).all(new Date().toISOString(), search, search, search, search, category, category);

  res.json(rows);
});

router.get("/:id", (req, res) => {
  ticketing.processExpiredReservations();

  const event = db.prepare(`
    SELECT * FROM events WHERE id=? OR slug=?
  `).get(req.params.id, req.params.id);

  if (!event) return res.status(404).json({ error: "Event not found." });

  const tickets = db.prepare(`
    SELECT id, name, price, capacity, sold
    FROM ticket_types WHERE event_id=? ORDER BY price
  `).all(event.id).map((ticket) => ({
    ...ticket,
    available: ticketing.getAvailable(ticket.id)
  }));

  res.json({ ...event, tickets });
});

module.exports = router;
