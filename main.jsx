import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

// Dashboards (two are at project root, one is in /src)
import CanvasVenueStarter from "./src/CanvasVenueStarter.jsx"
import VenueAggregationDashBoard from "./src/VenueAnalyticsApp.jsx";
import NoroffHolidazeDashboard from "./src/NoroffHolidazeDashboard.tsx";

// Map odd hashes like "#index" → home
function normalizeHash(hash) {
  const raw = (hash || "#/").replace(/^#/, "").replace(/^\//, "").toLowerCase();
  if (raw === "" || raw === "home" || raw === "index") return "home";
  if (raw === "starter" || raw === "canvas") return "starter";
  if (raw === "aggregate" || raw === "aggregation") return "aggregate";
  if (raw === "noroff" || raw === "holidaze") return "noroff";
  return "home";
}

// Tiny hash router (no deps)
function useHashRoute() {
  const get = () =>
    typeof location !== "undefined" ? normalizeHash(location.hash) : "home";
  const [route, setRoute] = useState(get);

  useEffect(() => {
    const onHashChange = () => setRoute(get());
    window.addEventListener("hashchange", onHashChange);

    // Normalize legacy #index on first load
    if (typeof location !== "undefined" && location.hash.toLowerCase() === "#index") {
      location.replace("#/");
      setRoute("home");
    }

    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  return route;
}

function HomeLink({ href, label, desc }) {
  return (
    <a href={href} className="block rounded-2xl border bg-white p-5 shadow-sm hover:shadow">
      <div className="text-lg font-semibold">{label}</div>
      <div className="text-sm text-gray-600 mt-1">{desc}</div>
      <div className="mt-3 text-sm underline">{href}</div>
    </a>
  );
}

function BackBar() {
  return (
    <div className="sticky top-0 z-10 bg-white/90 backdrop-blur border-b">
      <div className="max-w-6xl mx-auto px-4 h-12 flex items-center">
        <a href="#/" className="text-sm hover:underline">← Home</a>
      </div>
    </div>
  );
}

function App() {
  const route = useHashRoute();

  if (route === "starter")
    return (
      <div className="min-h-screen bg-gray-50">
        <BackBar />
        <main className="max-w-6xl mx-auto p-6">
          <CanvasVenueStarter />
        </main>
      </div>
    );

  if (route === "aggregate")
    return (
      <div className="min-h-screen bg-gray-50">
        <BackBar />
        <main className="max-w-6xl mx-auto p-6">
          <VenueAggregationDashBoard />
        </main>
      </div>
    );

  if (route === "noroff")
    return (
      <div className="min-h-screen bg-gray-50">
        <BackBar />
        <main className="max-w-6xl mx-auto p-6">
          <NoroffHolidazeDashboard />
        </main>
      </div>
    );

  // Landing
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-10 bg-white/90 backdrop-blur border-b">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center">
          <h1 className="text-xl font-bold">Venue Dashboards</h1>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <HomeLink
            href="#/starter"
            label="Canvas Venue Starter"
            desc="Minimal starter for venue UX exploration."
          />
          <HomeLink
            href="#/aggregate"
            label="Venue Aggregation Dashboard"
            desc="Aggregate venues, inspect data quality and trends."
          />
          <HomeLink
            href="#/noroff"
            label="Noroff Holidaze Dashboard"
            desc="Holidaze-specific dashboard and workflows."
          />
        </div>

        <p className="mt-8 text-sm text-gray-500">
          Tip: You can also use hashes like <code>#canvas</code>, <code>#aggregation</code>, or{" "}
          <code>#holidaze</code>. Legacy <code>#index</code> redirects to <code>#/</code>.
        </p>
      </main>
    </div>
  );
}

// --- Mount the app ---
const container = document.getElementById("root");
if (container) {
  createRoot(container).render(<App />);
} else {
  // Helpful console message if the root isn't present
  console.error('Root element with id="root" not found in the document.');
}

export default App;
