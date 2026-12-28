import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

export type Call = (name: string, args: Record<string, unknown>) => Promise<unknown>

export async function connect(server: McpServer) {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'settlement-worker', version: '1.0.0' })
  await server.connect(a)
  await client.connect(b)
  const call: Call = async (name, args) => {
    const response = await client.callTool({ name, arguments: args }, undefined, {
      timeout: 150000,
    })
    const first = Array.isArray(response.content) && response.content[0]
    if (response.isError || first?.type !== 'text') throw Error('Guardrail unavailable')
    return JSON.parse(first.text)
  }
  return { call, close: () => client.close() }
}
