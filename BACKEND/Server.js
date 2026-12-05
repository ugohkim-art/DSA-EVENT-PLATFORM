// Starts the DSA API, serves the frontend and runs the server-side expiry worker.

const express = require("express");
const path = require("node:path");
const db = require("./src/database");
const ticketing = require("./src/ticketing");

const eventsRouter = require("./routes/events");
const bookingsRouter = require("./routes/bookings");
const waitlistRouter = require("./routes/waitlist");
const checkinRouter = require("./routes/checkin");

const app = express();
const PORT = process.env.PORT || 3000;
const publicDirectory = path.join(__dirname, "..", "FRONTEND", "PUBLIC");

app.use(express.json({ limit: "100kb" }));
app.use(express.static(publicDirectory));

app.get("/", (_req, res) => {
  res.sendFile(path.join(publicDirectory, "DSA.html"));
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", app: "DSA Events API" });
});

app.use("/api/events", eventsRouter);
app.use("/api/bookings", bookingsRouter);
app.use("/api/waitlist", waitlistRouter);
app.use("/api/check-in", checkinRouter);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API route not found." });
});

app.use((error, _req, res, _next) => {
  console.error("Server error:", error);
  res.status(500).json({ error: "Something went wrong on the server." });
});

// Run immediately, then repeatedly. Expiry is controlled by database timestamps,
// not by the visitor's browser countdown.
ticketing.processExpiredReservations();
const expiryWorker = setInterval(() => {
  try {
    ticketing.processExpiredReservations();
  } catch (error) {
    console.error("Reservation expiry worker error:", error);
  }
}, 15000);

const server = app.listen(PORT, () => {
  console.log(`DSA Events is running at http://localhost:${PORT}`);
  console.log("Demo payments only — no real money is processed.");
});

function shutDown() {
  clearInterval(expiryWorker);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutDown);
process.on("SIGTERM", shutDown);
