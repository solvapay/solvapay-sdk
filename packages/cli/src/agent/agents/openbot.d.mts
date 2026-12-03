export const OPENBOT_IMAGE: string
export const DEFAULT_PORT: number
export const DEFAULT_VOLUME: string
/** An address on this machine as the container reaches it (host.docker.internal); any other as it is. */
export function fromContainer(address: string): string
/** CopilotKit Intelligence from the environment or the `.env` in `cwd`; throws naming the fix when missing. */
export function intelligenceSettings(
  env: Record<string, string | undefined>,
  cwd: string,
): Promise<{ mode: 'local' | 'managed'; values: Record<string, string>; key: string }>
/** Where the database keys for a Docker volume are kept. */
export function secretsPath(env: Record<string, string | undefined>, volume: string): string
