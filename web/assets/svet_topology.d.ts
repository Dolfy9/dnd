import type { Border, Point } from "../../app/frontend/src/features/worldmap/audit";

export const junctionKeys: readonly ["junctionStart", "junctionEnd"];
export function junctions(borders: Border[]): Map<string, { line: number; vertex: number; point: Point }[]>;
export function validateLines(lines: Border[], base: (Border | undefined)[], borders: boolean, checkBetween?: boolean): string | undefined;
