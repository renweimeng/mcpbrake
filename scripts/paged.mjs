// This SDK adapter repaginates the live official Filesystem catalog for a
// deterministic empty first page. It exposes no tool calls or synthetic schemas.
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { probe } from '../src/client.js'
import { fileURLToPath } from 'node:url'

const exe = fileURLToPath(new URL('../node_modules/.bin/mcp-server-filesystem', import.meta.url))
const { tools } = await probe([exe, process.env.HOME], { mode: 'legacy', timeout: 5000 })
const server = new Server({ name: 'catalog-pages', version: '1' }, { capabilities: { tools: {} } })
server.setRequestHandler(ListToolsRequestSchema, async (req) => {
  if (req.params?.cursor === undefined)
    return { tools: tools.filter((t) => !t.annotations.readOnlyHint), nextCursor: 'read' }
  if (req.params.cursor !== 'read') throw Error('Invalid cursor')
  return { tools: tools.filter((t) => t.annotations.readOnlyHint) }
})
await server.connect(new StdioServerTransport())
