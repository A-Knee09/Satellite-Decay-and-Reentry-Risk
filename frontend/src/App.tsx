import { lazy, Suspense } from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { LoadingState } from "./components/States";
import Overview from "./pages/Overview";

const Satellites = lazy(() => import("./pages/Satellites"));
const Decays = lazy(() => import("./pages/Decays"));
const Analytics = lazy(() => import("./pages/Analytics"));

const navigation = [
  { to: "/", label: "Field guide", end: true },
  { to: "/satellites", label: "Catalog", end: false },
  { to: "/decays", label: "Reentries", end: false },
  { to: "/analytics", label: "Analysis", end: false },
];
const starColors = ["#ffffff", "#69aaff", "#ff5968", "#ffc16e"];

export default function App() {
  const location = useLocation();
  const isHome = location.pathname === "/";
  if (!isHome && location.pathname !== "/satellites" && location.pathname !== "/decays" && location.pathname !== "/analytics") {
    return <JsonPage pageName="Not found" />;
  }

  return (
    <div className="app-shell tv-shell">
      <div className="starfield" aria-hidden="true">
        {Array.from({ length: 72 }, (_, index) => {
          const left = (index * 47 + 13) % 100;
          const top = (index * 61 + 7) % 100;
          return <i className="star-point" key={index} style={{ left: `${left}%`, top: `${top}%`, color: starColors[index % starColors.length], animationDelay: `-${(index * 0.37) % 5}s`, animationDuration: `${2.2 + (index % 6) * 0.7}s`, fontSize: index % 9 === 0 ? "14px" : "9px" }}>{index % 11 === 0 ? "✦" : "·"}</i>;
        })}
      </div>
      <header className="site-header">
        <Link className="brand" to="/" aria-label="Specula Orbis home">
          <span><strong>SPECULA ORBIS</strong><small>EARTH ORBIT OBSERVATORY</small></span>
        </Link>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="main-area">
        <div key={location.pathname} className={`page-content route-fade-in${isHome ? " home-content" : ""}`}>
          <Suspense fallback={<LoadingState message="Loading page…" />}>
            <Routes>
              <Route path="/" element={<Overview />} />
              <Route path="/satellites" element={<Satellites />} />
              <Route path="/decays" element={<Decays />} />
              <Route path="/analytics" element={<Analytics />} />
            </Routes>
          </Suspense>
        </div>
      </main>
    </div>
  );
}

function JsonPage({ pageName }: { pageName: string }) {
  return <pre className="json-page">{JSON.stringify({ page: pageName })}</pre>;
}
