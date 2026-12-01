/** Pure helpers for the chat screen: inner thoughts, splitting a reply into parts, typing timings. */

export type Block = { kind: "say" | "thought"; text: string };

/** Text with ((inner thoughts)) → ordered blocks. Raw (( )) never survive, even when the model leaves one unclosed. */
export function parseThoughts(text: string): Block[] {
  const blocks: Block[] = [];
  const push = (kind: Block["kind"], raw: string) => {
    const value = kind === "say" ? raw.replace(/\(\(|\)\)/g, "").trim() : raw.trim();
    if (value) blocks.push({ kind, text: value });
  };
  const pattern = /\(\(([\s\S]*?)\)\)/g;
  let last = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    push("say", text.slice(last, match.index));
    push("thought", match[1].replace(/\s*\n\s*/g, " "));
    last = match.index + match[0].length;
  }
  push("say", text.slice(last));
  return blocks;
}

/** What the user would copy/quote: spoken text only, no thoughts. */
export const spokenText = (text: string) => parseThoughts(text).filter((block) => block.kind === "say").map((block) => block.text).join("\n");

export const MAX_PARTS = 6;

/** Chat-mode stories: by non-empty lines; roleplay: by paragraphs. More than MAX_PARTS → the tail is merged into the last part. */
export function splitParts(content: string, mode: "chat" | "roleplay" | undefined): string[] {
  // A thought may span lines: keep it in one piece before splitting.
  const flat = content.replace(/\(\([\s\S]*?\)\)/g, (match) => match.replace(/\s*\n\s*/g, " "));
  const parts = (mode === "chat" ? flat.split("\n") : flat.split(/\n\s*\n/)).map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return [content.trim() || content];
  if (parts.length <= MAX_PARTS) return parts;
  return [...parts.slice(0, MAX_PARTS - 1), parts.slice(MAX_PARTS - 1).join(mode === "chat" ? "\n" : "\n\n")];
}

/** Length of the typing bubble before a part, in ms: clamp(1.2 + chars * 0.035, 1.5, 5) seconds. */
export const typingMs = (part: string) => Math.round(Math.min(5, Math.max(1.5, 1.2 + spokenLength(part) * 0.035)) * 1000);
const spokenLength = (part: string) => parseThoughts(part).reduce((sum, block) => sum + block.text.length, 0);

/** Pause between sending and the typing bubble appearing: she "reads" first (0.5–1.2 s). */
export const readMs = () => 500 + Math.random() * 700;

export const excerpt = (text: string, max = 200) => text.replace(/\s+/g, " ").trim().slice(0, max);

export const REACTIONS = ["❤️", "🔥", "😂", "😮", "😢", "👍"] as const;
