import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import "./index.css";
import { RoleProvider } from "./context/RoleContext";
import { Layout } from "./components/Layout";
import Home from "./pages/Home";
import RisksIndex from "./pages/Risks";
import Queue from "./pages/Queue";
import { NotFound } from "./pages/Placeholders";
import GroupPage from "./pages/Group";
import DemoRegistry from "./pages/DemoRegistry";
import RoleCabinet from "./pages/RoleCabinet";
import { CommissionHome } from "./pages/CommissionHome";
import LotPage from "./pages/Lot";

// Tarmoq (react-force-graph) is heavy: load it only when the inspector opens /tarmoq.
const TarmoqPage = lazy(() => import("./pages/Tarmoq"));
// Agent jurnali (NeoTech agent feed): no nav tab — reached from the Bosh sahifa card and the Navbat header.
const AgentJurnal = lazy(() => import("./pages/AgentJurnal"));
const FuqaroPage = lazy(() => import("./pages/Fuqaro"));
const OchiqMalumotPage = lazy(() => import("./pages/OchiqMalumot"));
const lazyFallback = <div className="skeleton mx-auto mt-2 h-[480px] max-w-[1480px] !rounded-[22px]" aria-busy="true" />;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RoleProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            {/* "/" = role cabinet: agency / Raqobat qo'mitasi (inspector) / xarid komissiyasi, each only its own mandate */}
            <Route index element={<RoleCabinet />} />
            {/* former home pages, kept reachable: inspector reestr usuli (Risks); commission overview */}
            <Route path="reestr" element={<RisksIndex />} />
            <Route path="komissiya-umumiy" element={<CommissionHome />} />
            <Route path="umumiy" element={<Home />} />
            <Route path="navbat" element={<Queue />} />
            <Route path="fuqaro" element={<Suspense fallback={lazyFallback}><FuqaroPage /></Suspense>} />
            <Route path="ochiq-malumot" element={<Suspense fallback={lazyFallback}><OchiqMalumotPage /></Suspense>} />
            <Route path="lot/:lotId" element={<LotPage />} />
            {/* Guruhlar now live inside Tarmoq ("Halqalar"); Tahlil facts moved to Bosh sahifa */}
            <Route path="guruhlar" element={<Navigate to="/tarmoq?view=halqalar" replace />} />
            <Route path="tarmoq" element={<Suspense fallback={lazyFallback}><TarmoqPage /></Suspense>} />
            <Route path="tahlil" element={<Navigate to="/umumiy#faktlar" replace />} />
            <Route path="agent" element={<Suspense fallback={lazyFallback}><AgentJurnal /></Suspense>} />
            <Route path="demo/registry" element={<DemoRegistry />} />
            <Route path="guruh/:groupId" element={<GroupPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </RoleProvider>
  </StrictMode>,
);
