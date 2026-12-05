// Connects the DSA webpage to the API, displays reservations and countdowns,
// polls waitlist status, and displays confirmed booking QR codes.

const API = "/api";
const grid = document.querySelector("#event-grid");
const eventStatus = document.querySelector("#event-status");
const searchInput = document.querySelector("#search-input");
const categoryFilter = document.querySelector("#category-filter");

let currentEvent = null;
let currentReservation = null;
let countdownTimer = null;
let waitlistPollTimer = null;

const EVENT_BACKGROUNDS = {
"dsa-engineering-conference": "/images/engineering 1.jpeg",
"tech-innovation-summit": "/images/technology.jpeg",
"digital-skills-workshop": "/images/digital-skill.jpeg",
"business-leadership-forum": "/images/business.jpg",
"ai-robotics-expo": "/images/ai and robotics.jpg",
"youth-enterprise-summit": "/images/enterpreneur.jpg",
"healthcare-innovation-day": "/images/healthcare.jpeg",
"creative-music-festival": "/images/music.jpg"
};

async function apiRequest(url, options = {}) {
  const response = await fetch(`${API}${url}`, {
    ...options,
    headers: {
"Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const textBody = await response.text();
  let data = {};
  try {
    data = textBody ? JSON.parse(textBody) : {};
  } catch {
    throw new Error(`Unexpected server response (HTTP ${response.status}).`);
  }

  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function money(amount) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0
  }).format(Number(amount) || 0);
}

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function getEventImage(event) {
  return EVENT_BACKGROUNDS[event.slug] || event.image_url || "";
}

async function loadEvents() {
  eventStatus.textContent = "Loading events...";
  grid.innerHTML = "";

  try {
    const params = new URLSearchParams();
    if (searchInput.value.trim()) params.set("search", searchInput.value.trim());
    if (categoryFilter.value) params.set("category", categoryFilter.value);

    const query = params.toString();
    const events = await apiRequest(`/events${query ? `?${query}` : ""}`);

    eventStatus.textContent = events.length
      ? `${events.length} event(s) available`
      : "No events match your search.";

    if (!events.length) {
      grid.innerHTML = `<div class="empty-state"><h3>No events found</h3><p>Try another search or category.</p></div>`;
      return;
    }

    grid.innerHTML = events.map((event) => `
<article class="event-card" style="--event-image:url('${safe(getEventImage(event))}')">
<div class="event-card-body">
<span class="tag">${safe(event.category)}</span>
<h3>${safe(event.title)}</h3>
<div class="event-meta">
            📅 ${safe(event.event_date)} • ${safe(event.event_time)}<br>
            📍 ${safe(event.city)} • ${safe(event.venue)}
</div>
<div class="card-bottom">
<span class="price">From ${money(event.starting_price)}</span>
<button class="view-details-button" type="button" data-event-id="${safe(event.id)}">View details</button>
</div>
</div>
</article>
    `).join("");
  } catch (error) {
    console.error("Event loading error:", error);
    eventStatus.textContent = error.message;
    grid.innerHTML = `<div class="error-state"><h3>Unable to load events</h3><p>${safe(error.message)}</p><button id="retry-events" type="button">Try again</button></div>`;
  }
}

async function showEvent(id) {
  try {
    const event = await apiRequest(`/events/${encodeURIComponent(id)}`);
    currentEvent = event;
    document.querySelector("#event-details").hidden = false;
    document.querySelector("#booking-section").hidden = true;

    const ticketMarkup = event.tickets.map((ticket) => `
<div class="ticket-row">
<div>
<strong>${safe(ticket.name)}</strong><br>
          ${money(ticket.price)} • ${ticket.available} available
</div>
<button type="button" data-ticket-id="${ticket.id}"
          ${ticket.available < 1 ? "disabled" : ""}>
          ${ticket.available > 0 ? "Select" : "Sold out"}
</button>
<button type="button" data-waitlist-ticket-id="${ticket.id}">Join waitlist</button>
</div>
    `).join("");

    document.querySelector("#event-detail-content").innerHTML = `
<div class="detail-panel">
<img src="${safe(getEventImage(event))}" alt="${safe(event.title)}">
<div>
<span class="tag">${safe(event.category)}</span>
<h2>${safe(event.title)}</h2>
<p class="muted">${safe(event.description)}</p>
<p class="event-meta">📅 ${safe(event.event_date)} at ${safe(event.event_time)}<br>
            📍 ${safe(event.venue)}, ${safe(event.city)}</p>
<h3>Choose your ticket</h3>
          ${ticketMarkup}
<div id="waitlist-area"></div>
</div>
</div>
    `;

    document.querySelector("#event-details").scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    alert(error.message);
  }
}

function showBooking(ticketId) {
  const ticket = currentEvent?.tickets.find((item) => item.id === Number(ticketId));
  if (!ticket) return;

  document.querySelector("#booking-event-id").value = currentEvent.id;
  document.querySelector("#ticket-type").innerHTML =
    `<option value="${ticket.id}" data-price="${ticket.price}">${safe(ticket.name)} — ${money(ticket.price)}</option>`;
  document.querySelector("#ticket-quantity").value = 1;
  document.querySelector("#ticket-quantity").max = Math.min(10, ticket.available);
  document.querySelector("#booking-total").textContent = `Total: ${money(ticket.price)}`;
  document.querySelector("#booking-message").innerHTML = "";
  document.querySelector("#booking-section").hidden = false;
  document.querySelector("#booking-section").scrollIntoView({ behavior: "smooth" });
}

function updateBookingTotal() {
  const option = document.querySelector("#ticket-type").selectedOptions[0];
  const price = Number(option?.dataset.price || 0);
  const quantity = Number(document.querySelector("#ticket-quantity").value || 1);
  document.querySelector("#booking-total").textContent = `Total: ${money(price * quantity)}`;
}

function startCountdown(expiresAt, target) {
  clearInterval(countdownTimer);

  function update() {
    const remaining = new Date(expiresAt).getTime() - Date.now();
    if (remaining <= 0) {
      target.textContent = "Reservation time has expired. The server will release the ticket.";
      target.classList.add("error");
      clearInterval(countdownTimer);
      return;
    }

    const hours = Math.floor(remaining / 3600000);
    const minutes = Math.floor((remaining % 3600000) / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    target.textContent = `Time remaining: ${hours}h ${minutes}m ${seconds}s`;
  }

  update();
  countdownTimer = setInterval(update, 1000);
}

function showConfirmedBooking(booking, container) {
  clearInterval(countdownTimer);
  container.innerHTML = `
<div class="result-card">
<h3 class="success">Booking confirmed</h3>
<p>${safe(booking.message || "Your demo booking is confirmed.")}</p>
<strong>${safe(booking.event_title)}</strong><br>
      Reference: ${safe(booking.reference)}<br>
      Attendee: ${safe(booking.attendee_name)}<br>
      Ticket: ${safe(booking.ticket_name)} × ${safe(booking.quantity)}<br>
      Total: ${money(booking.total_amount)}<br>
<img src="${safe(booking.qrCode)}" alt="Booking QR code">
<p class="small-note">This is a demo QR code for this learning project.</p>
</div>
  `;
  document.querySelector("#lookup-reference").value = booking.reference;
  loadEvents();
}

async function completeDemoPayment(reservationId, container) {
  const button = container.querySelector("#complete-demo-payment");
  if (button) button.disabled = true;

  try {
    const booking = await apiRequest(`/bookings/reservations/${reservationId}/pay`, {
      method: "POST",
      body: JSON.stringify({})
    });
    showConfirmedBooking(booking, container);
  } catch (error) {
    container.insertAdjacentHTML("beforeend", `<p class="error">${safe(error.message)}</p>`);
    if (button) button.disabled = false;
  }
}

document.querySelector("#booking-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = document.querySelector("#booking-message");
  message.textContent = "Creating your 24-hour reservation...";

  try {
    const reservation = await apiRequest("/bookings/reserve", {
      method: "POST",
      body: JSON.stringify({
        eventId: Number(document.querySelector("#booking-event-id").value),
        ticketTypeId: Number(document.querySelector("#ticket-type").value),
        quantity: Number(document.querySelector("#ticket-quantity").value),
        name: document.querySelector("#attendee-name").value.trim(),
        email: document.querySelector("#attendee-email").value.trim()
      })
    });

    currentReservation = reservation;
    message.innerHTML = `
<div class="result-card">
<h3 class="success">Ticket temporarily reserved</h3>
<p>${safe(reservation.message)}</p>
<p>Reservation reference: <strong>${safe(reservation.reference)}</strong></p>
<p>Total: <strong>${money(reservation.totalAmount)}</strong></p>
<p id="reservation-countdown" class="countdown"></p>
<button id="complete-demo-payment" class="primary-button" type="button">Complete demo payment</button>
</div>
    `;

    const countdown = message.querySelector("#reservation-countdown");
    startCountdown(reservation.expiresAt, countdown);

    message.querySelector("#complete-demo-payment").addEventListener("click", () => {
      completeDemoPayment(reservation.reservationId, message);
    });
  } catch (error) {
    message.innerHTML = `<p class="error">${safe(error.message)}</p>`;
    if (error.message.toLowerCase().includes("waitlist")) {
      message.insertAdjacentHTML("beforeend", `<p class="small-note">Use the Join waitlist button for this ticket type.</p>`);
    }
  }
});

async function joinWaitlist(ticketId) {
  const area = document.querySelector("#waitlist-area");
  const quantity = Number(prompt("How many tickets do you need? (1–10)", "1"));
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return;

  const name = prompt("Enter your full name:");
  if (!name || name.trim().length < 2) return;
  const email = prompt("Enter your email address:");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return;

  try {
    const result = await apiRequest("/waitlist", {
      method: "POST",
      body: JSON.stringify({
        eventId: currentEvent.id,
        ticketTypeId: Number(ticketId),
        quantity,
        name: name.trim(),
        email: email.trim()
      })
    });

    area.innerHTML = `
<div class="queue-card">
<h3>You joined the waitlist</h3>
<p>${safe(result.message)}</p>
<p>Queue position: <strong>${safe(result.queuePosition ?? "Being processed")}</strong></p>
<p id="waitlist-live-status">Checking your queue status...</p>
</div>
    `;
    pollWaitlist(result.waitlistId, area);
  } catch (error) {
    area.innerHTML = `<p class="error">${safe(error.message)}</p>`;
  }
}

function pollWaitlist(waitlistId, area) {
  clearInterval(waitlistPollTimer);

  async function checkStatus() {
    try {
      const item = await apiRequest(`/waitlist/${waitlistId}`);
      const output = area.querySelector("#waitlist-live-status");
      if (!output) return;

      if (item.status === "WAITING") {
        output.textContent = `You are in the queue. Current position: ${item.queuePosition}. Keep this page available to see updates.`;
      } else if (item.status === "OFFERED") {
        clearInterval(waitlistPollTimer);
        output.innerHTML = `
          Your turn has arrived. A ticket is reserved for 24 hours.<br>
          Reservation deadline: ${safe(item.expires_at)}<br>
<button id="pay-waitlist-offer" class="primary-button" type="button">Complete demo payment</button>
<p id="offer-countdown" class="countdown"></p>
        `;
        const countdown = area.querySelector("#offer-countdown");
        startCountdown(item.expires_at, countdown);
        area.querySelector("#pay-waitlist-offer").addEventListener("click", () => {
          completeDemoPayment(item.reservation_id, area);
        });
      } else if (item.status === "FULFILLED") {
        clearInterval(waitlistPollTimer);
        output.textContent = "Your waitlist offer has been paid and fulfilled.";
      } else if (item.status === "OFFER_EXPIRED") {
        clearInterval(waitlistPollTimer);
        output.textContent = "Your 24-hour offer expired. The ticket has been offered to the next eligible person.";
      } else {
        output.textContent = `Waitlist status: ${item.status}`;
      }
    } catch (error) {
      console.error("Waitlist status error:", error);
    }
  }

  checkStatus();
  waitlistPollTimer = setInterval(checkStatus, 5000);
}

grid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-event-id]");
  if (button) showEvent(button.dataset.eventId);
});

