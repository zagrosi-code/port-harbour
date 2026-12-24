import type { Conn } from "../types";

export type VesselKind = "plain" | "frontend" | "api" | "database" | "container" | "forward";

// The labels that the scanner gives. A program without one keeps the plain boat.
const LABELS: [VesselKind, string[]][] = [
  ["frontend", [
    "Angular", "Astro", "Next.js", "Nuxt", "React", "React (Vite)", "Remix", "Storybook", "SvelteKit", "Vite",
    "webpack-dev-server"
  ]],
  ["api", [
    "ASP.NET", "Bun", "Deno", "Django", "Express", "FastAPI", "Fastify", "Flask", "Go", "Gunicorn", "Jupyter",
    "Laravel", "NestJS", "nginx", "Ollama", "PHP", "Phoenix", "Puma", "Rails", "Rust", "Spring Boot", "Streamlit",
    "Uvicorn"
  ]],
  ["database", [
    "Elasticsearch", "Kafka", "MariaDB", "Memcached", "MinIO", "MongoDB", "MySQL", "PostgreSQL", "RabbitMQ", "Redis"
  ]]
];
const KINDS = new Map(LABELS.flatMap(([kind, labels]) => labels.map((label) => [label, kind] as const)));

/** What a listener is, which decides its vessel. Its port number has no say in it. */
export function vesselKind({ container_engine, forward, framework }: Conn): VesselKind {
  if (container_engine) return "container";
  if (forward) return "forward";
  return KINDS.get(framework ?? "") ?? "plain";
}
