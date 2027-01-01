import {flowRequest} from './flow.ts'
import {toolRequest} from './tools.ts'
import {promptFile} from './agents.ts'
import {studioRequest} from './studio.ts'
import {paperRequest} from './paper.ts'
import {publicationRequest} from './publication.ts'
import {z} from 'zod'
import {writeFileSync, readFileSync} from 'node:fs'
import {materialRequest} from './book-material.ts'
import {workshopRequest} from './workshop.ts'
import {draftRequest} from './book-draft.ts'
import {apiRequest, resultEnvelope, response, feedback} from './index.ts'

for (const [name, schema] of Object.entries({paper:paperRequest,workshop:workshopRequest,'book-draft':draftRequest,'book-material':materialRequest,flow:flowRequest,tools:toolRequest,feedback,prompts:promptFile,studio:studioRequest, publication:publicationRequest, request: apiRequest, worker: resultEnvelope, model: response})) {
  const path = new URL('./' + name + '.schema.json', import.meta.url)
  const data = JSON.stringify(z.toJSONSchema(schema, {reused: 'ref'}), null, 2) + '\n'
  if (process.argv.includes('--check')) {
    if (readFileSync(path, 'utf8') !== data) throw Error(name + ' schema differs from TypeScript')
  } else writeFileSync(path, data)
}
