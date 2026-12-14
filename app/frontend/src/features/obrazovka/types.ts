/* Obrazovka hráčů – typy sdílené s backendem (/api/display). */
import type { BattleStateDoc } from "../boj/types";

export type DisplayMode = "prazdna" | "boj" | "iniciativa" | "mapa" | "obrazek" | "text" | "stranka";

export interface DisplayOptions {
  layout: "vpravo" | "dole";
  camera: "pj" | "tah" | "cela";
  names: boolean;
  kenburns: boolean;
  hp: boolean;
}

export interface DisplayContent {
  mode: DisplayMode;
  curtain: boolean;
  battle_id: string;
  map_id: string;
  page_path: string;
  image: string;
  title: string;
  text: string;
  scroll: number;
  options: DisplayOptions;
}

export const DEFAULT_OPTIONS: DisplayOptions = { layout: "vpravo", camera: "pj", names: true, kenburns: false, hp: false };
export const EMPTY_CONTENT: DisplayContent = {
  mode: "prazdna", curtain: false, battle_id: "", map_id: "", page_path: "", image: "",
  title: "", text: "", scroll: 0, options: DEFAULT_OPTIONS,
};

export interface DisplayResolved {
  battle_id?: string;
  map_id?: string;
  name?: string;
  title?: string;
  html?: string;
  src?: string;
}

export interface DisplayScreen {
  id: string;
  name: string;
  version: number;
  content: DisplayContent;
  resolved?: DisplayResolved;
  connected?: number;
  camera_age?: number | null;
  camera?: { cx: number; cy: number; w: number; h: number } | null;   // sekundy od poslední kamery PJ pro promítaný boj
}

export interface DisplayBattle {
  id: string;
  name: string;
  version: number;
  state: BattleStateDoc;
  camera?: { cx: number; cy: number; w: number; h: number } | null;
}
