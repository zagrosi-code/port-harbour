// What the host sends about Docker. The views read the same types.
export interface DockerPortMap {
  host_ip: string;
  host_port: number | null;
  container_port: number;
  proto: string;
  /** How many ports in a row this entry stands for, when Docker lists a range. */
  count?: number;
}

export interface DockerContainer {
  /** All 64 digits. Docker takes anything shorter for a container's name first. */
  id: string;
  image: string;
  name: string;
  state: string;
  status: string;
  health?: "healthy" | "unhealthy" | "starting";
  /** The Compose project and the service in it. */
  project?: string;
  service?: string;
  ports: DockerPortMap[];
}

export interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  size_bytes: number;
  created: string;
}

export interface DockerSnapshot {
  available: boolean;
  /** Why Docker did not answer. */
  error?: string;
  containers: DockerContainer[];
  images: DockerImage[];
  scan_ms: number;
}

export interface DockerEvent {
  type: string;
  action: string;
  id: string;
  name?: string;
  image?: string;
  time: number;
}
