// Data-plane identity for the exact 2.5 candidate. The browser API URL is part of
// the locked Frontend, so changing a schema never changes that URL.
export const task25 = Object.freeze({
  frontendSha: '57fd98d54f3962551cfa94e00d4089b8187a9ce5',
  backendSha: 'b6832573a74429cf3db7e40a269744cebf2e05dd',
  project: 'ibclzdkxiozbzmniiygv',
  gatewayRun: 'rc20261110', // frozen frontend gateway alias only
  runtimeRun: 'task25dec10',
  schema: 'freight_qa_task25dec10',
  role: 'freight_qa_task25dec10_runner',
  bucket: 'freight-documents-qa-task25dec10',
  api: 'freight-api-qa-task25dec10',
  broker: 'freight-qa-credential-broker-task25dec10',
  region: 'eu-central-1',
  browserSite: 'https://task25.qa.invalid/freight-quotes-web/test/',
});

export const matchesTask25Pair = value =>
  value?.frontendSha === task25.frontendSha && value?.backendSha === task25.backendSha;

export function assertTask25Health(health, deploymentId) {
  if (health?.ok !== true || health.projectRef !== task25.project ||
      health.environment !== 'staging' || health.qaRun !== task25.runtimeRun ||
      health.qaGatewayRun !== task25.gatewayRun ||
      health.backendSha !== task25.backendSha || health.qaDataSchema !== task25.schema ||
      health.qaStorageBucket !== task25.bucket || health.legacyQaSchemaReady !== true ||
      typeof deploymentId !== 'string' ||
      !new RegExp('^' + task25.project + '_[a-f0-9-]{36}_[1-9][0-9]*$').test(deploymentId) ||
      health.deploymentId !== deploymentId) {
    throw Error('TASK25_QA_RUNTIME_IDENTITY_MISMATCH');
  }
}

export function task25FunctionUrl(slug) {
  const url = new URL('/functions/v1/' + slug, 'https://' + task25.project + '.supabase.co');
  url.searchParams.set('forceFunctionRegion', task25.region);
  return url;
}

export function task25DeploymentFromReceipt(receipt) {
  const pair = receipt?.activeRuntimePair;
  if (!matchesTask25Pair(receipt) || !matchesTask25Pair(pair) ||
      receipt.function !== task25.api || receipt.stagingUrl !== task25.browserSite ||
      receipt.frontendTransport !== 'RUNNER_FROZEN_GIT' ||
      receipt.qaDataSchema !== task25.schema || receipt.qaStorageBucket !== task25.bucket ||
      pair.apiProject !== task25.project || pair.apiFunction !== receipt.function ||
      pair.environment !== 'staging' || pair.productionAuthorized !== false ||
      typeof pair.apiDeploymentId !== 'string' ||
      !new RegExp('^' + task25.project + '_[a-f0-9-]{36}_[1-9][0-9]*$').test(pair.apiDeploymentId)) {
    throw Error('TASK25_QA_RECEIPT_MISMATCH');
  }
  return pair.apiDeploymentId;
}
