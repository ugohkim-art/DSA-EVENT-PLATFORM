const crypto = require("node:crypto");
const db = require("./database");
const HOLD_HOURS = 24;
function makeReference(prefix = "DSA") {
  return `${prefix}-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}
function isoAfterHours(hours) {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}
function getAvailable(ticketTypeId) {
  const ticket = db.prepare(`
    SELECT capacity, sold FROM ticket_types WHERE id = ?
  `).get(ticketTypeId);
  if (!ticket) return 0;
  const held = db.prepare(`
    SELECT COALESCE(SUM(quantity), 0) AS quantity
    FROM ticket_reservations
    WHERE ticket_type_id = ?
      AND status = 'PENDING'
      AND expires_at > ?
  `).get(ticketTypeId, new Date().toISOString()).quantity;
  return Math.max(0, ticket.capacity - ticket.sold - held);
}
function offerNextWaitlistCustomer(ticketTypeId) {
  // FIFO: the oldest WAITING record is considered first.
  // A later customer is not skipped if the first customer needs more tickets.
  const ticket = db.prepare(`
    SELECT t.*, e.title AS event_title
    FROM ticket_types t
    JOIN events e ON e.id = t.event_id
    WHERE t.id = ?
  `).get(ticketTypeId);
  if (!ticket) return null;
  const next = db.prepare(`
    SELECT * FROM waitlist
    WHERE ticket_type_id = ? AND status = 'WAITING'
    ORDER BY id ASC
    LIMIT 1
  `).get(ticketTypeId);
  if (!next) return null;
  if (getAvailable(ticketTypeId) < next.quantity) return null;
  const expiresAt = isoAfterHours(HOLD_HOURS);
  const reference = makeReference("DSA-HOLD");
  const total = ticket.price * next.quantity;
  const inserted = db.prepare(`
    INSERT INTO ticket_reservations
      (reference,event_id,ticket_type_id,attendee_name,attendee_email,
       quantity,total_amount,status,payment_status,expires_at,waitlist_id)
    VALUES (?,?,?,?,?,?,?,'PENDING','PENDING',?,?)
  `).run(
    reference, ticket.event_id, ticket.id, next.attendee_name, next.attendee_email,
    next.quantity, total, expiresAt, next.id
  );
  db.prepare(`
    UPDATE waitlist
    SET status = 'OFFERED', reservation_id = ?, offered_at = ?, updated_at = ?
    WHERE id = ?
  `).run(inserted.lastInsertRowid, new Date().toISOString(), new Date().toISOString(), next.id);
  return {
    waitlistId: next.id,
    reservationId: inserted.lastInsertRowid,
    reference,
    expiresAt
  };
}
function processExpiredReservations() {
  const now = new Date().toISOString();
  const run = db.transaction(() => {
    const expired = db.prepare(`
      SELECT id, ticket_type_id, waitlist_id
      FROM ticket_reservations
      WHERE status = 'PENDING' AND expires_at <= ?
    `).all(now);
    for (const item of expired) {
      db.prepare(`
        UPDATE ticket_reservations
        SET status = 'EXPIRED'
        WHERE id = ? AND status = 'PENDING'
      `).run(item.id);
      if (item.waitlist_id) {
        db.prepare(`
          UPDATE waitlist
          SET status = 'OFFER_EXPIRED', updated_at = ?
          WHERE id = ? AND status = 'OFFERED'
        `).run(now, item.waitlist_id);
      }
    }
    const ticketTypes = db.prepare(`
      SELECT DISTINCT ticket_type_id FROM waitlist
      WHERE status = 'WAITING'
      ORDER BY ticket_type_id
    `).all();
    for (const row of ticketTypes) {
      // Promote as many FIFO customers as the currently free inventory allows.
      while (offerNextWaitlistCustomer(row.ticket_type_id)) {
        // Keep offering until the remaining stock cannot satisfy the next queue entry.
      }
    }
    // Also release stock from expired direct reservations, even if no waitlist exists.
    const ticketTypesWithStock = db.prepare(`
      SELECT id FROM ticket_types
    `).all();
    for (const row of ticketTypesWithStock) {
      while (offerNextWaitlistCustomer(row.id)) {
        // Continue FIFO allocation while there is sufficient stock.
      }
    }
    return expired.length;
  });
  return run();
}
function createReservation(data) {
  const run = db.transaction(() => {
    const ticket = db.prepare(`
      SELECT t.*, e.title AS event_title, e.event_date, e.event_time
      FROM ticket_types t
      JOIN events e ON e.id = t.event_id
      WHERE t.id = ? AND e.id = ?
    `).get(data.ticketTypeId, data.eventId);
    if (!ticket) throw new Error("The selected ticket type was not found.");
    // A waiting customer must receive the next available offer first.
    const waiting = db.prepare(`
      SELECT id FROM waitlist
      WHERE ticket_type_id = ? AND status IN ('WAITING','OFFERED')
      ORDER BY id ASC LIMIT 1
    `).get(ticket.id);
    if (waiting) {
      throw new Error("This ticket type is temporarily unavailable. Please try again later.");
    }
    if (getAvailable(ticket.id) < data.quantity) {
      throw new Error("There are not enough tickets available for this selection. Please reduce the quantity or try another ticket type.");
    }
    const expiresAt = isoAfterHours(HOLD_HOURS);
    const reference = makeReference("DSA-HOLD");
    const total = ticket.price * data.quantity;
    const result = db.prepare(`
      INSERT INTO ticket_reservations
        (reference,event_id,ticket_type_id,attendee_name,attendee_email,
         quantity,total_amount,status,payment_status,expires_at)
      VALUES (?,?,?,?,?,?,?,'PENDING','PENDING',?)
    `).run(
      reference, data.eventId, ticket.id, data.name, data.email,
      data.quantity, total, expiresAt
    );
    return {
      reservationId: result.lastInsertRowid,
      reference,
      eventTitle: ticket.event_title,
      ticketName: ticket.name,
      quantity: data.quantity,
      totalAmount: total,
      expiresAt,
      status: "PENDING",
      paymentStatus: "PENDING"
    };
  });
  return run();
}
module.exports = {
  HOLD_HOURS,
  getAvailable,
  createReservation,
  processExpiredReservations,
  makeReference
};
