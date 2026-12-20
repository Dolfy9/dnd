/* Ilustrované žetony (hlava v kruhu) z 11_Mapy/bojove/zetony: ořez na minci a automatické přiřazení tvorům z bestiáře. */
export const TOKEN_DIR = "11_Mapy/bojove/zetony/";
export const TOKEN_FOCUS = { x: 0.5, y: 0.5, zoom: 1 };
export const isTokenArt = (path?: string) => !!path && path.includes("/zetony/Zeton_");

const RULES: [RegExp, string][] = [
  [/^(dire )?wolf$/, "Wolf"], [/^(brown|black|polar) bear$/, "Brown_Bear"], [/^(giant )?eagle$/, "Giant_Eagle"],
  [/^raven$/, "Raven"], [/^(riding|draft|war) ?horse$/, "Horse"], [/^(giant )?rat$/, "Giant_Rat"], [/^panther$/, "Panther"],
  [/^(giant )?crocodile$/, "Crocodile"], [/^giant spider$/, "Giant_Spider"], [/^(giant )?owl$/, "Owl"],
  [/^goblin( warrior| minion| boss)?$/, "Goblin"], [/^skeleton$/, "Skeleton"], [/^zombie$/, "Zombie"], [/^ghoul$/, "Ghoul"],
  [/^hobgoblin( warrior| captain)?$/, "Hobgoblin"], [/^ogre$/, "Ogre"], [/^mind flayer$/, "Mind_Flayer"],
  [/^beholder$/, "Beholder"], [/^kobold( warrior| inventor| scale sorcerer)?$/, "Kobold"], [/^young red dragon$/, "Red_Dragon"],
];

/** Cesta k žetonu pro tvora podle anglického jména ze SRD, jinak undefined. */
export function tokenArtFor(name: string): string | undefined {
  const n = name.trim().toLowerCase();
  const hit = RULES.find(([re]) => re.test(n));
  return hit && `${TOKEN_DIR}Zeton_${hit[1]}.webp`;
}
