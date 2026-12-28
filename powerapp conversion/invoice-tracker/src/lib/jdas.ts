// The JDAs, by one stable id used everywhere (never matched by name: reviews/REVIEW.md SWE-09).
// The CJI3 file groups say which JDAs share an export file.
export const JDAS = [
  { id: "jda1", name: "JDA 1", cji3Group: "jda12" },
  { id: "jda2", name: "JDA 2", cji3Group: "jda12" },
  { id: "jda3", name: "JDA 3", cji3Group: "jda3" },
] as const;

export type JdaId = (typeof JDAS)[number]["id"];
export const isJdaId = (id: string): id is JdaId => JDAS.some((j) => j.id === id);
