// Shared by the host Typert inventory and the browser remote client.
// Keep the transport opaque. The service owns the actual JSON command schema.
export const pluginName = 'dsh-translation-workbench'
export const serviceName = 'translationWorkbench'
export function descriptor(z) {
  const string = {mode: 'strict', typeSymbol: 'string', create: () => z.string(), jsonSchema: {type: 'string'}}
  const key = serviceName + '/run'
  const method = {
    id: pluginName + '#' + key, namespace: serviceName, method: 'run', service: serviceName,
    invocation: {kind: 'direct'},
    parameters: [{name: 'body', wire: 'body', source: 'json', codec: string, strictCodec: string}],
    result: string,
  }
  return {package: pluginName, descriptors: [method], methods: {[key]: method}}
}
