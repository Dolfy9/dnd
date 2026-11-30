import { Binoculars, BookOpen, Castle, CircleHelp, Compass, Crown, Eye, Flag, Flame, Ghost, Heart, Package, PawPrint, Shield, Skull, Sparkles, Store, Swords, User, Users, WandSparkles, Zap } from "lucide-react";

const kinds = {
  postavy: User, obchody: Store, druhy: Users, species: Users, frakce: Flag, mesta: Castle, zeme: Crown,
  class: Swords, subclass: Shield, background: Compass, feat: Sparkles, spell: WandSparkles,
  monster: PawPrint, item: Package, glossary: BookOpen,
};
const types = {
  abjuration: Shield, conjuration: Sparkles, divination: Eye, enchantment: Heart, evocation: Flame,
  illusion: Ghost, necromancy: Skull, transmutation: Zap,
  beast: PawPrint, undead: Skull, humanoid: User, fiend: Flame, celestial: Sparkles,
  aberration: Eye, construct: Shield, monstrosity: Binoculars, dragon: Flame,
  weapon: Swords, armor: Shield, "spellcasting focus": WandSparkles,
};

export function catalogIcon(kind: string, type?: unknown) {
  const name = String(type ?? "").toLowerCase();
  const Icon = (Object.prototype.hasOwnProperty.call(types, name) && types[name as keyof typeof types])
    || (Object.prototype.hasOwnProperty.call(kinds, kind) && kinds[kind as keyof typeof kinds]) || CircleHelp;
  return <Icon />;
}
