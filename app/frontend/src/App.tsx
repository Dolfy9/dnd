import { useEffect } from "react";
import { Link, Navigate, Route, Routes, useLocation, useSearchParams } from "react-router-dom";
import { useMe } from "./api";
import { useApp, canEditInView, isAdmin } from "./store";
import { Toaster, ConfirmHost } from "./components/ui";
import AppShell from "./layout/AppShell";
import MusicPlayer from "./components/MusicPlayer";
import Heraldika from "./pages/Heraldika";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import PageView from "./pages/PageView";
import Catalog from "./pages/Catalog";
import Omnibox from "./components/Omnibox";
import { AdminUsers, AdminAudit, AdminSystem } from "./pages/Admin";
import Mapa from "./pages/Mapa";
import Boj from "./pages/Boj";
import Boje from "./pages/Boje";
import MapyIndex, { BattleMapViewer } from "./features/mapeditor/components/MapyIndex";
import EditorPage from "./features/mapeditor/components/EditorPage";
import BasicMapPage from "./features/mapeditor/components/BasicMapPage";
import { EditorErrorBoundary } from "./features/mapeditor/components/EditorErrorBoundary";
import Kampane from "./pages/Kampane";
import KampanDetail from "./pages/KampanDetail";
import { ZnalostiPage } from "./pages/Placeholders";
import Hudba from "./pages/Hudba";
import Graf from "./pages/Graf";
import Navrhy from "./pages/Navrhy";
import Editor, { EditorRedirect } from "./pages/Editor";
import Category from "./pages/Category";
import PostavaNova from "./pages/PostavaNova";
import Obsah from "./pages/Obsah";
import Prirucka, { PriruckaRedirect } from "./pages/Prirucka";
import ObrazovkaPage from "./features/obrazovka/ObrazovkaPage";
import ObrazovkaOvladani from "./features/obrazovka/OvladaniPage";
import { runFlush, useBuildStatus, useBuildWatcher } from "./buildVersion";

function BuildBanner() {
  useBuildWatcher();
  const st = useBuildStatus();
  if (st !== "different") return null;
  return (
    <div className="build-banner" role="status">
      Je k dispozici nová verze Montelienu
      <button onClick={() => { void runFlush().then(() => location.reload()); }}>Obnovit</button>
    </div>
  );
}

function BojGuard() {
  const [sp] = useSearchParams();
  return sp.get("boj") ? <Boj /> : <Navigate to="/boje" replace />;
}

function RestrictedPage() {
  return <main className="p-8"><h1 className="text-2xl mb-2">Tato stránka je jen pro správu</h1>
    <p className="mb-3">V hráčském zobrazení nebo bez příslušných oprávnění ji nelze otevřít.</p>
    <Link className="btn" to="/">Zpět na úvod</Link></main>;
}

export default function App() {
  const me = useMe();
  const user = useApp((s) => s.user);
  const editor = useApp(canEditInView);
  const setUser = useApp((s) => s.setUser);
  const setOmnibox = useApp((s) => s.setOmnibox);
  const loc = useLocation();

  useEffect(() => {
    if (me.data !== undefined) setUser(me.data);
  }, [me.data, setUser]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" &&
          !document.querySelector("[data-editor-shortcuts]")) {
        e.preventDefault();
        setOmnibox(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOmnibox]);

  if (me.isLoading) {
    return (
      <div className="h-full grid place-items-center">
        <div className="text-[var(--ink-3)] font-ui text-sm">Načítám Montelien…</div>
      </div>
    );
  }

  if (!user && loc.pathname !== "/login") {
    return <Login />;
  }

  // Obrazovka hráčů: promítaná obrazovka bez shellu, omniboxu, hudby i toastů.
  if (loc.pathname === "/obrazovka" || loc.pathname.startsWith("/obrazovka/")) {
    return (
      <Routes>
        <Route path="/obrazovka" element={<ObrazovkaPage />} />
        <Route path="/obrazovka/:sid" element={<ObrazovkaPage />} />
      </Routes>
    );
  }

  const admin = editor && isAdmin(user);

  return (
    <>
      <Omnibox />
      <MusicPlayer />
      <Toaster />
      <ConfirmHost />
      <BuildBanner />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/boj/mapa/:id" element={editor ? <EditorErrorBoundary key={loc.pathname}><EditorPage /></EditorErrorBoundary> : <BattleMapViewer />} />
        <Route path="/boj/mapa/:id/zakladni" element={<BasicMapPage key={loc.pathname} />} />
        <Route element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="/p/*" element={<PageView />} />
          <Route path="/upravit/*" element={editor ? <Editor /> : <RestrictedPage />} />
          <Route path="/editor" element={editor ? <EditorRedirect /> : <RestrictedPage />} />
          <Route path="/katalog/:kind" element={<Catalog />} />
          <Route path="/prirucka-hrace/*" element={<PriruckaRedirect />} />
          <Route path="/pravidla" element={<ZnalostiPage />} />
          <Route path="/prirucka" element={<Prirucka />} />
          <Route path="/prirucka/:kap/:sek" element={<Prirucka />} />
          <Route path="/znalosti" element={<ZnalostiPage />} />
          <Route path="/k/:sec" element={<Category />} />
          <Route path="/postava/nova" element={editor ? <PostavaNova /> : <RestrictedPage />} />
          <Route path="/obsah" element={editor ? <Obsah /> : <RestrictedPage />} />
          <Route path="/mapa" element={<Mapa />} />
          <Route path="/boj" element={<BojGuard />} />
          <Route path="/boje" element={<Boje />} />
          <Route path="/boj/mapy" element={<MapyIndex />} />
          <Route path="/kampane" element={<Kampane />} />
          <Route path="/kampane/*" element={<KampanDetail />} />
          <Route path="/hudba" element={<Hudba />} />
          <Route path="/obrazovka-ovladani" element={editor ? <ObrazovkaOvladani /> : <RestrictedPage />} />
          <Route path="/heraldika" element={<Heraldika />} />
          <Route path="/graf" element={<Graf />} />
          <Route path="/sprava/navrhy" element={editor ? <Navrhy /> : <RestrictedPage />} />
          <Route path="/sprava/uzivatele" element={admin ? <AdminUsers /> : <RestrictedPage />} />
          <Route path="/sprava/audit" element={admin ? <AdminAudit /> : <RestrictedPage />} />
          <Route path="/sprava/system" element={admin ? <AdminSystem /> : <RestrictedPage />} />
          <Route path="*" element={<PageView />} />
        </Route>
      </Routes>
    </>
  );
}
