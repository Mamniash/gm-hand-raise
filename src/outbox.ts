import type { Command } from "./types";
import { readCommand } from "./queue";

export function readOutbox(key: string): Command[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(data) ? data.map(readCommand).filter((command): command is Command => command !== undefined) : [];
  } catch { return []; }
}

export function writeOutbox(key: string, commands: Command[]) {
  localStorage.setItem(key, JSON.stringify(commands));
}
