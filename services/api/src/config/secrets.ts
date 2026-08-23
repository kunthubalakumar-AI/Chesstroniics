/**
 * Thin secrets accessor. In AWS, this calls SecretsManagerClient.send(GetSecretValueCommand) with a
 * short in-memory TTL cache at Lambda cold start; locally/tests it reads process.env so the same
 * calling code (integrations/plaid, integrations/stripe) never branches on environment.
 *
 * Swap the body of `getSecret` for the AWS SDK v3 call when deploying — no other file changes.
 */
const cache = new Map<string, string>();

export async function getSecret(name: string): Promise<string> {
  if (cache.has(name)) return cache.get(name)!;

  if (process.env.AWS_SECRETS_ENABLED === "true") {
    // Production path (uncomment when @aws-sdk/client-secrets-manager is installed):
    //
    // const { SecretsManagerClient, GetSecretValueCommand } = await import("@aws-sdk/client-secrets-manager");
    // const client = new SecretsManagerClient({});
    // const res = await client.send(new GetSecretValueCommand({ SecretId: name }));
    // const value = res.SecretString ?? "";
    // cache.set(name, value);
    // return value;
    throw new Error(`AWS Secrets Manager integration not wired in this environment for secret: ${name}`);
  }

  const envValue = process.env[name] ?? "";
  cache.set(name, envValue);
  return envValue;
}
