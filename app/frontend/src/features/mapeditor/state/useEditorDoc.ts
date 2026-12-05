/* Stav dokumentu editoru: načtení, undo/redo (100), autosave draftu, uložení přes API. */
import { useCallback, useEffect, useRef, useState } from "react";
import { get, put } from "../../../api";
import { toast } from "../../../components/ui";
import { migrateMap, type MapV2 } from "../../boj/model/mapV2";
import { fetchAssetManifest, type AssetEntry } from "../assets/manifest";

const DRAFT = (id: string) => `me-draft:${id}`;

export function useEditorDoc(id: string | undefined) {
  const [map, setMap] = useState<MapV2 | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveActive = useRef(false);
  const [saveError, setSaveError] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "missing" | "error" | "ready">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [restoring, setRestoring] = useState<MapV2 | null>(null);
  const undoRef = useRef<MapV2[]>([]);
  const redoRef = useRef<MapV2[]>([]);
  const mapRef = useRef<MapV2 | null>(null);
  const savedBackground = useRef<string | null>(null);
  const assetsRef = useRef<Record<string, AssetEntry>>({});
  mapRef.current = map;

  const writeDraft = useCallback((snapshot: MapV2) => {
    const backgroundDirty = (snapshot.obrazek ?? null) !== savedBackground.current;
    try { localStorage.setItem(DRAFT(id!), JSON.stringify({ ts: Date.now(), map: snapshot, backgroundDirty })); } catch { /* */ }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    setLoadState("loading");
    let cancelled = false;
    Promise.all([get<any>("/api/map/data"), fetchAssetManifest()]).then(([d, assets]) => {
      if (cancelled) return;
      assetsRef.current = assets;
      const m = (d.bojove_mapy || []).find((r: any) => r.id === id)?.data;
      if (!m) { setLoadState("missing"); return; }
      const mm = migrateMap(m, assets);
      savedBackground.current = mm.obrazek ?? null;
      setMap(mm);
      setLoadState("ready");
      let draft: string | null = null;
      try { draft = localStorage.getItem(DRAFT(id)); } catch { /* */ }
      if (draft) {
        try {
          const dd = JSON.parse(draft);
          const dm = dd?.map || dd;
          if (dm?.id === id) {
            const draftMap = migrateMap(dm, assets);
            const legacy = dd.backgroundDirty === undefined;
            const backgroundDirty = legacy
              ? (draftMap.obrazek ?? null) !== (mm.obrazek ?? null)
              : dd.backgroundDirty === true;
            if (legacy) {
              try { localStorage.setItem(DRAFT(id), JSON.stringify({ ts: dd.ts, map: dm, backgroundDirty })); } catch { /* */ }
            }
            if (!backgroundDirty) {
              if (mm.obrazek == null) delete draftMap.obrazek;
              else draftMap.obrazek = mm.obrazek;
            }
            if (JSON.stringify(draftMap) !== JSON.stringify(mm)) setRestoring({ ...(dd.ts ? { ts: dd.ts } : {}), ...draftMap });
          }
        } catch { /* */ }
      }
    }).catch(() => { if (!cancelled) setLoadState("error"); });
    return () => { cancelled = true; };
  }, [id, loadAttempt]);

  /** Mutace s undo snapshotem + autosave draftu. */
  const push = useCallback((fn: (m: MapV2) => void) => {
    setMap((prev) => {
      if (!prev) return prev;
      const n = JSON.parse(JSON.stringify(prev));
      fn(n);
      undoRef.current.push(prev);
      if (undoRef.current.length > 100) undoRef.current.shift();
      redoRef.current = [];
      setDirty(true);
      writeDraft(n);
      return n;
    });
  }, [writeDraft]);

  const acceptUploadedBackground = useCallback((path: string) => {
    savedBackground.current = path;
    push(m => { m.obrazek = path; });
  }, [push]);

  const undo = useCallback(() => {
    const h = undoRef.current.pop(); if (!h || !mapRef.current) return;
    redoRef.current.push(mapRef.current); setMap(h); setDirty(true);
    writeDraft(h);
  }, [writeDraft]);
  const redo = useCallback(() => {
    const h = redoRef.current.pop(); if (!h || !mapRef.current) return;
    undoRef.current.push(mapRef.current); setMap(h); setDirty(true);
    writeDraft(h);
  }, [writeDraft]);

  const save = useCallback(async () => {
    const snapshot = mapRef.current;
    if (!snapshot || !id || saveActive.current) return false;
    saveActive.current = true;
    setSaving(true);
    setSaveError(false);
    try {
      const { obrazek, ...rest } = snapshot;
      const background = obrazek ?? null;
      const backgroundDirty = background !== savedBackground.current;
      await put(`/api/map/bojove/${id}`, {
        ...rest, posunMrizky: snapshot.posunMrizky ?? [0, 0],
        ...(backgroundDirty ? { obrazek: background } : {}),
      });
      if (backgroundDirty) savedBackground.current = background;
      if (mapRef.current !== snapshot) {
        if (mapRef.current) writeDraft(mapRef.current);
        return false;
      }
      try { localStorage.removeItem(DRAFT(id)); } catch { /* */ }
      setDirty(false); toast("Mapa uložena", "ok");
      return true;
    } catch {
      setSaveError(true);
      return false;
    } finally {
      saveActive.current = false;
      setSaving(false);
    }
  }, [id, writeDraft]);

  const restoreDraft = useCallback((yes: boolean) => {
    if (yes && restoring) { setMap(migrateMap(restoring, assetsRef.current)); setDirty(true); }
    else localStorage.removeItem(DRAFT(id!));
    setRestoring(null);
  }, [restoring, id]);

  /** Přímá mutace bez undo (např. live drag); zavolej push při dropu. */
  const live = useCallback((fn: (m: MapV2) => void) => {
    setMap((prev) => {
      if (!prev) return prev;
      const n = { ...prev };
      fn(n);
      setDirty(true);
      return n;
    });
  }, []);

  useEffect(() => {
    const f = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [dirty]);

  return { map, setMap, mapRef, push, live, undo, redo, save, acceptUploadedBackground, dirty, saving, saveError, loadState,
           retryLoad: () => setLoadAttempt(i => i + 1), restoring, restoreDraft,
           canUndo: () => undoRef.current.length > 0, canRedo: () => redoRef.current.length > 0, undoRef, redoRef };
}
