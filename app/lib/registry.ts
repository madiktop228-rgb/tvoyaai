import { characterById, characters, type Character } from "../characters";
import { hooks, stories, type Story } from "../stories";
import { mediaUrl } from "./api";

export type CustomCharacter = Character & { custom: true; hook: string };

/** Characters created by the user (loaded from the server) live next to the bundled roster. */
const custom: Record<string, CustomCharacter> = {};
const customStories: Record<string, Story[]> = {};

export const isCustomId = (id: unknown): id is string => typeof id === "string" && id.startsWith("u_");
export const getCharacter = (id: string): Character | undefined => characterById[id] ?? custom[id];
export const getStories = (id: string): Story[] => stories[id] ?? customStories[id] ?? [];
export const getHook = (id: string): string => hooks[id] ?? custom[id]?.hook ?? "";
export const rosterIds = () => characters.map((item) => item.id);

export type CustomEntry = Character & { custom?: boolean; hook?: string; stories?: Story[] };

export function registerCustom(entry: CustomEntry): CustomCharacter {
  const { stories: list, ...rest } = entry;
  const character = { ...rest, image: mediaUrl(rest.image), custom: true as const, hook: rest.hook ?? "" } satisfies CustomCharacter;
  custom[character.id] = character;
  if (list) customStories[character.id] = list;
  return character;
}
