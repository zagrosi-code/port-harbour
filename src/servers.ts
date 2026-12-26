// What the scanner's framework labels stand for. The scene draws by it, and the host judges by it.

export type ServerKind = "frontend" | "api" | "database";

const LABELS: [ServerKind, string[]][] = [
  ["frontend", [
    "Angular", "Astro", "Next.js", "Nuxt", "React", "React (Vite)", "React Router", "Remix", "Storybook", "SvelteKit",
    "Vite", "webpack-dev-server"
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

/** What a recognised program serves. */
export function serverKind(framework = ""): ServerKind | undefined {
  return KINDS.get(framework);
}

// A notebook computes with nobody connected, and the others serve more than one project.
const LASTING = new Set(["Jupyter", "nginx", "Ollama"]);

/** Whether somebody starts it to work on one project, and may forget it afterwards. */
export function isDevelopmentServer(framework = "") {
  const kind = serverKind(framework);
  return (kind === "frontend" || kind === "api") && !LASTING.has(framework);
}

/** Says which servers are left over, for whoever finds none. */
export function leftoverRule(started: string) {
  return "A development server counts as one if its project is not open in any window that Port Harbour knows of, it "
    + `started ${started}, no tunnel opens it, and Port Harbour has seen no client of its project. Where several processes `
    + "share a port, as with uvicorn --reload, it cannot tell.";
}
