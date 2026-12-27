import {z} from 'zod'
import {descriptor, pluginName, serviceName} from './descriptor.mjs'

export const TYPERT = {
  package: pluginName, face: 'host', schemas: [],
  invocations: descriptor(z).descriptors,
  model: {
    services: [{tags: [], key: serviceName, exportName: 'WorkbenchHost',
      members: [{kind: 'method', name: 'run', signature: 'run(body)'}], types: []}],
    events: [], objects: [],
  },
}
