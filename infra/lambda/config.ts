import { GetParametersCommand, SSMClient } from "@aws-sdk/client-ssm";

/**
 * Lambda settings live in SSM Parameter Store under one prefix (for example
 * /carbup/DATABASE_URL), as SecureStrings for secrets. CloudFormation cannot
 * put SecureStrings into a function's environment, so each function reads the
 * names it needs at cold start and copies them into process.env, where the
 * shared lib/ code already looks for them.
 */

const CACHE_MS = 5 * 60 * 1000;
// GetParameters takes at most 10 names per call.
const MAX_NAMES_PER_CALL = 10;

type Loaded = { at: number; values: Record<string, string> };

let cache: Loaded | undefined;
let client: SSMClient | undefined;

export type ParameterReader = (names: string[]) => Promise<Record<string, string>>;

/** Reads `${prefix}/${name}` for each name, decrypted. Missing names are left out. */
export const readParameters: ParameterReader = async (names) => {
  const prefix = process.env.PARAMETER_PREFIX ?? "/carbup";
  client ??= new SSMClient({});
  const values: Record<string, string> = {};

  for (let start = 0; start < names.length; start += MAX_NAMES_PER_CALL) {
    const chunk = names.slice(start, start + MAX_NAMES_PER_CALL);
    const result = await client.send(
      new GetParametersCommand({
        Names: chunk.map((name) => `${prefix}/${name}`),
        WithDecryption: true
      })
    );

    for (const parameter of result.Parameters ?? []) {
      const name = parameter.Name?.slice(prefix.length + 1);
      if (name && parameter.Value !== undefined) {
        values[name] = parameter.Value;
      }
    }
  }

  return values;
};

/**
 * Loads the function's parameters (the comma-separated PARAMETER_NAMES) into
 * process.env, at most once every five minutes per warm container, so a value
 * changed in Parameter Store (like the subscription ID) is picked up without
 * a deploy.
 */
export async function loadParameters(read: ParameterReader = readParameters, now = Date.now()) {
  if (!cache || now - cache.at > CACHE_MS) {
    const names = (process.env.PARAMETER_NAMES ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
    cache = { at: now, values: await read(names) };
  }

  Object.assign(process.env, cache.values);
  return cache.values;
}

/** For tests: forget what was loaded. */
export function resetParameterCache() {
  cache = undefined;
}
