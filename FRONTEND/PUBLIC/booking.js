const API = "/api";
const params = new URLSearchParams(window.location.search);
const eventId = Number(params.get("eventId"));
const ticketTypeId = Number(params.get("ticketTypeId"));
const summary = document.querySelector("#booking-event-summary");
const form = document.querySelector("#booking-form");
const quantityInput = document.querySelector("#ticket-quantity");
const totalOutput = document.querySelector("#booking-total");
const message = document.querySelector("#booking-message");
const reserveButton = document.querySelector("#reserve-button");
let selectedEvent = null;
let selectedTicket = null;

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}
function money(amount) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(Number(amount) || 0);
}
async function apiRequest(url, options = {}) {
  const response = await fetch(`${API}${url}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error(`Unexpected server response (HTTP ${response.status}).`); }
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function updateTotal() {
  if (!selectedTicket) return;
  const quantity = Number(quantityInput.value || 1);
  totalOutput.textContent = `Total: ${money(selectedTicket.price * quantity)}`;
}
async function loadBookingDetails() {
  if (!Number.isInteger(eventId) || eventId < 1 || !Number.isInteger(ticketTypeId) || ticketTypeId < 1) {
    summary.textContent = "The event or ticket selection is invalid. Return to events and select a ticket.";
    form.hidden = true;
    return;
  }
  try {
    selectedEvent = await apiRequest(`/events/${encodeURIComponent(eventId)}`);
    selectedTicket = selectedEvent.tickets.find((ticket) => Number(ticket.id) === ticketTypeId);
    if (!selectedTicket || selectedTicket.available < 1) throw new Error("This ticket is currently unavailable. Return to events to choose another ticket.");
    quantityInput.max = String(Math.min(10, selectedTicket.available));
    summary.innerHTML = `
<h2>${safe(selectedEvent.title)}</h2>
<p>${safe(selectedEvent.category)}</p>
<p>${safe(selectedEvent.event_date)} • ${safe(selectedEvent.event_time)}</p>
<p>${safe(selectedEvent.venue)}, ${safe(selectedEvent.city)}</p>
<p>Event ID: ${safe(selectedEvent.id)}</p>
<p>Ticket type: <strong>${safe(selectedTicket.name)}</strong></p>
<p>Price per ticket: <strong>${money(selectedTicket.price)}</strong></p>
<p>Available: ${safe(selectedTicket.available)}</p>
    `;
    updateTotal();
  } catch (error) {
    summary.innerHTML = `<p class="error">${safe(error.message)}</p>`;
    form.hidden = true;
  }
}
quantityInput.addEventListener("input", updateTotal);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!selectedEvent || !selectedTicket) return;
  const quantity = Number(quantityInput.value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > Math.min(10, selectedTicket.available)) {
    message.textContent = "Enter a valid quantity within the available ticket limit.";
    return;
  }
  reserveButton.disabled = true;
  message.textContent = "Creating your 24-hour reservation...";
  try {
    const reservation = await apiRequest("/bookings/reserve", {
      method: "POST",
      body: JSON.stringify({
        eventId, ticketTypeId, quantity,
        name: document.querySelector("#attendee-name").value.trim(),
        email: document.querySelector("#attendee-email").value.trim()
      })
    });
    sessionStorage.setItem("dsaCurrentReservation", JSON.stringify(reservation));
    window.location.href = "/payment.html";
  } catch (error) {
    message.textContent = error.message;
    reserveButton.disabled = false;
  }
});
loadBookingDetails();
