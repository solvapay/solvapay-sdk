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
/**
 * Signs in to the OpenBot on `port` with its install token and adds the merchant's agent as a
 * private Bot with `Bearer <agent key>` as its header, or changes the user's Bot of that name.
 */
export function addPaidBot(options: {
  port: number
  installToken: string
  bot: { merchantName: string; agentKey: string; url: string; title?: string }
  fetchImpl?: typeof fetch
}): Promise<{ changed: boolean; endpoint: string }>
/** Where the database keys for a Docker volume are kept. */
export function secretsPath(env: Record<string, string | undefined>, volume: string): string
