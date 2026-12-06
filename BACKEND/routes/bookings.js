// BOOKINGS.JS
// Complete reservation, simulated payment, customer ticket lookup and cancellation routes.
// IMPORTANT: payment_status is PAID_DEMO until a real provider and verified webhook are integrated.
const express = require("express");
const crypto = require("node:crypto");
const QRCode = require("qrcode");
const db = require("../src/database");
const ticketing = require("../src/ticketing");
const router = express.Router();

const PAYMENT_METHODS = new Set([
  "Card", "Bank Transfer", "USSD", "USDT", "Naira", "Scan to Pay"
]);

function validateCustomer(body) {
  const eventId = Number(body.eventId);
  const ticketTypeId = Number(body.ticketTypeId);
  const quantity = Number(body.quantity);
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();

  if (
    !Number.isInteger(eventId) || eventId < 1 ||
    !Number.isInteger(ticketTypeId) || ticketTypeId < 1 ||
    !Number.isInteger(quantity) || quantity < 1 || quantity > 10 ||
    name.length < 2 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new Error("Enter a valid name, email address, ticket and quantity (1–10).");
  }
  return { eventId, ticketTypeId, quantity, name, email };
}

// PAGE 2: create a 24-hour ticket reservation.
router.post("/reserve", (req, res) => {
  try {
    ticketing.processExpiredReservations();
    const customer = validateCustomer(req.body);
    const reservation = ticketing.createReservation(customer);
    return res.status(201).json({
      ...reservation,
      message: "Your selected tickets are reserved for 24 hours. Complete the payment step before the reservation expires."
    });
  } catch (error) {
    return res.status(409).json({ error: error.message });
  }
});

// PAGE 3: record a simulated payment choice and issue the customer's ticket.
// No card details are collected and no real funds are moved by this route.
router.post("/reservations/:id/pay", async (req, res) => {
  const reservationId = Number(req.params.id);
  if (!Number.isInteger(reservationId) || reservationId < 1) {
    return res.status(400).json({ error: "Invalid reservation ID." });
  }

  const paymentMethod = String(req.body.paymentMethod || "").trim();
  if (!PAYMENT_METHODS.has(paymentMethod)) {
    return res.status(400).json({ error: "Select a valid payment method." });
  }

  try {
    ticketing.processExpiredReservations();
    const booking = db.transaction(() => {
      const reservation = db.prepare(`
        SELECT r.*, t.name AS ticket_name, e.title AS event_title,
               e.event_date, e.event_time
        FROM ticket_reservations r
        JOIN ticket_types t ON t.id = r.ticket_type_id
        JOIN events e ON e.id = r.event_id
        WHERE r.id = ?
      `).get(reservationId);

      if (!reservation) throw new Error("Reservation not found.");
      if (reservation.status !== "PENDING") throw new Error("This reservation is no longer active.");
      if (new Date(reservation.expires_at).getTime() <= Date.now()) {
        db.prepare("UPDATE ticket_reservations SET status='EXPIRED' WHERE id=?").run(reservationId);
        throw new Error("The 24-hour reservation has expired. Please make a new booking.");
      }

      const reference = ticketing.makeReference("DSA");
      const qrToken = crypto.randomBytes(24).toString("hex");
      const paymentReference = ticketing.makeReference("DSA-PAY");

      db.prepare("UPDATE ticket_types SET sold = sold + ? WHERE id = ?")
        .run(reservation.quantity, reservation.ticket_type_id);

      const inserted = db.prepare(`
        INSERT INTO bookings
          (reference,event_id,ticket_type_id,attendee_name,attendee_email,
           quantity,total_amount,status,payment_status,qr_token,
           payment_method,payment_reference)
        VALUES (?,?,?,?,?,?,?,'CONFIRMED','PAID_DEMO',?,?,?)
      `).run(
        reference, reservation.event_id, reservation.ticket_type_id,
        reservation.attendee_name, reservation.attendee_email,
        reservation.quantity, reservation.total_amount, qrToken,
        paymentMethod, paymentReference
      );

      db.prepare(`
        UPDATE ticket_reservations
        SET status='PAID', payment_status='PAID_DEMO'
        WHERE id=?
      `).run(reservationId);

      if (reservation.waitlist_id) {
        db.prepare(`
          UPDATE waitlist SET status='FULFILLED', updated_at=? WHERE id=?
        `).run(new Date().toISOString(), reservation.waitlist_id);
      }

      return {
        id: inserted.lastInsertRowid,
        reference,
        event_id: reservation.event_id,
        event_title: reservation.event_title,
        event_date: reservation.event_date,
        event_time: reservation.event_time,
        ticket_name: reservation.ticket_name,
        attendee_name: reservation.attendee_name,
        attendee_email: reservation.attendee_email,
        quantity: reservation.quantity,
        total_amount: reservation.total_amount,
        payment_method: paymentMethod,
        payment_reference: paymentReference,
        status: "CONFIRMED",
        payment_status: "PAID_DEMO",
        qrToken
      };
    })();

    booking.qrCode = await QRCode.toDataURL(booking.qrToken);
    delete booking.qrToken;
    return res.status(201).json({
      ...booking,
      message: "Your ticket has been generated. Payment status is simulated until a live payment provider is connected."
    });
  } catch (error) {
    return res.status(409).json({ error: error.message });
  }
});

// Reservation status endpoint used by the payment page if needed.
router.get("/reservations/:id", (req, res) => {
  ticketing.processExpiredReservations();
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid reservation ID." });
  const reservation = db.prepare(`
    SELECT id, reference, event_id, ticket_type_id, quantity, total_amount,
           status, payment_status, expires_at, created_at
    FROM ticket_reservations WHERE id=?
  `).get(id);
  if (!reservation) return res.status(404).json({ error: "Reservation not found." });
  return res.json(reservation);
});

// Customer ticket lookup: BOTH the ticket reference and the attendee's email are required.
router.get("/:reference", async (req, res) => {
  const reference = String(req.params.reference || "").trim();
  const email = String(req.query.email || "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "Enter the email address used for this booking." });
  }

  const booking = db.prepare(`
    SELECT b.*, e.title AS event_title, e.event_date, e.event_time,
           t.name AS ticket_name
    FROM bookings b
    JOIN events e ON e.id = b.event_id
    JOIN ticket_types t ON t.id = b.ticket_type_id
    WHERE b.reference = ? AND lower(b.attendee_email) = ?
  `).get(reference, email);

  if (!booking) return res.status(404).json({ error: "No booking matches that reference and email address." });
  const qrCode = await QRCode.toDataURL(booking.qr_token);
  delete booking.qr_token;
  return res.json({ ...booking, qrCode });
});

// Demo cancellation and inventory release. A real refund needs a payment-provider integration.
router.post("/:reference/cancel", (req, res) => {
  try {
    const result = db.transaction(() => {
      const booking = db.prepare("SELECT * FROM bookings WHERE reference=?").get(req.params.reference);
      if (!booking) throw new Error("Booking not found.");
      if (booking.status !== "CONFIRMED") throw new Error("This booking cannot be cancelled again.");

      db.prepare(`
        UPDATE bookings SET status='REFUNDED', payment_status='REFUNDED_DEMO' WHERE id=?
      `).run(booking.id);
      db.prepare(`
        UPDATE ticket_types SET sold = MAX(0, sold - ?) WHERE id=?
      `).run(booking.quantity, booking.ticket_type_id);

      return {
        reference: booking.reference,
        status: "REFUNDED",
        message: "Demo cancellation recorded; no real money was moved."
      };
    })();
    ticketing.processExpiredReservations();
    return res.json(result);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

module.exports = router;