document.querySelector("#event-detail-content").addEventListener("click", (event) => {
  const selectButton = event.target.closest("[data-ticket-id]");
  const waitlistButton = event.target.closest("[data-waitlist-ticket-id]");

  if (selectButton) showBooking(selectButton.dataset.ticketId);
  if (waitlistButton) joinWaitlist(waitlistButton.dataset.waitlistTicketId);
});

document.querySelector("#back-to-events").addEventListener("click", () => {
  document.querySelector("#event-details").hidden = true;
  document.querySelector("#booking-section").hidden = true;
});

document.querySelector("#ticket-quantity").addEventListener("input", updateBookingTotal);
document.querySelector("#ticket-type").addEventListener("change", updateBookingTotal);

document.querySelector("#lookup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const output = document.querySelector("#lookup-result");
  output.textContent = "Searching...";
  try {
    const reference = document.querySelector("#lookup-reference").value.trim();
    const booking = await apiRequest(`/bookings/${encodeURIComponent(reference)}`);
    output.innerHTML = `
<div class="result-card">
<strong>${safe(booking.event_title)}</strong><br>
        Reference: ${safe(booking.reference)}<br>
        Attendee: ${safe(booking.attendee_name)}<br>
        Ticket: ${safe(booking.ticket_name)} × ${safe(booking.quantity)}<br>
        Status: ${safe(booking.status)}<br>
        Total: ${money(booking.total_amount)}
<img src="${safe(booking.qrCode)}" alt="Booking QR code">
</div>
    `;
  } catch (error) {
    output.textContent = error.message;
  }
});

document.querySelector("#checkin-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const output = document.querySelector("#checkin-result");
  output.textContent = "Validating ticket...";
  try {
    const result = await apiRequest("/check-in", {
      method: "POST",
      body: JSON.stringify({
        token: document.querySelector("#checkin-token").value.trim()
      })
    });
    output.textContent = `Valid ticket. Checked in: ${result.attendee} — ${result.event} (${result.reference}).`;
  } catch (error) {
    output.textContent = error.message;
  }
});

let searchTimer;
searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadEvents, 250);
});
categoryFilter.addEventListener("change", loadEvents);

document.addEventListener("click", (event) => {
  if (event.target.id === "retry-events") loadEvents();
});

loadEvents();
