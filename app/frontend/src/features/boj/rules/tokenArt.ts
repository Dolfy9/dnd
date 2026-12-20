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
  [/^(giant )?boar$/, "Boar"], [/^(giant )?elk$/, "Elk"], [/^(cat|lynx)$/, "Cat"], [/^mastiff$/, "Mastiff"],
  [/^(poisonous snake|giant poisonous snake|viper)$/, "Viper"], [/^giant frog$/, "Frog"], [/^(giant )?bat$/, "Bat"],
  [/^(giant )?shark$/, "Shark"], [/^(giant )?octopus$/, "Octopus"], [/^(giant )?hawk$/, "Hawk"],
  [/^troll$/, "Troll"], [/^vampire( spawn| familiar| umbral lord)?$/, "Vampire"], [/^werewolf$/, "Werewolf"],
  [/^lich$/, "Lich"], [/^gelatinous cube$/, "Gelatinous_Cube"], [/^owlbear$/, "Owlbear"], [/^displacer beast$/, "Displacer_Beast"],
  [/^gnoll( warrior| fang of yeenoghu)?$/, "Gnoll"], [/^bugbear( warrior| stalker)?$/, "Bugbear"], [/^wraith$/, "Wraith"],
  [/^minotaur( of baphomet)?$/, "Minotaur"], [/^harpy$/, "Harpy"], [/^medusa$/, "Medusa"], [/^basilisk$/, "Basilisk"],
  [/^wyvern$/, "Wyvern"], [/^(green|sea|night) hag$/, "Green_Hag"], [/^imp$/, "Imp"], [/^mimic$/, "Mimic"],
  [/^gargoyle$/, "Gargoyle"], [/^ettin$/, "Ettin"],
];

/** Cesta k žetonu pro tvora podle anglického jména ze SRD, jinak undefined. */
export function tokenArtFor(name: string): string | undefined {
  const n = name.trim().toLowerCase();
  const hit = RULES.find(([re]) => re.test(n));
  return hit && `${TOKEN_DIR}Zeton_${hit[1]}.webp`;
}
